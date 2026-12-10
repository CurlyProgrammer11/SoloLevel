/*
 * SoloLevel — a local-first Solo Leveling inspired habit tracker.
 * Everything is saved in localStorage; there is no backend and no dependency.
 */
(() => {
  'use strict';

  const STORAGE_KEY = 'sololevel.hunter.v1';
  const HISTORY_LIMIT_DAYS = 400;
  const MAX_LEVEL = 999;
  const DAY_MS = 24 * 60 * 60 * 1000;

  const DEFAULT_QUESTS = [
    { title: 'Plan your day', xp: 10 },
    { title: 'Complete a 25-minute focus session', xp: 30 },
    { title: 'Learn one new thing', xp: 20 },
    { title: 'Move your body for 20 minutes', xp: 20 },
    { title: 'Review and reflect', xp: 20 }
  ];

  const RANKS = [
    { level: 1, name: 'E-Rank', title: 'Awakened' },
    { level: 3, name: 'D-Rank', title: 'Novice Hunter' },
    { level: 6, name: 'C-Rank', title: 'Rising Hunter' },
    { level: 10, name: 'B-Rank', title: 'Elite Hunter' },
    { level: 15, name: 'A-Rank', title: 'Master Hunter' },
    { level: 20, name: 'S-Rank', title: 'Sovereign' },
    { level: 30, name: 'Monarch', title: 'Shadow Monarch' }
  ];

  const ICONS = {
    check:
      '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" ' +
      'stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<path d="M20 6 9 17l-5-5"/></svg>',
    trash:
      '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" ' +
      'stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/>' +
      '<path d="M10 11v5M14 11v5"/></svg>'
  };

  const dateFormatter = new Intl.DateTimeFormat(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric'
  });
  const numberFormatter = new Intl.NumberFormat();

  const el = {
    hunterName: document.getElementById('hunterName'),
    hunterSigil: document.getElementById('hunterSigil'),
    rankName: document.getElementById('rankName'),
    rankTitle: document.getElementById('rankTitle'),
    levelValue: document.getElementById('levelValue'),
    xpText: document.getElementById('xpText'),
    xpBar: document.getElementById('xpBar'),
    xpProgress: document.getElementById('xpProgress'),
    xpRemaining: document.getElementById('xpRemaining'),
    totalXp: document.getElementById('totalXp'),
    streakValue: document.getElementById('streakValue'),
    clearedToday: document.getElementById('clearedToday'),
    todayDate: document.getElementById('todayDate'),
    clearTrack: document.getElementById('clearTrack'),
    clearLabel: document.getElementById('clearLabel'),
    clearStatus: document.getElementById('clearStatus'),
    clearBar: document.getElementById('clearBar'),
    clearProgress: document.getElementById('clearProgress'),
    questList: document.getElementById('questList'),
    questForm: document.getElementById('questForm'),
    questTitle: document.getElementById('questTitle'),
    questXp: document.getElementById('questXp'),
    toastStack: document.getElementById('toastStack'),
    levelUp: document.getElementById('levelUp'),
    levelUpKicker: document.getElementById('levelUpKicker'),
    levelUpHeadline: document.getElementById('levelUpHeadline'),
    levelUpLevel: document.getElementById('levelUpLevel'),
    levelUpRank: document.getElementById('levelUpRank'),
    levelUpClose: document.getElementById('levelUpClose')
  };

  let state = loadState();
  let levelUpTimer = null;
  let lastFocusedElement = null;

  /* ------------------------------------------------------------
   * Small utilities
   * ---------------------------------------------------------- */

  function dateKey(date = new Date()) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  function isValidDateKey(value) {
    return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
  }

  function uid() {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') {
      return window.crypto.randomUUID();
    }
    return `quest_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  }

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function formatNumber(value) {
    return numberFormatter.format(value);
  }

  function normalizeName(value) {
    return String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, 24);
  }

  function normalizeTitle(value) {
    return String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, 60);
  }

  function normalizeXp(value) {
    const xp = Math.round(Number(value));
    return Number.isFinite(xp) ? clamp(xp, 5, 100) : 20;
  }

  function getInitial(name) {
    const cleanName = normalizeName(name) || 'Hunter';
    return cleanName.charAt(0).toUpperCase();
  }

  /* ------------------------------------------------------------
   * Progression: level is derived from lifetime XP, so it is
   * always consistent even after unchecking a quest.
   * ---------------------------------------------------------- */

  function xpRequiredForLevel(level) {
    return 100 + (level - 1) * 50;
  }

  function getProgression(totalXp) {
    let level = 1;
    let currentXp = Math.max(0, Math.floor(totalXp));

    while (level < MAX_LEVEL && currentXp >= xpRequiredForLevel(level)) {
      currentXp -= xpRequiredForLevel(level);
      level += 1;
    }

    return {
      level,
      currentXp,
      requiredXp: xpRequiredForLevel(level)
    };
  }

  function getRank(level) {
    return RANKS.reduce(
      (current, rank) => (level >= rank.level ? rank : current),
      RANKS[0]
    );
  }

  /* A streak is the number of consecutive days (ending today or
   * yesterday) on which at least one quest was completed. */
  function getStreak(history) {
    const days = new Set(history);
    const cursor = new Date();
    cursor.setHours(12, 0, 0, 0);

    if (!days.has(dateKey(cursor))) {
      cursor.setTime(cursor.getTime() - DAY_MS);
      if (!days.has(dateKey(cursor))) {
        return 0;
      }
    }

    let streak = 0;
    while (days.has(dateKey(cursor))) {
      streak += 1;
      cursor.setTime(cursor.getTime() - DAY_MS);
    }
    return streak;
  }

  function pruneHistory() {
    const cutoff = new Date();
    cutoff.setHours(12, 0, 0, 0);
    cutoff.setTime(cutoff.getTime() - HISTORY_LIMIT_DAYS * DAY_MS);
    const cutoffKey = dateKey(cutoff);

    state.history = [...new Set(state.history)]
      .filter((key) => key >= cutoffKey)
      .sort();
  }

  /* ------------------------------------------------------------
   * State creation, loading and saving
   * ---------------------------------------------------------- */

  function createInitialState() {
    return {
      version: 1,
      hunter: { name: 'Hunter' },
      totalXp: 0,
      quests: DEFAULT_QUESTS.map((quest) => ({
        id: uid(),
        title: quest.title,
        xp: quest.xp,
        completed: false,
        custom: false
      })),
      history: [],
      lastActiveDate: dateKey()
    };
  }

  function normalizeQuest(raw) {
    if (!raw || typeof raw !== 'object') {
      return null;
    }

    const title = normalizeTitle(raw.title);
    if (!title) {
      return null;
    }

    return {
      id: typeof raw.id === 'string' && raw.id ? raw.id : uid(),
      title,
      xp: normalizeXp(raw.xp),
      completed: Boolean(raw.completed),
      custom: Boolean(raw.custom)
    };
  }

  function readStoredState() {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (error) {
      console.warn('SoloLevel: stored progress could not be read.', error);
      return null;
    }
  }

  function loadState() {
    const stored = readStoredState();
    if (!stored || typeof stored !== 'object' || Array.isArray(stored)) {
      return createInitialState();
    }

    const fallback = createInitialState();
    const quests = Array.isArray(stored.quests)
      ? stored.quests.map(normalizeQuest).filter(Boolean)
      : fallback.quests;

    return {
      version: 1,
      hunter: { name: normalizeName(stored.hunter && stored.hunter.name) || 'Hunter' },
      totalXp:
        Number.isFinite(stored.totalXp) && stored.totalXp > 0
          ? Math.floor(stored.totalXp)
          : 0,
      quests: quests.length ? quests : fallback.quests,
      history: Array.isArray(stored.history)
        ? [...new Set(stored.history.filter(isValidDateKey))].sort()
        : [],
      lastActiveDate: isValidDateKey(stored.lastActiveDate)
        ? stored.lastActiveDate
        : dateKey()
    };
  }

  function saveState() {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (error) {
      console.warn('SoloLevel: progress could not be saved.', error);
      showToast({
        tone: 'warning',
        title: 'Storage unavailable',
        message: 'Progress cannot be saved in this browser right now.'
      });
    }
  }

  /* At the start of a new day, clear every quest's checkbox.
   * Lifetime XP and the streak history are kept. */
  function resetDailyIfNeeded() {
    const today = dateKey();
    if (state.lastActiveDate === today) {
      return false;
    }

    state.quests.forEach((quest) => {
      quest.completed = false;
    });
    state.lastActiveDate = today;
    saveState();
    return true;
  }

  function syncTodayHistory() {
    const today = dateKey();
    const hasCompletedQuest = state.quests.some((quest) => quest.completed);

    state.history = state.history.filter((key) => key !== today);
    if (hasCompletedQuest) {
      state.history.push(today);
    }
    pruneHistory();
  }

  /* ------------------------------------------------------------
   * Rendering
   * ---------------------------------------------------------- */

  function getSnapshot() {
    const progress = getProgression(state.totalXp);

    return {
      progress,
      rank: getRank(progress.level),
      streak: getStreak(state.history),
      cleared: state.quests.filter((quest) => quest.completed).length,
      total: state.quests.length
    };
  }

  function render() {
    const snapshot = getSnapshot();

    el.todayDate.textContent = dateFormatter.format(new Date());
    el.todayDate.dateTime = dateKey();

    renderProfile(snapshot);
    renderDailyProgress(snapshot);
    renderQuests();
  }

  function renderProfile(snapshot) {
    const { progress, rank, streak, cleared, total } = snapshot;

    if (document.activeElement !== el.hunterName) {
      el.hunterName.value = state.hunter.name;
    }
    el.hunterSigil.textContent = getInitial(state.hunter.name);
    el.rankName.textContent = rank.name;
    el.rankTitle.textContent = rank.title;
    el.levelValue.textContent = String(progress.level);

    el.xpText.textContent =
      `${formatNumber(progress.currentXp)} / ${formatNumber(progress.requiredXp)} XP`;
    el.totalXp.textContent = formatNumber(state.totalXp);
    el.streakValue.textContent = `${streak} day${streak === 1 ? '' : 's'}`;
    el.clearedToday.textContent = `${cleared} / ${total}`;

    const xpPercent = progress.requiredXp
      ? clamp((progress.currentXp / progress.requiredXp) * 100, 0, 100)
      : 0;
    el.xpBar.style.width = `${xpPercent}%`;
    el.xpProgress.setAttribute('aria-valuemin', '0');
    el.xpProgress.setAttribute('aria-valuemax', String(progress.requiredXp));
    el.xpProgress.setAttribute('aria-valuenow', String(progress.currentXp));
    el.xpProgress.setAttribute(
      'aria-valuetext',
      `${progress.currentXp} of ${progress.requiredXp} XP toward level ${progress.level + 1}`
    );

    const remainingXp = progress.requiredXp - progress.currentXp;
    el.xpRemaining.textContent =
      `${formatNumber(remainingXp)} XP to Level ${progress.level + 1}`;
  }

  function renderDailyProgress(snapshot) {
    const { cleared, total } = snapshot;
    const percent = total ? (cleared / total) * 100 : 0;

    el.clearBar.style.width = `${percent}%`;
    el.clearLabel.textContent = total
      ? `${cleared} of ${total} quests cleared`
      : 'No quests yet';
    el.clearStatus.textContent = total === 0
      ? 'Awaiting quests'
      : cleared === total
        ? 'Daily quest complete'
        : 'Daily quest in progress';

    el.clearTrack.classList.toggle('is-complete', total > 0 && cleared === total);
    el.clearProgress.setAttribute('aria-valuemin', '0');
    el.clearProgress.setAttribute('aria-valuemax', String(total));
    el.clearProgress.setAttribute('aria-valuenow', String(cleared));
    el.clearProgress.setAttribute(
      'aria-valuetext',
      `${cleared} of ${total} quests cleared`
    );
  }

  function renderQuests() {
    const fragment = document.createDocumentFragment();

    if (state.quests.length === 0) {
      const empty = document.createElement('li');
      empty.className = 'quest-empty';
      empty.textContent = 'No quests remain. Forge a new daily quest below.';
      fragment.append(empty);
    } else {
      state.quests.forEach((quest) => {
        fragment.append(createQuestElement(quest));
      });
    }

    el.questList.replaceChildren(fragment);
  }

  function createQuestElement(quest) {
    const item = document.createElement('li');
    item.className = 'quest';
    item.dataset.id = quest.id;
    item.classList.toggle('is-complete', quest.completed);
    item.classList.toggle('is-custom', quest.custom);

    const checkButton = document.createElement('button');
    checkButton.type = 'button';
    checkButton.className = 'quest-check';
    checkButton.dataset.action = 'toggle';
    checkButton.dataset.id = quest.id;
    checkButton.setAttribute('aria-pressed', String(quest.completed));
    checkButton.setAttribute(
      'aria-label',
      `${quest.completed ? 'Mark as incomplete' : 'Complete quest'}: ${quest.title}`
    );
    checkButton.innerHTML = ICONS.check;

    const info = document.createElement('div');
    info.className = 'quest-info';

    const title = document.createElement('p');
    title.className = 'quest-title';
    title.textContent = quest.title;

    const meta = document.createElement('span');
    meta.className = 'quest-meta';
    meta.textContent = quest.custom ? 'Custom daily' : 'System daily';

    info.append(title, meta);

    const actions = document.createElement('div');
    actions.className = 'quest-actions';

    const xp = document.createElement('span');
    xp.className = 'quest-xp';
    xp.textContent = `+${quest.xp} XP`;
    actions.append(xp);

    if (quest.custom) {
      const deleteButton = document.createElement('button');
      deleteButton.type = 'button';
      deleteButton.className = 'quest-delete';
      deleteButton.dataset.action = 'delete';
      deleteButton.dataset.id = quest.id;
      deleteButton.setAttribute('aria-label', `Delete quest: ${quest.title}`);
      deleteButton.innerHTML = ICONS.trash;
      actions.append(deleteButton);
    }

    item.append(checkButton, info, actions);
    return item;
  }

  function focusQuestToggle(questId) {
    const button = Array.from(
      el.questList.querySelectorAll('button[data-action="toggle"]')
    ).find((candidate) => candidate.dataset.id === questId);

    if (button) {
      button.focus({ preventScroll: true });
    }
  }

  /* ------------------------------------------------------------
   * Actions
   * ---------------------------------------------------------- */

  function toggleQuest(questId) {
    resetDailyIfNeeded();

    const quest = state.quests.find((candidate) => candidate.id === questId);
    if (!quest) {
      return;
    }

    const beforeLevel = getProgression(state.totalXp).level;

    quest.completed = !quest.completed;
    state.totalXp = Math.max(
      0,
      state.totalXp + (quest.completed ? quest.xp : -quest.xp)
    );
    syncTodayHistory();
    saveState();

    const after = getProgression(state.totalXp);
    render();
    focusQuestToggle(questId);

    if (quest.completed) {
      showToast({
        tone: 'xp',
        title: 'Quest complete',
        message: quest.title,
        detail: `+${quest.xp} XP`
      });

      if (after.level > beforeLevel) {
        const beforeRank = getRank(beforeLevel);
        const afterRank = getRank(after.level);
        showLevelUp(after.level, afterRank, beforeRank.name !== afterRank.name);
      }
    } else {
      showToast({
        tone: 'info',
        title: 'Quest reverted',
        message: quest.title,
        detail: `-${quest.xp} XP`
      });
    }
  }

  function addQuest(rawTitle, rawXp) {
    const title = normalizeTitle(rawTitle);
    if (!title) {
      return;
    }

    const xp = normalizeXp(rawXp);
    state.quests.push({
      id: uid(),
      title,
      xp,
      completed: false,
      custom: true
    });
    saveState();
    render();

    showToast({
      tone: 'info',
      title: 'Quest forged',
      message: title,
      detail: `+${xp} XP`
    });
  }

  function deleteQuest(questId) {
    const quest = state.quests.find(
      (candidate) => candidate.id === questId && candidate.custom
    );
    if (!quest) {
      return;
    }

    state.quests = state.quests.filter((candidate) => candidate.id !== questId);
    if (quest.completed) {
      state.totalXp = Math.max(0, state.totalXp - quest.xp);
    }
    syncTodayHistory();
    saveState();
    render();

    const firstToggle = el.questList.querySelector('button[data-action="toggle"]');
    if (firstToggle) {
      firstToggle.focus({ preventScroll: true });
    }

    showToast({
      tone: 'warning',
      title: 'Quest removed',
      message: quest.title,
      detail: quest.completed ? `-${quest.xp} XP` : ''
    });
  }

  function commitHunterName() {
    const name = normalizeName(el.hunterName.value) || 'Hunter';
    state.hunter.name = name;
    el.hunterName.value = name;
    el.hunterSigil.textContent = getInitial(name);
    saveState();
  }

  /* ------------------------------------------------------------
   * Event handlers
   * ---------------------------------------------------------- */

  function handleAddQuest(event) {
    event.preventDefault();

    const title = normalizeTitle(el.questTitle.value);
    if (!title) {
      el.questTitle.focus();
      return;
    }

    addQuest(title, el.questXp.value);
    el.questForm.reset();
    el.questXp.value = '20';
    el.questTitle.focus();
  }

  function handleQuestClick(event) {
    const button = event.target.closest('button[data-action]');
    if (!button || !el.questList.contains(button)) {
      return;
    }

    if (button.dataset.action === 'toggle') {
      toggleQuest(button.dataset.id);
    } else if (button.dataset.action === 'delete') {
      deleteQuest(button.dataset.id);
    }
  }

  function handleNameInput() {
    el.hunterSigil.textContent = getInitial(el.hunterName.value);
  }

  function handleNameKeydown(event) {
    if (event.key === 'Enter') {
      event.preventDefault();
      el.hunterName.blur();
    } else if (event.key === 'Escape') {
      el.hunterName.value = state.hunter.name;
      el.hunterSigil.textContent = getInitial(state.hunter.name);
      el.hunterName.blur();
    }
  }

  /* ------------------------------------------------------------
   * Feedback: toasts and the level-up overlay
   * ---------------------------------------------------------- */

  function showToast({ tone = 'info', title, message = '', detail = '' }) {
    if (!el.toastStack) {
      return;
    }

    while (el.toastStack.children.length >= 4) {
      el.toastStack.firstElementChild.remove();
    }

    const toast = document.createElement('div');
    toast.className = `toast toast--${tone}`;

    const heading = document.createElement('strong');
    heading.textContent = title;
    toast.append(heading);

    if (message) {
      const body = document.createElement('p');
      body.textContent = message;
      toast.append(body);
    }

    if (detail) {
      const detailLabel = document.createElement('span');
      detailLabel.className = 'toast-detail';
      detailLabel.textContent = detail;
      toast.append(detailLabel);
    }

    el.toastStack.append(toast);
    window.setTimeout(() => toast.classList.add('is-leaving'), 2800);
    window.setTimeout(() => toast.remove(), 3250);
  }

  function showLevelUp(level, rank, rankUp = false) {
    lastFocusedElement =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    el.levelUpKicker.textContent = rankUp
      ? 'A new rank has been granted'
      : 'The system recognizes your growth';
    el.levelUpHeadline.textContent = rankUp ? 'Rank up' : 'Level up';
    el.levelUpLevel.textContent = `Level ${level}`;
    el.levelUpRank.textContent = `${rank.name} · ${rank.title}`;

    el.levelUp.classList.add('is-visible');
    el.levelUp.setAttribute('aria-hidden', 'false');
    el.levelUpClose.focus({ preventScroll: true });

    window.clearTimeout(levelUpTimer);
    levelUpTimer = window.setTimeout(() => hideLevelUp(), 5000);
  }

  function hideLevelUp() {
    if (!el.levelUp.classList.contains('is-visible')) {
      return;
    }

    el.levelUp.classList.remove('is-visible');
    el.levelUp.setAttribute('aria-hidden', 'true');
    window.clearTimeout(levelUpTimer);
    levelUpTimer = null;

    const target = lastFocusedElement;
    lastFocusedElement = null;
    if (target && document.contains(target)) {
      target.focus({ preventScroll: true });
    }
  }

  function checkDayRollover() {
    if (!resetDailyIfNeeded()) {
      return;
    }

    render();
    showToast({
      tone: 'info',
      title: 'A new day has begun',
      message: 'Daily quests have reset. Complete one to keep your streak alive.'
    });
  }

  function handleVisibilityChange() {
    if (document.visibilityState === 'visible') {
      checkDayRollover();
    }
  }

  /* ------------------------------------------------------------
   * Startup
   * ---------------------------------------------------------- */

  function bindEvents() {
    el.questForm.addEventListener('submit', handleAddQuest);
    el.questList.addEventListener('click', handleQuestClick);

    el.hunterName.addEventListener('change', commitHunterName);
    el.hunterName.addEventListener('input', handleNameInput);
    el.hunterName.addEventListener('keydown', handleNameKeydown);

    el.levelUpClose.addEventListener('click', hideLevelUp);
    el.levelUp.addEventListener('click', (event) => {
      if (event.target === el.levelUp) {
        hideLevelUp();
      }
    });
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        hideLevelUp();
      }
    });

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.setInterval(checkDayRollover, 60 * 1000);
  }

  function init() {
    const didReset = resetDailyIfNeeded();
    bindEvents();
    render();
    saveState();

    if (didReset) {
      showToast({
        tone: 'info',
        title: 'A new day has begun',
        message: 'Daily quests have reset. Complete one to keep your streak alive.'
      });
    }
  }

  init();
})();
