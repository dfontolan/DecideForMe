/**
 * DecideForMe — Local-First Activity Picker & Habit Logger
 */

import {
  STORAGE_KEY_PREFIX,
  ACTIVE_SCOPE_KEY,
  SW_CACHE_PREFIX,
  WEIGHT_STEPS,
  STREAK_FREEZE_INTERVAL,
  MAX_STREAK_FREEZES,
  PROCRASTINATION_LIST_ID,
  PROCRASTINATION_LIST_COLOR,
  ICON_EDIT_SVG,
  ICON_TRASH_SVG,
  PALETTE,
  SHORT_MONTH_NAMES,
  normalizeWeight,
  normalizeTheme,
  uid,
  sanitizeHexColor,
  escapeHtml
} from "./defaults.js";
import {
  toLocalDateStr,
  getLogicalTodayDate,
  getLogicalTodayStr,
  parseLocalDateStr,
  getAdjacentDateStr,
  enumerateDateRange,
  createDefaultState,
  findDailyTaskForActivity as findDailyTaskForActivityInState,
  findActivityForDailyTask as findActivityForDailyTaskInState,
  normalizeLoadedState,
  isSameRepeatRule,
  isTaskDueOnDate,
  isScheduledTaskDoneOnDate,
  getScheduledTaskTargetDate,
  isScheduledTaskOverdue,
  areAllScheduledTasksDoneForDate as areAllScheduledTasksDoneForDateInState,
  formatScheduledTaskMeta,
  isTravelDate as isTravelDateInState,
  isTravelActiveToday as isTravelActiveTodayInState,
  buildYesterdayDailyCatchUp,
  getActiveYesterdayDailyCatchUp,
  getStarStatusForDate as getStarStatusForDateInState,
  computeStreakAndFreezes as computeStreakAndFreezesPure,
  computePerfectWeeks as computePerfectWeeksPure,
  getTodayStarProgress as getTodayStarProgressInState,
  getNextProcrastinationTarget,
  pickWeightedItem,
  getRollDelaysMs,
  buildRollTickSequence,
  reorderArrayById
} from "./logic.js";
import {
  randomizeThemeHeroPrompt,
  getThemeQuip as getThemeQuipForTheme,
  applyTheme as applyThemeDom
} from "./themes.js";
import {
  prefersReducedMotion,
  triggerWinnerAura,
  spawnConfettiBurst as spawnConfettiBurstFx,
  triggerBigProcrastinationCelebration,
  triggerLotteryJackpotCelebration as triggerLotteryJackpotCelebrationFx,
  triggerPerfectWeekCelebration as triggerPerfectWeekCelebrationFx,
  animateStatBumps as animateStatBumpsFx
} from "./effects.js";
import { createCalendarController } from "./calendar.js";

function normalizeStorageScope(scope) {
  return typeof scope === "string" && scope.startsWith("uid_") && scope.length > 4
    ? scope
    : "guest";
}

function getActiveStorageScope() {
  try {
    return normalizeStorageScope(localStorage.getItem(ACTIVE_SCOPE_KEY));
  } catch {
    return "guest";
  }
}

function getStorageKeyForScope(scope = getActiveStorageScope()) {
  const normalized = normalizeStorageScope(scope);
  return normalized === "guest"
    ? `${STORAGE_KEY_PREFIX}_guest`
    : `${STORAGE_KEY_PREFIX}_${normalized}`;
}

function recordDeletedIds(...ids) {
  if (!state.deletedIds || typeof state.deletedIds !== "object") {
    state.deletedIds = {};
  }
  const now = Date.now();
  ids.forEach((id) => {
    if (id) state.deletedIds[id] = now;
  });
}

function clearDeletedIds(...ids) {
  if (!state.deletedIds || typeof state.deletedIds !== "object") return;
  ids.forEach((id) => {
    if (id) delete state.deletedIds[id];
  });
}

// Application Runtime State
let state = loadState();
let selectedListModalColor = PALETTE[0];
let selectedModalWeight = 1;
let isRolling = false;
let rollTimerId = null;
let completingDecisionSnapshot = null;
let completingDecisionTimers = [];
let draggedListId = null;
let pendingConfirmAction = null;
let pendingInputAction = null;
let isEditingActivities = false;
let isEditingDailyTasks = false;
let isEditingScheduledTasks = false;
let isEditingProcrastination = false;
let inlineSubtaskTaskId = null;
let scheduledViewMode = "today"; // "today" | "upcoming"
let editingScheduledTaskId = null;
let stateVersion = 0;
let streakCache = { key: "", result: null };
let perfectWeeksCache = { key: "", result: null };
const CELEBRATED_PERFECT_WEEKS_KEY = "decideForMe_celebratedPerfectWeeks_v1";

function invalidateStreakCache() {
  stateVersion++;
  streakCache.key = "";
  streakCache.result = null;
  perfectWeeksCache.key = "";
  perfectWeeksCache.result = null;
}

// Calendar navigation state (initialized to logical today)
const initialLogicalToday = getLogicalTodayDate();
let calYear = initialLogicalToday.getFullYear();
let calMonth = initialLogicalToday.getMonth(); // 0-indexed
let selectedDateStr = getLogicalTodayStr();

function findDailyTaskForActivity(item, targetState = state) {
  return findDailyTaskForActivityInState(item, targetState);
}

function findActivityForDailyTask(task, targetState = state) {
  return findActivityForDailyTaskInState(task, targetState);
}

function syncActivityDailyLink(item, shouldBeDaily) {
  if (!item) return;
  if (!Array.isArray(state.dailyTasks)) {
    state.dailyTasks = [];
  }
  const existing = findDailyTaskForActivity(item);
  if (shouldBeDaily) {
    if (existing) {
      existing.title = item.title;
      existing.linkedActivityId = item.id;
      item.dailyTaskId = existing.id;
    } else {
      const newTask = {
        id: uid("daily"),
        title: item.title,
        doneToday: false,
        linkedActivityId: item.id
      };
      state.dailyTasks.push(newTask);
      item.dailyTaskId = newTask.id;
    }
  } else {
    if (existing) {
      recordDeletedIds(existing.id);
      state.dailyTasks = state.dailyTasks.filter((t) => t.id !== existing.id);
    }
    delete item.dailyTaskId;
  }
}

function unlinkDailyTaskFromActivities(taskId) {
  if (!taskId || !Array.isArray(state.lists)) return;
  state.lists.forEach((list) => {
    if (!Array.isArray(list.items)) return;
    list.items.forEach((item) => {
      if (item.dailyTaskId === taskId) {
        delete item.dailyTaskId;
      }
    });
  });
}

function loadState() {
  try {
    const scopedKey = getStorageKeyForScope();
    let raw = localStorage.getItem(scopedKey);
    if (!raw) {
      const legacyRaw = localStorage.getItem(STORAGE_KEY_PREFIX);
      if (legacyRaw) {
        localStorage.setItem(scopedKey, legacyRaw);
        localStorage.removeItem(STORAGE_KEY_PREFIX);
        raw = legacyRaw;
      }
    }
    if (!raw) return createDefaultState();
    return normalizeLoadedState(JSON.parse(raw));
  } catch (err) {
    console.error("Failed to load state from localStorage:", err);
    return createDefaultState();
  }
}

let lastSyncedSocialSummaryJson = "";

function getSocialStarSummary() {
  const logicalTodayStr = getLogicalTodayStr();
  const todayProgress = getTodayStarProgress();
  let lastStarDate = null;
  let lastStarTier = "none";

  if (todayProgress.starTier !== "none") {
    lastStarDate = logicalTodayStr;
    lastStarTier = todayProgress.starTier;
  } else {
    const cursor = getLogicalTodayDate();
    for (let i = 1; i <= 14; i++) {
      cursor.setDate(cursor.getDate() - 1);
      const dStr = toLocalDateStr(cursor);
      const dHasActivity = state.logs.some((l) => l.date === dStr);
      const dStar = getStarStatusForDate(dStr, dHasActivity);
      const dTier = dStar.hasGoldStar
        ? "gold"
        : dStar.hasSilverStar
          ? "silver"
          : dStar.hasBronzeStar
            ? "bronze"
            : "none";
      if (dTier !== "none") {
        lastStarDate = dStr;
        lastStarTier = dTier;
        break;
      }
    }
  }

  const { currentStreak } = computeStreakAndFreezes();
  return { logicalTodayStr, lastStarDate, lastStarTier, currentStreak };
}

function syncSocialStarSummaryIfChanged() {
  if (!window.DecideForMeSocial || typeof window.DecideForMeSocial.syncDailyStarStatus !== "function") {
    return;
  }
  const summary = getSocialStarSummary();
  const json = JSON.stringify(summary);
  if (json === lastSyncedSocialSummaryJson) return;
  lastSyncedSocialSummaryJson = json;
  window.DecideForMeSocial.syncDailyStarStatus(summary);
}

function saveState(skipCloud = false, { uiOnly = false } = {}) {
  if (!uiOnly) {
    invalidateStreakCache();
  }
  try {
    localStorage.setItem(getStorageKeyForScope(), JSON.stringify(state));
    if (
      !uiOnly &&
      !skipCloud &&
      window.DecideForMeCloud &&
      typeof window.DecideForMeCloud.scheduleSave === "function"
    ) {
      window.DecideForMeCloud.scheduleSave(state);
    }
    if (!uiOnly) {
      syncSocialStarSummaryIfChanged();
    }
  } catch (err) {
    console.error("Failed to save state:", err);
  }
}

function trackAnalyticsEvent(eventName, params = {}) {
  if (window.DecideForMeCloud && typeof window.DecideForMeCloud.trackEvent === "function") {
    window.DecideForMeCloud.trackEvent(eventName, params);
  }
}

/**
 * Checks if the 3:00 AM daily boundary has passed since lastDailyResetDate.
 * When a new logical day begins, re-checks all activity options across all lists
 * and resets Daily Tasks checkboxes for the new day.
 */
function checkAndPerformDailyReset(shouldRender = false, { skipCloud = false } = {}) {
  const currentLogicalToday = getLogicalTodayStr();

  if (!state.lastDailyResetDate) {
    state.lastDailyResetDate = currentLogicalToday;
    saveState(skipCloud);
    return false;
  }

  if (state.lastDailyResetDate !== currentLogicalToday) {
    // Capture yesterday's partial Daily Tasks completion (>= 50%) before wiping doneToday
    state.yesterdayDailyCatchUp = buildYesterdayDailyCatchUp(state, currentLogicalToday);

    // Re-check all activities across all lists
    state.lists.forEach((list) => {
      list.items.forEach((item) => {
        item.checked = true;
      });
    });
    // Reset Daily Tasks for the new day
    state.dailyTasks.forEach((task) => {
      task.doneToday = false;
    });

    // Completed procrastination tasks vanish on the next logical day
    const completedProcrastIds = (state.procrastinationTasks || [])
      .filter((t) => t.doneToday && t.id)
      .map((t) => t.id);
    if (completedProcrastIds.length > 0) {
      recordDeletedIds(...completedProcrastIds);
    }
    state.procrastinationTasks = (state.procrastinationTasks || []).filter((t) => !t.doneToday);

    // If Travel Mode is ON, backfill all days between lastDailyResetDate and currentLogicalToday
    if (state.travelMode) {
      if (!state.travelDatesByDate || typeof state.travelDatesByDate !== "object") {
        state.travelDatesByDate = {};
      }
      const rangeDates = enumerateDateRange(state.lastDailyResetDate, currentLogicalToday, 366);
      rangeDates.forEach((dStr) => {
        state.travelDatesByDate[dStr] = true;
        clearDeletedIds(`travel_${dStr}`);
      });
      state.travelDatesByDate[currentLogicalToday] = true;
      clearDeletedIds(`travel_${currentLogicalToday}`);
    }

    state.activeDecision = null;
    state.lastDailyResetDate = currentLogicalToday;

    const logicalObj = getLogicalTodayDate();
    selectedDateStr = currentLogicalToday;
    calYear = logicalObj.getFullYear();
    calMonth = logicalObj.getMonth();

    saveState(skipCloud);
    if (shouldRender) {
      renderAll();
      const { frozenDates, availableFreezes } = computeStreakAndFreezes();
      const yesterdayObj = getLogicalTodayDate();
      yesterdayObj.setDate(yesterdayObj.getDate() - 1);
      const yesterdayStr = toLocalDateStr(yesterdayObj);
      if (state.travelMode && isTravelDate(yesterdayStr)) {
        showToast("✈️ Travel Mode active — your streak is paused and safe!");
      } else if (frozenDates.has(yesterdayStr)) {
        showToast(
          `❄️ Streak Freeze used for yesterday! Your streak is safe (${availableFreezes}/${MAX_STREAK_FREEZES} freezes left).`
        );
      } else {
        showToast("New day (3:00 AM reset) — all activities & daily tasks reset!");
      }
    }
    return true;
  }
  return false;
}

/**
 * Computes current streak, best streak, available Streak Freezes (0..3),
 * consecutive active days toward the next freeze (0..2), and the set of dates
 * where a Streak Freeze was automatically consumed to protect the streak.
 *
 * Rules:
 * - A day is an active streak day when at least 1 activity is logged AND
 *   all Daily Tasks are completed (if any exist).
 * - Every 3 consecutive active streak days awards +1 Streak Freeze (up to 3 max).
 * - Missing a past day while currentStreak > 0 automatically consumes 1 available
 *   Streak Freeze to bridge/preserve the streak without adding +1 to the day count,
 *   and resets the 3-day consecutive active counter toward the next freeze.
 * - While logical today is still in progress (not yet completed), it does not
 *   consume a freeze or break the streak.
 */
function areAllScheduledTasksDoneForDate(dateStr) {
  return areAllScheduledTasksDoneForDateInState(state, dateStr);
}

function isTravelDate(dateStr) {
  return isTravelDateInState(state, dateStr);
}

function isTravelActiveToday() {
  return isTravelActiveTodayInState(state);
}

function getStarStatusForDate(dateStr, hasActivity) {
  return getStarStatusForDateInState(state, dateStr, hasActivity);
}

function computeStreakAndFreezes(nowObj = new Date()) {
  const cacheKey = `${stateVersion}|${getLogicalTodayStr(nowObj)}`;
  if (streakCache.key === cacheKey && streakCache.result) {
    return streakCache.result;
  }
  const result = computeStreakAndFreezesPure(state, nowObj);
  streakCache = { key: cacheKey, result };
  return result;
}

function computePerfectWeeks() {
  const cacheKey = String(stateVersion);
  if (perfectWeeksCache.key === cacheKey && perfectWeeksCache.result) {
    return perfectWeeksCache.result;
  }
  const result = computePerfectWeeksPure(state);
  perfectWeeksCache = { key: cacheKey, result };
  return result;
}

function isTodayPerfectWeekSunday(nowObj = new Date()) {
  const todayObj = getLogicalTodayDate(nowObj);
  if (todayObj.getDay() !== 0) return false;
  return computePerfectWeeks().perfectWeekSundays.has(toLocalDateStr(todayObj));
}

function hasCelebratedPerfectWeekSunday(sundayStr) {
  try {
    const raw = localStorage.getItem(CELEBRATED_PERFECT_WEEKS_KEY);
    if (!raw) return false;
    const arr = JSON.parse(raw);
    return Array.isArray(arr) && arr.includes(sundayStr);
  } catch {
    return false;
  }
}

function markPerfectWeekSundayCelebrated(sundayStr) {
  try {
    const raw = localStorage.getItem(CELEBRATED_PERFECT_WEEKS_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    const list = Array.isArray(arr) ? arr : [];
    if (!list.includes(sundayStr)) {
      list.push(sundayStr);
      if (list.length > 60) list.splice(0, list.length - 60);
      localStorage.setItem(CELEBRATED_PERFECT_WEEKS_KEY, JSON.stringify(list));
    }
  } catch {
    // Ignore storage errors
  }
}

function announcePerfectWeekIfEarned(wasPerfectBefore, originEl = null) {
  if (wasPerfectBefore) return false;
  if (!isTodayPerfectWeekSunday()) return false;
  const todayStr = getLogicalTodayStr();
  if (hasCelebratedPerfectWeekSunday(todayStr)) return false;

  markPerfectWeekSundayCelebrated(todayStr);
  triggerPerfectWeekCelebrationFx(originEl);
  trackAnalyticsEvent("perfect_week_earned", {
    total_perfect_weeks: computePerfectWeeks().totalPerfectWeeks
  });
  showToast("🏆 Perfect Week! 7 clean Gold Stars Mon–Sun!", { durationMs: 5000 });
  return true;
}

function announceFreezeIfEarned(prevFreezes) {
  const { availableFreezes, currentStreak } = computeStreakAndFreezes();
  if (availableFreezes > prevFreezes) {
    showToast(
      `❄️ ${currentStreak}-day streak! You earned +1 Streak Freeze (${availableFreezes}/${MAX_STREAK_FREEZES})!`
    );
  }
}

/**
 * Evaluates whether all Daily Tasks are done for today.
 * - All Daily Tasks done (0 activities) -> Silver Star on calendar (does not count towards streak)
 * - All Daily Tasks done + 1+ Activity logged -> Gold Star on calendar (counts towards streak)
 */
function evaluateTodayDailyStar(announceIfEarned = false) {
  const todayStr = getLogicalTodayStr();
  const hadDailyTasksDone = Boolean(state.dailyStarsByDate[todayStr]);
  const allDailyTasksDone =
    state.dailyTasks.length > 0 && state.dailyTasks.every((t) => Boolean(t.doneToday));
  const hasActivityLoggedToday = state.logs.some((l) => l.date === todayStr);
  const scheduledDoneToday = areAllScheduledTasksDoneForDate(todayStr);

  if (allDailyTasksDone) {
    state.dailyStarsByDate[todayStr] = true;
    clearDeletedIds(`star_${todayStr}`);
    if (!hadDailyTasksDone && announceIfEarned) {
      const earnedGold = hasActivityLoggedToday && scheduledDoneToday;
      const starType = earnedGold ? "gold" : scheduledDoneToday ? "silver" : "bronze";
      trackAnalyticsEvent("daily_star_earned", {
        star_type: starType
      });
      if (earnedGold) {
        showToast(
          isTravelDate(todayStr)
            ? "⭐ Gold Daily Star earned! (✈️ Travel Mode active — streak paused)"
            : "⭐ Gold Daily Star earned! All Daily Tasks, Scheduled Tasks + Activity completed today!"
        );
      } else if (scheduledDoneToday && !hasActivityLoggedToday) {
        showToast("★ Silver Star earned! Complete an activity today to upgrade to a Gold Star & streak!");
      } else if (!scheduledDoneToday) {
        showToast(`★ Bronze Star earned! Finish today's To-Do & Schedule tasks to upgrade to ${hasActivityLoggedToday ? "Gold" : "Silver"}!`);
      }
    }
  } else {
    if (state.dailyStarsByDate[todayStr]) {
      recordDeletedIds(`star_${todayStr}`);
    }
    delete state.dailyStarsByDate[todayStr];
  }
}

function getTodayStarProgress() {
  return getTodayStarProgressInState(state);
}

function getActiveList() {
  return state.lists.find((l) => l.id === state.activeListId) || state.lists[0];
}

function getHeroSelectedIds() {
  const raw = Array.isArray(state.heroListIds) ? state.heroListIds : [];
  if (raw.includes(PROCRASTINATION_LIST_ID)) {
    return [PROCRASTINATION_LIST_ID];
  }
  const validIds = raw.filter((id) => state.lists.some((l) => l.id === id));
  if (validIds.length > 0) return validIds;
  return [getActiveList().id];
}

function getActiveHeroPool() {
  const selectedIds = getHeroSelectedIds();
  if (selectedIds[0] === PROCRASTINATION_LIST_ID) {
    const tasks = Array.isArray(state.procrastinationTasks) ? state.procrastinationTasks : [];
    return {
      id: PROCRASTINATION_LIST_ID,
      name: "Procrastination List",
      color: PROCRASTINATION_LIST_COLOR,
      isProcrastination: true,
      isMultiList: false,
      selectedIds,
      items: tasks
        .filter((t) => !t.doneToday)
        .map((t) => {
          const target = getNextProcrastinationTarget(t);
          return {
            id: t.id,
            title: target.title,
            subtaskId: target.subtaskId,
            parentTitle: target.parentTitle,
            subtaskIndex: target.subtaskIndex,
            subtaskTotal: target.subtaskTotal,
            checked: true,
            weight: 1,
            listId: PROCRASTINATION_LIST_ID,
            listName: "Procrastination List",
            listColor: PROCRASTINATION_LIST_COLOR
          };
        })
    };
  }

  const selectedLists = selectedIds
    .map((id) => state.lists.find((l) => l.id === id))
    .filter(Boolean);
  const primary = selectedLists[0] || getActiveList();
  const isMultiList = selectedLists.length > 1;
  const combinedItems = [];

  selectedLists.forEach((list) => {
    const listColor = list.color || PALETTE[0];
    list.items.forEach((item) => {
      combinedItems.push({
        ...item,
        listId: list.id,
        listName: list.name,
        listColor
      });
    });
  });

  return {
    id: primary.id,
    name: isMultiList ? `${selectedLists.length} Lists` : primary.name,
    color: primary.color || PALETTE[0],
    isProcrastination: false,
    isMultiList,
    selectedIds,
    items: combinedItems
  };
}

function getListColor(listId, fallback = PALETTE[0]) {
  if (listId === PROCRASTINATION_LIST_ID) return PROCRASTINATION_LIST_COLOR;
  const list = state.lists.find((l) => l.id === listId);
  return sanitizeHexColor((list && list.color) || fallback, fallback);
}

function syncListColorReferences(list) {
  const listColor = sanitizeHexColor(list.color);
  list.color = listColor;
  state.logs.forEach((log) => {
    if (log.listId === list.id) {
      log.color = listColor;
    }
  });
  if (state.activeDecision && state.activeDecision.listId === list.id) {
    state.activeDecision.color = listColor;
  }
}

function setModalWeight(weight) {
  selectedModalWeight = normalizeWeight(weight);
  const weightBtns = document.querySelectorAll("#modal-list-weights .weight-pill-btn");
  weightBtns.forEach((btn) => {
    const isMatch = Number(btn.dataset.weight) === selectedModalWeight;
    btn.classList.toggle("is-selected", isMatch);
    btn.setAttribute("aria-checked", isMatch ? "true" : "false");
  });
}

let pendingModalSubtasks = [];

function renderModalSubtasksList() {
  const listEl = document.getElementById("modal-subtasks-list");
  if (!listEl) return;
  if (pendingModalSubtasks.length === 0) {
    listEl.innerHTML = "";
    listEl.classList.add("hidden");
    return;
  }
  listEl.classList.remove("hidden");
  listEl.innerHTML = pendingModalSubtasks
    .map(
      (subTitle, idx) => `
      <li class="modal-subtask-chip">
        <span class="modal-subtask-num">${idx + 1}.</span>
        <span class="modal-subtask-text">${escapeHtml(subTitle)}</span>
        <button type="button" class="btn-icon danger modal-subtask-remove" data-subtask-index="${idx}" title="Remove subtask" aria-label="Remove subtask">×</button>
      </li>
    `
    )
    .join("");
}

function addPendingModalSubtask() {
  const subInput = document.getElementById("input-modal-subtask");
  if (!subInput) return;
  const val = subInput.value.trim();
  if (!val) return;
  pendingModalSubtasks.push(val);
  subInput.value = "";
  renderModalSubtasksList();
  subInput.focus();
}

function collectPendingModalSubtasks() {
  const subInput = document.getElementById("input-modal-subtask");
  if (subInput) {
    const trailing = subInput.value.trim();
    if (trailing) {
      pendingModalSubtasks.push(trailing);
      subInput.value = "";
    }
  }
  return pendingModalSubtasks.slice();
}

let lastModalTriggerEl = null;

function rememberModalTrigger() {
  if (document.activeElement && document.activeElement !== document.body) {
    lastModalTriggerEl = document.activeElement;
  }
}

function restoreModalFocus() {
  const el = lastModalTriggerEl;
  lastModalTriggerEl = null;
  if (el && typeof el.focus === "function" && document.contains(el)) {
    el.focus();
  }
}

// Input / Rename Pop-up Modal
function openInputModal({
  title,
  label,
  initialValue = "",
  placeholder = "",
  maxLength = 80,
  saveLabel = "Save",
  showColorPicker = false,
  initialColor = PALETTE[0],
  showWeightPicker = false,
  initialWeight = 1,
  showDailyTaskToggle = false,
  initialIsDailyTask = false,
  showSubtasksEditor = false,
  showAddAnother = false,
  onSave
}) {
  document.getElementById("modal-list-title").textContent = title;
  const labelEl = document.getElementById("modal-list-label");
  if (labelEl) labelEl.textContent = label;
  const inputEl = document.getElementById("input-list-name");
  inputEl.value = initialValue;
  inputEl.placeholder = placeholder;
  inputEl.maxLength = maxLength;

  const colorSection = document.getElementById("modal-list-color-section");
  if (colorSection) {
    colorSection.classList.toggle("hidden", !showColorPicker);
    if (showColorPicker) {
      selectedListModalColor = PALETTE.includes(initialColor) ? initialColor : PALETTE[0];
      renderListModalColorPicker();
    }
  }

  const weightSection = document.getElementById("modal-list-weight-section");
  if (weightSection) {
    weightSection.classList.toggle("hidden", !showWeightPicker);
    if (showWeightPicker) {
      setModalWeight(initialWeight);
    }
  }

  const dailySection = document.getElementById("modal-list-daily-section");
  const dailyCheckbox = document.getElementById("input-modal-daily-task");
  if (dailySection) {
    dailySection.classList.toggle("hidden", !showDailyTaskToggle);
  }
  if (dailyCheckbox) {
    dailyCheckbox.checked = Boolean(showDailyTaskToggle && initialIsDailyTask);
  }

  const subtasksSection = document.getElementById("modal-list-subtasks-section");
  pendingModalSubtasks = [];
  if (subtasksSection) {
    subtasksSection.classList.toggle("hidden", !showSubtasksEditor);
    const subInput = document.getElementById("input-modal-subtask");
    if (subInput) subInput.value = "";
    renderModalSubtasksList();
  }

  const saveBtn = document.getElementById("btn-modal-save");
  if (saveBtn) saveBtn.textContent = saveLabel;

  const addAnotherBtn = document.getElementById("btn-modal-add-another");
  if (addAnotherBtn) addAnotherBtn.classList.toggle("hidden", !showAddAnother);

  pendingInputAction = onSave;
  rememberModalTrigger();
  const modalEl = document.getElementById("modal-list");
  const isLargeModal = Boolean(
    showColorPicker || showWeightPicker || showDailyTaskToggle || showSubtasksEditor
  );
  modalEl.classList.toggle("modal-top", isLargeModal);
  modalEl.classList.remove("hidden");
  inputEl.focus();
  inputEl.select();
}

function closeInputModal() {
  pendingInputAction = null;
  pendingModalSubtasks = [];
  const dailyCheckbox = document.getElementById("input-modal-daily-task");
  if (dailyCheckbox) dailyCheckbox.checked = false;
  const subInput = document.getElementById("input-modal-subtask");
  if (subInput) subInput.value = "";
  renderModalSubtasksList();
  const modalEl = document.getElementById("modal-list");
  modalEl.classList.add("hidden");
  modalEl.classList.remove("modal-top");
  restoreModalFocus();
}

// Confirmation Pop-up Modal
function openConfirmModal(title, message, onConfirm) {
  rememberModalTrigger();
  document.getElementById("modal-confirm-title").textContent = title;
  document.getElementById("modal-confirm-message").textContent = message;
  pendingConfirmAction = onConfirm;
  document.getElementById("modal-confirm").classList.remove("hidden");
  document.getElementById("btn-confirm-cancel")?.focus();
}

function closeConfirmModal() {
  pendingConfirmAction = null;
  document.getElementById("modal-confirm").classList.add("hidden");
  restoreModalFocus();
}

function openAboutModal() {
  const modal = document.getElementById("modal-about");
  if (modal) {
    rememberModalTrigger();
    modal.classList.remove("hidden");
    document.getElementById("btn-about-close")?.focus();
  }
}

function closeAboutModal() {
  const modal = document.getElementById("modal-about");
  if (modal) {
    modal.classList.add("hidden");
    restoreModalFocus();
  }
}

// Toast Notification
function showToast(message, options = {}) {
  const container = document.getElementById("toast-container");
  if (!container) return;
  const { actionLabel = "", onAction = null, durationMs } = options || {};
  const hasAction = Boolean(actionLabel && typeof onAction === "function");
  const timeoutMs = Number.isFinite(durationMs) ? durationMs : hasAction ? 4500 : 3000;

  const toast = document.createElement("div");
  toast.className = `toast${hasAction ? " has-action" : ""}`;

  const msgSpan = document.createElement("span");
  msgSpan.className = "toast-message";
  msgSpan.textContent = message;
  toast.appendChild(msgSpan);

  let timerId = null;
  if (hasAction) {
    const actionBtn = document.createElement("button");
    actionBtn.type = "button";
    actionBtn.className = "toast-action-btn";
    actionBtn.textContent = actionLabel;
    actionBtn.addEventListener("click", () => {
      if (timerId) clearTimeout(timerId);
      toast.remove();
      onAction();
    });
    toast.appendChild(actionBtn);
  }

  container.appendChild(toast);
  timerId = setTimeout(() => {
    toast.remove();
  }, timeoutMs);
}

// Theme helpers bound to current state
function isAstrologyTheme() {
  return state.theme === "astrology";
}

function isTarotTheme() {
  return state.theme === "tarot";
}

function isWin95Theme() {
  return state.theme === "win95";
}

function isSatcTheme() {
  return state.theme === "satc";
}

function isChristmasTheme() {
  return state.theme === "christmas";
}

function getThemeQuip(decision) {
  return getThemeQuipForTheme(state.theme, decision);
}

function applyTheme(force = false) {
  state.theme = applyThemeDom(state.theme, force);
}

/**
 * Mobile Touch Drag-and-Drop Helper for `.drag-grip` handles.
 * Keeps desktop HTML5 drag-and-drop untouched while allowing phone users
 * to drag the `⠿` grip handle to reorder lists, activities, and daily tasks.
 */
function bindTouchReorder({
  gripEl,
  itemEl,
  containerEl,
  itemSelector,
  datasetKey,
  sourceId,
  onReorder
}) {
  if (!gripEl) return;
  let targetId = null;
  let isTouchDragging = false;

  gripEl.addEventListener(
    "touchstart",
    (e) => {
      if (e.touches.length !== 1) return;
      isTouchDragging = true;
      targetId = null;
      itemEl.classList.add("dragging");
    },
    { passive: true }
  );

  gripEl.addEventListener(
    "touchmove",
    (e) => {
      if (!isTouchDragging || e.touches.length !== 1) return;
      e.preventDefault();
      const touch = e.touches[0];
      const hitEl = document.elementFromPoint(touch.clientX, touch.clientY);
      const overItem = hitEl ? hitEl.closest(itemSelector) : null;

      containerEl.querySelectorAll(itemSelector).forEach((el) => {
        el.classList.remove("drag-over");
      });

      if (overItem && containerEl.contains(overItem)) {
        const candidateId = overItem.dataset[datasetKey];
        if (candidateId && candidateId !== sourceId) {
          overItem.classList.add("drag-over");
          targetId = candidateId;
          return;
        }
      }
      targetId = null;
    },
    { passive: false }
  );

  const finishTouchDrag = () => {
    if (!isTouchDragging) return;
    isTouchDragging = false;
    itemEl.classList.remove("dragging");
    containerEl.querySelectorAll(itemSelector).forEach((el) => {
      el.classList.remove("drag-over");
    });
    if (targetId && targetId !== sourceId) {
      const finalTargetId = targetId;
      targetId = null;
      onReorder(sourceId, finalTargetId);
    }
  };

  gripEl.addEventListener("touchend", finishTouchDrag);
  gripEl.addEventListener("touchcancel", () => {
    isTouchDragging = false;
    targetId = null;
    itemEl.classList.remove("dragging");
    containerEl.querySelectorAll(itemSelector).forEach((el) => {
      el.classList.remove("drag-over");
    });
  });
}

function syncEditModeButton(btnId, labelId, isEditing) {
  const btn = document.getElementById(btnId);
  const label = document.getElementById(labelId);
  if (btn) {
    btn.classList.toggle("is-active", isEditing);
    btn.setAttribute("aria-pressed", isEditing ? "true" : "false");
  }
  if (label) {
    label.textContent = isEditing ? "Done" : "Edit";
  }
}

/**
 * Delegated HTML5 drag-and-drop + touch-grip reorder for a list container.
 * Bound once in initEvents() so individual <li> renders don't attach drag closures.
 */
function bindListDragReorder({
  containerEl,
  itemSelector,
  datasetKey,
  onReorder
}) {
  if (!containerEl) return;
  let draggedId = null;
  let touchSourceEl = null;
  let touchSourceId = null;
  let touchTargetId = null;

  const clearDragOver = () => {
    containerEl.querySelectorAll(itemSelector).forEach((el) => el.classList.remove("drag-over"));
  };

  containerEl.addEventListener("dragstart", (e) => {
    const itemEl = e.target.closest(itemSelector);
    if (!itemEl || !itemEl.draggable || !containerEl.contains(itemEl)) return;
    draggedId = itemEl.dataset[datasetKey] || null;
    if (!draggedId) return;
    itemEl.classList.add("dragging");
    if (e.dataTransfer) {
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData("text/plain", draggedId);
    }
  });

  containerEl.addEventListener("dragover", (e) => {
    if (!draggedId) return;
    const itemEl = e.target.closest(itemSelector);
    if (!itemEl || !containerEl.contains(itemEl)) return;
    const targetId = itemEl.dataset[datasetKey];
    if (!targetId || targetId === draggedId) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
    clearDragOver();
    itemEl.classList.add("drag-over");
  });

  containerEl.addEventListener("dragleave", (e) => {
    const itemEl = e.target.closest(itemSelector);
    if (itemEl && !itemEl.contains(e.relatedTarget)) {
      itemEl.classList.remove("drag-over");
    }
  });

  containerEl.addEventListener("drop", (e) => {
    const itemEl = e.target.closest(itemSelector);
    if (!itemEl || !containerEl.contains(itemEl)) return;
    e.preventDefault();
    clearDragOver();
    const targetId = itemEl.dataset[datasetKey];
    if (!draggedId || !targetId || draggedId === targetId) return;
    const fromId = draggedId;
    draggedId = null;
    onReorder(fromId, targetId);
  });

  containerEl.addEventListener("dragend", (e) => {
    draggedId = null;
    const itemEl = e.target.closest(itemSelector);
    if (itemEl) itemEl.classList.remove("dragging");
    clearDragOver();
  });

  containerEl.addEventListener(
    "touchstart",
    (e) => {
      if (e.touches.length !== 1) return;
      const grip = e.target.closest(".drag-grip");
      if (!grip) return;
      const itemEl = grip.closest(itemSelector);
      if (!itemEl || !containerEl.contains(itemEl)) return;
      touchSourceEl = itemEl;
      touchSourceId = itemEl.dataset[datasetKey] || null;
      touchTargetId = null;
      itemEl.classList.add("dragging");
    },
    { passive: true }
  );

  containerEl.addEventListener(
    "touchmove",
    (e) => {
      if (!touchSourceId || e.touches.length !== 1) return;
      e.preventDefault();
      const touch = e.touches[0];
      const hitEl = document.elementFromPoint(touch.clientX, touch.clientY);
      const overItem = hitEl ? hitEl.closest(itemSelector) : null;
      clearDragOver();
      if (overItem && containerEl.contains(overItem)) {
        const candidateId = overItem.dataset[datasetKey];
        if (candidateId && candidateId !== touchSourceId) {
          overItem.classList.add("drag-over");
          touchTargetId = candidateId;
          return;
        }
      }
      touchTargetId = null;
    },
    { passive: false }
  );

  const finishTouchDrag = () => {
    if (!touchSourceId) return;
    const fromId = touchSourceId;
    const toId = touchTargetId;
    if (touchSourceEl) touchSourceEl.classList.remove("dragging");
    touchSourceEl = null;
    touchSourceId = null;
    touchTargetId = null;
    clearDragOver();
    if (toId && toId !== fromId) {
      onReorder(fromId, toId);
    }
  };

  containerEl.addEventListener("touchend", finishTouchDrag);
  containerEl.addEventListener("touchcancel", () => {
    if (touchSourceEl) touchSourceEl.classList.remove("dragging");
    touchSourceEl = null;
    touchSourceId = null;
    touchTargetId = null;
    clearDragOver();
  });
}

// Render Color Swatches for List Modal
function renderListModalColorPicker() {
  const container = document.getElementById("modal-list-colors");
  if (!container) return;
  container.innerHTML = "";
  PALETTE.forEach((color) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `color-swatch-btn ${color === selectedListModalColor ? "selected" : ""}`;
    btn.style.backgroundColor = color;
    btn.title = "Pick list color";
    btn.setAttribute("aria-label", `Pick color ${color}`);
    btn.addEventListener("click", () => {
      selectedListModalColor = color;
      renderListModalColorPicker();
    });
    container.appendChild(btn);
  });
}

// Render Draggable List Tabs
function renderListTabs() {
  const tabsEl = document.getElementById("list-tabs");
  tabsEl.classList.toggle("is-editing", isEditingActivities);
  tabsEl.innerHTML = "";

  const canDelete = state.lists.length > 1;

  state.lists.forEach((list) => {
    const btn = document.createElement("div");
    btn.role = "tab";
    btn.tabIndex = 0;
    btn.draggable = true;
    btn.dataset.listId = list.id;
    btn.ariaSelected = list.id === state.activeListId ? "true" : "false";
    btn.className = `list-tab ${list.id === state.activeListId ? "active" : ""}`;
    const listColor = sanitizeHexColor(list.color, PALETTE[0]);
    btn.style.setProperty("--tab-list-color", listColor);
    btn.innerHTML = `
      <span class="drag-grip" title="Drag to reorder list" aria-hidden="true">⠿</span>
      <span class="color-dot list-tab-dot" style="background-color: ${listColor}"></span>
      <span class="list-tab-name">${escapeHtml(list.name)}</span>
      <span class="list-tab-actions">
        <button
          type="button"
          class="btn-icon edit-list-btn"
          title="Rename list"
          aria-label="Rename ${escapeHtml(list.name)}"
        >
          ${ICON_EDIT_SVG}
        </button>
        <button
          type="button"
          class="btn-icon danger delete-list-btn"
          title="Delete list"
          aria-label="Delete ${escapeHtml(list.name)}"
          ${canDelete ? "" : "disabled"}
        >
          ${ICON_TRASH_SVG}
        </button>
      </span>
    `;

    btn.addEventListener("dragstart", (e) => {
      draggedListId = list.id;
      btn.classList.add("dragging");
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData("text/plain", list.id);
    });

    btn.addEventListener("dragover", (e) => {
      if (!draggedListId || draggedListId === list.id) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      btn.classList.add("drag-over");
    });

    btn.addEventListener("dragleave", () => {
      btn.classList.remove("drag-over");
    });

    btn.addEventListener("drop", (e) => {
      e.preventDefault();
      btn.classList.remove("drag-over");
      if (!draggedListId || draggedListId === list.id) return;

      const fromIdx = state.lists.findIndex((l) => l.id === draggedListId);
      const toIdx = state.lists.findIndex((l) => l.id === list.id);
      if (fromIdx === -1 || toIdx === -1) return;

      const [moved] = state.lists.splice(fromIdx, 1);
      state.lists.splice(toIdx, 0, moved);
      draggedListId = null;
      saveState();
      renderAll();
    });

    btn.addEventListener("dragend", () => {
      draggedListId = null;
      btn.classList.remove("dragging");
      tabsEl.querySelectorAll(".list-tab").forEach((el) => el.classList.remove("drag-over"));
    });

    bindTouchReorder({
      gripEl: btn.querySelector(".drag-grip"),
      itemEl: btn,
      containerEl: tabsEl,
      itemSelector: ".list-tab",
      datasetKey: "listId",
      sourceId: list.id,
      onReorder: (fromId, toId) => {
        const fromIdx = state.lists.findIndex((l) => l.id === fromId);
        const toIdx = state.lists.findIndex((l) => l.id === toId);
        if (fromIdx === -1 || toIdx === -1) return;
        const [moved] = state.lists.splice(fromIdx, 1);
        state.lists.splice(toIdx, 0, moved);
        saveState();
        renderAll();
      }
    });

    tabsEl.appendChild(btn);
  });
}

// Render Decision Engine Card
function renderHeroListSwitcherButtons(containerEl, activePool) {
  if (!containerEl) return;
  containerEl.innerHTML = "";
  const selectedIds = activePool.selectedIds || getHeroSelectedIds();
  const isProcrastActive = selectedIds.includes(PROCRASTINATION_LIST_ID);

  state.lists.forEach((list) => {
    const isActive = !isProcrastActive && selectedIds.includes(list.id);
    const listColor = sanitizeHexColor(list.color, PALETTE[0]);
    const totalCount = list.items.length;
    const checkedCount = list.items.filter((i) => i.checked).length;

    const btn = document.createElement("button");
    btn.type = "button";
    btn.role = "tab";
    btn.dataset.heroListId = list.id;
    btn.ariaSelected = isActive ? "true" : "false";
    btn.className = `hero-list-btn ${isActive ? "active" : ""}`;
    btn.style.setProperty("--pill-list-color", listColor);
    btn.innerHTML = `
      <span class="color-dot hero-list-dot" style="background-color: ${listColor}"></span>
      <span>${escapeHtml(list.name)}</span>
      <span class="hero-count-pill">${checkedCount}/${totalCount} ready</span>
    `;
    containerEl.appendChild(btn);
  });

  // Visual divider separating multi-select Activity Lists from exclusive Procrastination List
  const dividerEl = document.createElement("span");
  dividerEl.className = "hero-list-divider";
  dividerEl.setAttribute("aria-hidden", "true");
  containerEl.appendChild(dividerEl);

  // Procrastination List switcher pill (exclusive)
  const procrastTasks = Array.isArray(state.procrastinationTasks) ? state.procrastinationTasks : [];
  const pendingCount = procrastTasks.filter((t) => !t.doneToday).length;
  const pBtn = document.createElement("button");
  pBtn.type = "button";
  pBtn.role = "tab";
  pBtn.dataset.heroListId = PROCRASTINATION_LIST_ID;
  pBtn.ariaSelected = isProcrastActive ? "true" : "false";
  pBtn.className = `hero-list-btn is-procrastination ${isProcrastActive ? "active" : ""}`;
  pBtn.style.setProperty("--pill-list-color", PROCRASTINATION_LIST_COLOR);
  pBtn.innerHTML = `
    <span class="color-dot hero-list-dot" style="background-color: ${PROCRASTINATION_LIST_COLOR}"></span>
    <span>Procrastination List</span>
    <span class="hero-count-pill">${pendingCount} pending</span>
  `;
  containerEl.appendChild(pBtn);
}

function renderDecisionCard() {
  const cardEl = document.getElementById("decision-card");
  const idleEl = document.getElementById("decision-idle");
  const rollingEl = document.getElementById("decision-rolling");
  const activeEl = document.getElementById("decision-active");

  const activeList = getActiveHeroPool();
  const activeListColor = activeList.color || PALETTE[0];
  const checkedItems = activeList.items.filter((i) => i.checked);

  cardEl.style.setProperty("--hero-list-color", activeListColor);

  renderHeroListSwitcherButtons(document.getElementById("hero-list-switcher"), activeList);
  renderHeroListSwitcherButtons(document.getElementById("active-reroll-list-switcher"), activeList);

  const candidatePillsEl = document.getElementById("hero-candidate-pills");
  if (candidatePillsEl) {
    if (checkedItems.length === 0) {
      const emptyMsg = activeList.isProcrastination
        ? "No pending procrastination tasks — add one below to roll!"
        : "No activities checked in this list yet — check some below to roll!";
      candidatePillsEl.innerHTML = `<span class="hero-empty-hint">${emptyMsg}</span>`;
    } else {
      candidatePillsEl.innerHTML = checkedItems
        .map((item) => {
          const weight = normalizeWeight(item.weight);
          const dotHtml = activeList.isMultiList
            ? `<span class="color-dot" style="background-color: ${sanitizeHexColor(item.listColor, activeListColor)}"></span>`
            : "";
          const weightHtml = weight > 1 ? `<span class="hero-chip-weight" data-weight="${weight}">${weight}x</span>` : "";
          if (activeList.isProcrastination) {
            return `<span class="hero-candidate-chip" data-item-id="${escapeHtml(item.id)}">${dotHtml}<span>${escapeHtml(item.title)}</span>${weightHtml}</span>`;
          }
          return `<button type="button" class="hero-candidate-chip is-interactive" data-item-id="${escapeHtml(item.id)}" data-list-id="${escapeHtml(item.listId || activeList.id)}" title="Click to exclude '${escapeHtml(item.title)}' from roll">${dotHtml}<span>${escapeHtml(item.title)}</span>${weightHtml}</button>`;
        })
        .join("");
    }
  }

  const decideBtn = document.getElementById("btn-decide");
  decideBtn.disabled = checkedItems.length === 0;

  const rerollBtn = document.getElementById("btn-reroll");
  if (rerollBtn) {
    rerollBtn.disabled = checkedItems.length === 0 || Boolean(completingDecisionSnapshot);
  }

  const badgeChosenEl = activeEl.querySelector(".badge-chosen");
  const completeChosenBtn = document.getElementById("btn-complete-chosen");

  if (isRolling) {
    cardEl.classList.add("is-rolling");
    cardEl.classList.remove("has-active-choice", "is-completing-win", "is-jackpot-active");
    activeEl.classList.remove("is-win-hold", "is-win-exit");
    idleEl.classList.add("hidden");
    rollingEl.classList.remove("hidden");
    activeEl.classList.add("hidden");
    return;
  }

  cardEl.classList.remove("is-rolling");

  const displayDecision = state.activeDecision || completingDecisionSnapshot;

  if (displayDecision) {
    cardEl.classList.add("has-active-choice");
    cardEl.classList.toggle("is-jackpot-active", Boolean(displayDecision.isProcrastinationJackpot));
    idleEl.classList.add("hidden");
    rollingEl.classList.add("hidden");
    activeEl.classList.remove("hidden");

    const d = displayDecision;
    const isJackpot = Boolean(d.isProcrastinationJackpot);
    const chosenColor = getListColor(
      d.listId,
      d.color || PALETTE[0]
    );
    cardEl.style.setProperty("--hero-list-color", chosenColor);
    document.getElementById("chosen-color-dot").style.backgroundColor = chosenColor;
    activeEl.style.setProperty("--chosen-color", chosenColor);
    document.getElementById("chosen-title").textContent = d.title;
    document.getElementById("chosen-list-subtitle").textContent = d.parentTitle
      ? `From: ${d.parentTitle} (Step ${d.subtaskIndex}/${d.subtaskTotal}) • ${d.listName}`
      : `From list: ${d.listName}`;
    const quipEl = document.getElementById("chosen-theme-quip");
    if (quipEl) {
      const quipText = getThemeQuip(d);
      quipEl.classList.toggle("is-jackpot-quip", isJackpot);
      if (quipText) {
        quipEl.textContent = isJackpot
          ? quipText
          : isTarotTheme()
            ? `🃏 ${quipText}`
            : isWin95Theme()
              ? `💾 ${quipText}`
              : isChristmasTheme()
                ? `🎄 ${quipText}`
                : `✨ ${quipText}`;
        quipEl.classList.remove("hidden");
      } else {
        quipEl.textContent = "";
        quipEl.classList.add("hidden");
      }
    }
    document.getElementById("chosen-probability-meta").textContent = isJackpot
      ? `1% hidden odds • Lucky draw!`
      : `${d.weight}x weight • ${d.probabilityPct}% chance (${d.candidateCount} checked)`;

    if (completingDecisionSnapshot) {
      cardEl.classList.add("is-completing-win");
      activeEl.classList.add("is-win-hold");
      activeEl.classList.toggle("is-win-exit", completingDecisionSnapshot.phase === "exit");
      if (badgeChosenEl) {
        badgeChosenEl.textContent = isAstrologyTheme()
          ? "🌟 Prophecy Fulfilled!"
          : isTarotTheme()
            ? "🃏 Card Fulfilled!"
            : isWin95Theme()
              ? "💾 Task Logged!"
              : isChristmasTheme()
                ? "🎄 Gift Unwrapped & Logged!"
                : "✓ Completed & Logged!";
        badgeChosenEl.classList.add("is-win-logged");
      }
      if (completeChosenBtn) {
        completeChosenBtn.classList.add("is-win-hold");
        if (!completeChosenBtn.querySelector(".win-check-svg")) {
          completeChosenBtn.innerHTML = `<svg class="win-check-svg" viewBox="0 0 24 24" aria-hidden="true"><polyline points="20 6 9 17 4 12"></polyline></svg> Logged!`;
        }
      }
    } else {
      cardEl.classList.remove("is-completing-win");
      activeEl.classList.remove("is-win-hold", "is-win-exit");
      if (badgeChosenEl) {
        if (isJackpot) {
          badgeChosenEl.textContent = isAstrologyTheme()
            ? "🔮 1% Cosmic Jackpot!"
            : isTarotTheme()
              ? "🃏 1% Fated Jackpot!"
              : isWin95Theme()
                ? "🎰 1% System Jackpot!"
                : isChristmasTheme()
                  ? "🎅 1% Christmas Miracle!"
                  : "🎰 1% Lottery Jackpot!";
        } else {
          badgeChosenEl.textContent = isAstrologyTheme()
            ? "🌟 Cosmic Decree"
            : isTarotTheme()
              ? "🃏 Drawn Card"
              : isWin95Theme()
                ? "💾 Selected.exe"
                : isChristmasTheme()
                  ? "🎁 Picked From the Tree"
                  : "✨ Chosen Activity";
        }
        badgeChosenEl.classList.remove("is-win-logged");
      }
      if (completeChosenBtn) {
        completeChosenBtn.classList.remove("is-win-hold");
        if (d.listId === PROCRASTINATION_LIST_ID) {
          completeChosenBtn.innerHTML = isAstrologyTheme()
            ? `🎉 Banish from the Void!`
            : isTarotTheme()
              ? `🎉 Banish the Shadow!`
              : isWin95Theme()
                ? `🗑️ Empty from Recycle Bin!`
                : isChristmasTheme()
                  ? `🎁 Clear from Naughty List!`
                  : `🎉 Mark Done!`;
        } else {
          completeChosenBtn.innerHTML = isAstrologyTheme()
            ? `✨ Fulfill Prophecy &amp; Log`
            : isTarotTheme()
              ? `✨ Honor the Card &amp; Log`
              : isWin95Theme()
                ? `✓ OK — Complete &amp; Log`
                : isChristmasTheme()
                  ? `🎄 Complete &amp; Log`
                  : `✓ Mark Complete &amp; Log`;
        }
      }
    }

    const rerollBadge = document.getElementById("active-reroll-badge");
    const sessionRerolls = Number(d.rerolls) || 0;
    if (sessionRerolls > 0) {
      rerollBadge.textContent = String(sessionRerolls);
      rerollBadge.classList.remove("hidden");
    } else {
      rerollBadge.classList.add("hidden");
    }
  } else {
    cardEl.classList.remove("has-active-choice", "is-completing-win", "is-jackpot-active");
    activeEl.classList.remove("is-win-hold", "is-win-exit");
    const quipEl = document.getElementById("chosen-theme-quip");
    if (quipEl) {
      quipEl.textContent = "";
      quipEl.classList.remove("is-jackpot-quip");
      quipEl.classList.add("hidden");
    }
    if (badgeChosenEl) {
      badgeChosenEl.textContent = isAstrologyTheme()
        ? "🌟 Cosmic Decree"
        : isTarotTheme()
          ? "🃏 Drawn Card"
          : isWin95Theme()
            ? "💾 Selected.exe"
            : isChristmasTheme()
              ? "🎁 Picked From the Tree"
              : "✨ Chosen Activity";
      badgeChosenEl.classList.remove("is-win-logged");
    }
    if (completeChosenBtn) {
      completeChosenBtn.classList.remove("is-win-hold");
      completeChosenBtn.innerHTML = isAstrologyTheme()
        ? `✨ Fulfill Prophecy &amp; Log`
        : isTarotTheme()
          ? `✨ Honor the Card &amp; Log`
          : isWin95Theme()
            ? `✓ OK — Complete &amp; Log`
            : isChristmasTheme()
              ? `🎄 Complete &amp; Log`
              : `✓ Mark Complete &amp; Log`;
    }
    idleEl.classList.remove("hidden");
    rollingEl.classList.add("hidden");
    activeEl.classList.add("hidden");
  }
}

// Render Activity Pool Items
function renderActivityPool() {
  const activeList = getActiveList();
  const checkedCount = activeList.items.filter((i) => i.checked).length;
  const countBadge = document.getElementById("current-list-count-badge");
  if (countBadge) {
    countBadge.textContent = `${checkedCount}/${activeList.items.length}`;
  }

  const toggleCheckAllBtn = document.getElementById("btn-toggle-check-all");
  if (toggleCheckAllBtn) {
    const hasItems = activeList.items.length > 0;
    toggleCheckAllBtn.disabled = !hasItems;
    toggleCheckAllBtn.textContent = checkedCount > 0 ? "Uncheck All" : "Check All";
  }

  const listEl = document.getElementById("activity-list");
  listEl.style.setProperty("--active-list-color", activeList.color || PALETTE[0]);
  listEl.classList.toggle("is-editing", isEditingActivities);
  listEl.innerHTML = "";

  syncEditModeButton("btn-edit-activities", "btn-edit-activities-label", isEditingActivities);

  const listTabsEl = document.getElementById("list-tabs");
  if (listTabsEl) {
    listTabsEl.classList.toggle("is-editing", isEditingActivities);
  }

  if (activeList.items.length === 0) {
    listEl.innerHTML = `<li class="empty-state">No activities in this list yet. Click + Add New to add one!</li>`;
    return;
  }

  const totalCheckedWeight = activeList.items
    .filter((i) => i.checked)
    .reduce((sum, i) => sum + normalizeWeight(i.weight), 0);

  const todayStr = getLogicalTodayStr();
  const completedTodayIds = new Set(
    state.logs.filter((l) => l.date === todayStr).map((l) => l.itemId)
  );

  const frag = document.createDocumentFragment();

  activeList.items.forEach((item) => {
    const li = document.createElement("li");
    li.draggable = isEditingActivities;
    li.dataset.itemId = item.id;
    const isChosen = state.activeDecision && state.activeDecision.itemId === item.id;
    const doneToday = completedTodayIds.has(item.id);
    li.className = `activity-item ${item.checked ? "" : "unchecked"} ${isChosen ? "is-chosen" : ""} ${doneToday ? "is-done-today" : ""}`;

    const weight = normalizeWeight(item.weight);
    const probPct =
      item.checked && totalCheckedWeight > 0
        ? Math.round((weight / totalCheckedWeight) * 100)
        : 0;

    const isLinkedDaily = Boolean(findDailyTaskForActivity(item));
    const dailyBadgeHtml = isLinkedDaily
      ? `<span class="activity-daily-badge" title="Also a Daily Task">Daily</span>`
      : "";

    li.innerHTML = `
      <div class="activity-left">
        <span class="drag-grip" title="Drag to reorder task" aria-hidden="true">⠿</span>
        <input
          type="checkbox"
          class="activity-checkbox"
          ${item.checked ? "checked" : ""}
          aria-label="Include ${escapeHtml(item.title)} in roll"
        />
        <div class="activity-title-group">
          <span class="activity-title" title="Click to toggle">${escapeHtml(item.title)}</span>${dailyBadgeHtml}
        </div>
      </div>
      <div class="activity-right">
        <span class="prob-label" title="Probability of being picked in next roll">
          ${item.checked ? `${probPct}%` : "—"}
        </span>
        <button
          type="button"
          class="weight-badge"
          data-weight="${weight}"
          title="Priority weight (${weight}x). Click to cycle 1x → 2x → 4x"
        >
          ${weight}x
        </button>
        <button
          type="button"
          class="btn-icon log-direct-btn ${doneToday ? "is-done" : ""}"
          aria-pressed="${doneToday ? "true" : "false"}"
          title="${doneToday ? `Completed today — click to undo '${escapeHtml(item.title)}'` : `Mark '${escapeHtml(item.title)}' as completed today`}"
        >
          ✓
        </button>
        <button
          type="button"
          class="btn-icon edit-item-btn"
          title="Edit activity"
        >
          ${ICON_EDIT_SVG}
        </button>
        <button
          type="button"
          class="btn-icon danger delete-item-btn"
          title="Delete activity"
        >
          ${ICON_TRASH_SVG}
        </button>
      </div>
    `;

    frag.appendChild(li);
  });

  listEl.replaceChildren(frag);
}

// Render Daily Tasks Card (Right Column)
function renderDailyTasks() {
  const cardEl = document.getElementById("daily-tasks-card");
  const progressBadgeEl = document.getElementById("daily-tasks-progress-badge");
  const listEl = document.getElementById("daily-tasks-list");
  listEl.classList.toggle("is-editing", isEditingDailyTasks);
  listEl.innerHTML = "";

  syncEditModeButton("btn-edit-daily", "btn-edit-daily-label", isEditingDailyTasks);

  const total = state.dailyTasks.length;
  const doneCount = state.dailyTasks.filter((t) => t.doneToday).length;
  const allDone = total > 0 && doneCount === total;
  const todayStr = getLogicalTodayStr();
  const hasActivityToday = state.logs.some((l) => l.date === todayStr);
  const scheduledDoneToday = areAllScheduledTasksDoneForDate(todayStr);
  const hasGoldStarToday = allDone && scheduledDoneToday && hasActivityToday;
  const hasSilverStarToday = allDone && scheduledDoneToday && !hasActivityToday;
  const hasBronzeStarToday = allDone && !scheduledDoneToday;

  cardEl.classList.toggle("all-done", hasGoldStarToday);
  cardEl.classList.toggle("silver-done", hasSilverStarToday);
  cardEl.classList.toggle("bronze-done", hasBronzeStarToday);
  progressBadgeEl.textContent =
    hasGoldStarToday || hasSilverStarToday || hasBronzeStarToday
      ? `★ ${doneCount}/${total} done`
      : `${doneCount}/${total} done`;
  progressBadgeEl.classList.toggle("badge-star", hasGoldStarToday);
  progressBadgeEl.classList.toggle("badge-star-silver", hasSilverStarToday);
  progressBadgeEl.classList.toggle("badge-star-bronze", hasBronzeStarToday);
  progressBadgeEl.classList.remove("badge-success");

  const catchUpBannerEl = document.getElementById("daily-catchup-banner");
  const catchUpSubEl = document.getElementById("daily-catchup-sub");
  if (catchUpBannerEl) {
    const catchUp = getActiveYesterdayDailyCatchUp(state);
    catchUpBannerEl.classList.toggle("hidden", !catchUp);
    if (catchUp && catchUpSubEl) {
      const { frozenDates } = computeStreakAndFreezes();
      const usedFreeze = frozenDates.has(catchUp.date);
      catchUpSubEl.textContent = usedFreeze
        ? `You checked ${catchUp.doneCount}/${catchUp.totalCount} daily tasks yesterday (used a ❄️ Freeze).`
        : `You checked ${catchUp.doneCount}/${catchUp.totalCount} daily tasks yesterday.`;
    }
  }

  if (total === 0) {
    listEl.innerHTML = `<li class="empty-state">Add your daily habits above to start earning ⭐ Star Badges!</li>`;
    return;
  }

  const frag = document.createDocumentFragment();

  state.dailyTasks.forEach((task) => {
    const li = document.createElement("li");
    li.draggable = isEditingDailyTasks;
    li.dataset.dailyId = task.id;
    li.className = `daily-task-item ${task.doneToday ? "done" : ""}`;

    li.innerHTML = `
      <div class="daily-task-left">
        <span class="drag-grip" title="Drag to reorder" aria-hidden="true">⠿</span>
        <div class="activity-title-group">
          <span class="daily-task-title" title="Click to toggle">${escapeHtml(task.title)}</span>
        </div>
      </div>
      <div class="daily-task-actions">
        <button
          type="button"
          class="btn-icon log-daily-btn ${task.doneToday ? "is-done" : ""}"
          title="${task.doneToday ? `Unmark '${escapeHtml(task.title)}' as done today` : `Mark '${escapeHtml(task.title)}' as completed today`}"
          aria-pressed="${task.doneToday ? "true" : "false"}"
        >
          ✓
        </button>
        <button type="button" class="btn-icon edit-daily-btn" title="Rename daily task">${ICON_EDIT_SVG}</button>
        <button type="button" class="btn-icon danger delete-daily-btn" title="Delete daily task">${ICON_TRASH_SVG}</button>
      </div>
    `;

    frag.appendChild(li);
  });

  listEl.replaceChildren(frag);
}

function renderScheduledTasks() {
  const cardEl = document.getElementById("scheduled-tasks-card");
  const progressBadgeEl = document.getElementById("scheduled-tasks-progress-badge");
  const listEl = document.getElementById("scheduled-tasks-list");
  if (!cardEl || !progressBadgeEl || !listEl) return;

  listEl.classList.toggle("is-editing", isEditingScheduledTasks);
  listEl.innerHTML = "";

  syncEditModeButton("btn-edit-scheduled", "btn-edit-scheduled-label", isEditingScheduledTasks);

  const todayBtn = document.getElementById("btn-sched-view-today");
  const upcomingBtn = document.getElementById("btn-sched-view-upcoming");
  if (todayBtn) {
    todayBtn.classList.toggle("active", scheduledViewMode === "today");
    todayBtn.setAttribute("aria-selected", scheduledViewMode === "today" ? "true" : "false");
  }
  if (upcomingBtn) {
    upcomingBtn.classList.toggle("active", scheduledViewMode === "upcoming");
    upcomingBtn.setAttribute("aria-selected", scheduledViewMode === "upcoming" ? "true" : "false");
  }

  const todayStr = getLogicalTodayStr();
  const tasks = Array.isArray(state.scheduledTasks) ? state.scheduledTasks : [];
  const hasOverdueScheduled = tasks.some((t) => isScheduledTaskOverdue(t, todayStr));
  const mobileOverdueDot = document.getElementById("mobile-nav-tasks-overdue-dot");
  if (mobileOverdueDot) {
    mobileOverdueDot.classList.toggle("hidden", !hasOverdueScheduled);
  }
  const mobileTasksBtn = document.getElementById("mobile-nav-tasks-btn");
  if (mobileTasksBtn) {
    mobileTasksBtn.setAttribute("aria-label", hasOverdueScheduled ? "Tasks (overdue items)" : "Tasks");
  }
  const dueTodayTasks = tasks.filter((t) => isTaskDueOnDate(t, todayStr));
  const doneTodayCount = dueTodayTasks.filter((t) => isScheduledTaskDoneOnDate(t, todayStr)).length;
  const allDueDone = dueTodayTasks.length > 0 && doneTodayCount === dueTodayTasks.length;

  cardEl.classList.toggle("all-done", allDueDone);
  progressBadgeEl.textContent =
    dueTodayTasks.length === 0
      ? "0 due today"
      : `${doneTodayCount}/${dueTodayTasks.length} done`;
  progressBadgeEl.classList.toggle("badge-star", allDueDone);
  progressBadgeEl.classList.toggle("badge-success", false);

  const visibleTasks =
    scheduledViewMode === "upcoming"
      ? tasks
          .filter((t) => getScheduledTaskTargetDate(t, todayStr) > todayStr)
          .sort((a, b) => {
            const da = getScheduledTaskTargetDate(a, todayStr);
            const db = getScheduledTaskTargetDate(b, todayStr);
            return da < db ? -1 : da > db ? 1 : 0;
          })
      : tasks.filter(
          (t) =>
            isTaskDueOnDate(t, todayStr) ||
            isScheduledTaskOverdue(t, todayStr) ||
            (t.type === "once" &&
              Boolean(t.dueDate) &&
              t.dueDate < todayStr &&
              isScheduledTaskDoneOnDate(t, todayStr))
        );

  if (visibleTasks.length === 0) {
    const emptyMsg =
      scheduledViewMode === "upcoming"
        ? "No upcoming tasks scheduled. Click + Add Task to create one!"
        : "Nothing scheduled for today. Click + Add Task or check Upcoming!";
    listEl.innerHTML = `<li class="empty-state">${emptyMsg}</li>`;
    return;
  }

  const frag = document.createDocumentFragment();

  visibleTasks.forEach((task) => {
    const targetDate = getScheduledTaskTargetDate(task, todayStr);
    const isAhead = targetDate > todayStr;
    const isDoneForTarget = isScheduledTaskDoneOnDate(task, targetDate);
    const meta = formatScheduledTaskMeta(task, todayStr);

    const targetDateObj = parseLocalDateStr(targetDate);
    const targetDateLabel = `${SHORT_MONTH_NAMES[targetDateObj.getMonth()]} ${targetDateObj.getDate()}`;

    const li = document.createElement("li");
    li.draggable = isEditingScheduledTasks;
    li.dataset.schedId = task.id;
    li.className = [
      "scheduled-task-item",
      isDoneForTarget ? "done" : "",
      meta.isOverdue ? "is-overdue" : ""
    ]
      .filter(Boolean)
      .join(" ");

    const showMetaPill = !(scheduledViewMode === "today" && meta.label === "Today");

    li.innerHTML = `
      <div class="daily-task-left">
        <span class="drag-grip" title="Drag to reorder" aria-hidden="true">⠿</span>
        <div class="scheduled-task-content">
          <div class="activity-title-group">
            <span class="daily-task-title" title="Click to toggle">${escapeHtml(task.title)}</span>
          </div>
          ${showMetaPill ? `
          <div class="scheduled-task-meta-row">
            <span class="sched-meta-pill ${meta.isRepeat ? "is-repeat" : ""} ${meta.isOverdue ? "is-overdue" : ""}">${escapeHtml(meta.label)}</span>
          </div>` : ""}
        </div>
      </div>
      <div class="daily-task-actions">
        <button
          type="button"
          class="btn-icon log-sched-btn ${isDoneForTarget ? "is-done" : ""}"
          title="${isDoneForTarget ? `Unmark '${escapeHtml(task.title)}'` : isAhead ? `Mark '${escapeHtml(task.title)}' complete ahead for ${targetDateLabel}` : `Mark '${escapeHtml(task.title)}' as completed today`}"
          aria-pressed="${isDoneForTarget ? "true" : "false"}"
        >✓</button>
        <button type="button" class="btn-icon edit-sched-btn" title="Edit scheduled task">${ICON_EDIT_SVG}</button>
        <button type="button" class="btn-icon danger delete-sched-btn" title="Delete scheduled task">${ICON_TRASH_SVG}</button>
      </div>
    `;

    frag.appendChild(li);
  });

  listEl.replaceChildren(frag);
}

function setScheduledModalType(type) {
  const isRepeat = type === "repeat";
  document.querySelectorAll("#sched-type-group .weight-pill-btn").forEach((btn) => {
    const selected = btn.dataset.schedType === type;
    btn.classList.toggle("is-selected", selected);
    btn.setAttribute("aria-checked", selected ? "true" : "false");
  });
  const onceOpts = document.getElementById("sched-once-options");
  const repeatOpts = document.getElementById("sched-repeat-options");
  const dateInput = document.getElementById("input-scheduled-date");
  if (onceOpts) onceOpts.classList.toggle("hidden", isRepeat);
  if (repeatOpts) repeatOpts.classList.toggle("hidden", !isRepeat);
  if (dateInput) dateInput.required = !isRepeat;
}

function setScheduledModalFreq(freq) {
  const isMonthly = freq === "monthly";
  document.querySelectorAll("#sched-freq-group .weight-pill-btn").forEach((btn) => {
    const selected = btn.dataset.schedFreq === freq;
    btn.classList.toggle("is-selected", selected);
    btn.setAttribute("aria-checked", selected ? "true" : "false");
  });
  const weeklyEl = document.getElementById("sched-weekly-picker");
  const monthlyEl = document.getElementById("sched-monthly-picker");
  if (weeklyEl) weeklyEl.classList.toggle("hidden", isMonthly);
  if (monthlyEl) monthlyEl.classList.toggle("hidden", !isMonthly);
}

function openScheduledTaskModal(existingTask = null, defaultDateStr = null) {
  const modal = document.getElementById("modal-scheduled-task");
  const titleHeading = document.getElementById("modal-scheduled-title");
  const titleInput = document.getElementById("input-scheduled-title");
  const dateInput = document.getElementById("input-scheduled-date");
  const monthdayInput = document.getElementById("input-scheduled-monthday");
  const addAnotherBtn = document.getElementById("btn-sched-modal-add-another");
  const saveBtn = document.getElementById("btn-sched-modal-save");
  if (!modal) return;

  const todayStr = getLogicalTodayStr();
  const targetDateStr = !existingTask && defaultDateStr ? defaultDateStr : todayStr;
  const targetDateObj = !existingTask && defaultDateStr ? parseLocalDateStr(defaultDateStr) : getLogicalTodayDate();
  const targetWeekday = (targetDateObj.getDay() + 6) % 7;

  editingScheduledTaskId = existingTask ? existingTask.id : null;
  if (titleHeading) titleHeading.textContent = existingTask ? "Edit Scheduled Task" : "Add Scheduled Task";
  if (addAnotherBtn) addAnotherBtn.classList.toggle("hidden", Boolean(existingTask));
  if (saveBtn) saveBtn.textContent = existingTask ? "Save Changes" : "Add Task";
  if (titleInput) titleInput.value = existingTask ? existingTask.title : "";

  const type = existingTask ? existingTask.type : "once";
  setScheduledModalType(type);

  if (dateInput) {
    dateInput.value = (existingTask && existingTask.dueDate) || targetDateStr;
  }

  const rule = (existingTask && existingTask.repeatRule) || {};
  const freq = rule.freq || "weekly";
  setScheduledModalFreq(freq);

  const selectedWeekdays = new Set(
    Array.isArray(rule.weekdays) && rule.weekdays.length > 0 ? rule.weekdays : [targetWeekday]
  );
  document.querySelectorAll("#sched-weekday-pills .weekday-pill-btn").forEach((btn) => {
    const dayIdx = Number(btn.dataset.weekday);
    const active = selectedWeekdays.has(dayIdx);
    btn.classList.toggle("is-selected", active);
    btn.setAttribute("aria-pressed", active ? "true" : "false");
  });

  if (monthdayInput) {
    monthdayInput.value = String(rule.monthDay || targetDateObj.getDate());
  }

  modal.classList.remove("hidden");
  if (titleInput) {
    titleInput.focus();
    titleInput.select();
  }
}

function closeScheduledTaskModal() {
  editingScheduledTaskId = null;
  const modal = document.getElementById("modal-scheduled-task");
  if (modal) modal.classList.add("hidden");
}

function renderProcrastinationList() {
  const cardEl = document.getElementById("procrastination-card");
  const badgeEl = document.getElementById("procrastination-count-badge");
  const listEl = document.getElementById("procrastination-list");
  if (!cardEl || !badgeEl || !listEl) return;

  listEl.classList.toggle("is-editing", isEditingProcrastination);
  listEl.innerHTML = "";

  syncEditModeButton("btn-edit-procrastination", "btn-edit-procrastination-label", isEditingProcrastination);

  const tasks = Array.isArray(state.procrastinationTasks) ? state.procrastinationTasks : [];
  const pendingCount = tasks.filter((t) => !t.doneToday).length;
  badgeEl.textContent = tasks.length === 0 ? "0 pending" : `${pendingCount} pending`;

  if (tasks.length === 0) {
    listEl.innerHTML = `<li class="empty-state">Add one-time tasks you've been putting off — complete them to celebrate and clear them tomorrow!</li>`;
    return;
  }

  const frag = document.createDocumentFragment();

  tasks.forEach((task) => {
    const li = document.createElement("li");
    li.draggable = isEditingProcrastination;
    li.dataset.procrastId = task.id;
    const subtasks = Array.isArray(task.subtasks) ? task.subtasks : [];
    const doneSubCount = subtasks.filter((s) => s.done).length;
    li.className = `procrastination-item ${task.doneToday ? "done" : ""} ${subtasks.length > 0 ? "has-subtasks" : ""}`;

    const subtaskProgressHtml =
      subtasks.length > 0
        ? `<span class="procrast-subtask-progress" title="${doneSubCount} of ${subtasks.length} subtasks done">${doneSubCount}/${subtasks.length}</span>`
        : "";

    const subtasksHtml =
      subtasks.length > 0
        ? `<ul class="procrastination-subtasks">
            ${subtasks
              .map(
                (sub) => `
              <li class="procrastination-subtask-item ${sub.done ? "done" : ""}" data-subtask-id="${escapeHtml(sub.id)}">
                <div class="procrastination-subtask-left">
                  <button
                    type="button"
                    class="btn-icon toggle-procrast-subtask-btn ${sub.done ? "is-done" : ""}"
                    title="${sub.done ? `Unmark '${escapeHtml(sub.title)}'` : `Complete '${escapeHtml(sub.title)}'`}"
                    aria-pressed="${sub.done ? "true" : "false"}"
                  >✓</button>
                  <span class="procrastination-subtask-title" title="Click to toggle">${escapeHtml(sub.title)}</span>
                </div>
                <div class="procrastination-subtask-actions">
                  <button type="button" class="btn-icon edit-procrast-subtask-btn" title="Rename subtask">${ICON_EDIT_SVG}</button>
                  <button type="button" class="btn-icon danger delete-procrast-subtask-btn" title="Delete subtask">${ICON_TRASH_SVG}</button>
                </div>
              </li>
            `
              )
              .join("")}
          </ul>`
        : "";

    li.innerHTML = `
      <div class="procrastination-main-row">
        <div class="daily-task-left">
          <span class="drag-grip" title="Drag to reorder" aria-hidden="true">⠿</span>
          <div class="activity-title-group">
            <span class="daily-task-title" title="Click to toggle">${escapeHtml(task.title)}</span>
            ${subtaskProgressHtml}
          </div>
        </div>
        <div class="daily-task-actions">
          <button
            type="button"
            class="btn btn-outline btn-xs add-procrast-subtask-btn"
            title="Add subtask"
            aria-label="Add subtask to ${escapeHtml(task.title)}"
          >+ Subtask</button>
          <button
            type="button"
            class="btn-icon log-procrast-btn ${task.doneToday ? "is-done" : ""}"
            title="${task.doneToday ? `Unmark '${escapeHtml(task.title)}'` : `Complete '${escapeHtml(task.title)}'`}"
            aria-pressed="${task.doneToday ? "true" : "false"}"
          >✓</button>
          <button type="button" class="btn-icon edit-procrast-btn" title="Rename task">${ICON_EDIT_SVG}</button>
          <button type="button" class="btn-icon danger delete-procrast-btn" title="Delete task">${ICON_TRASH_SVG}</button>
        </div>
      </div>
      ${subtasksHtml}
      ${
        inlineSubtaskTaskId === task.id
          ? `<form class="inline-quick-add inline-subtask-add" data-procrast-id="${escapeHtml(task.id)}">
              <input
                type="text"
                class="input-text inline-quick-add-input inline-subtask-input"
                placeholder="Add subtask..."
                maxlength="80"
                aria-label="Subtask name"
              />
              <button type="submit" class="btn btn-primary btn-xs inline-quick-add-btn" title="Add subtask">+</button>
              <button type="button" class="btn btn-ghost btn-xs cancel-inline-subtask-btn" title="Cancel">✕</button>
            </form>`
          : ""
      }
    `;

    frag.appendChild(li);
  });

  listEl.replaceChildren(frag);
}

function clearSweepingHighlight() {
  document
    .querySelectorAll("#hero-candidate-pills .hero-candidate-chip.is-sweeping")
    .forEach((el) => el.classList.remove("is-sweeping"));
}

function applySweepingHighlight(itemId) {
  clearSweepingHighlight();
  const escapedId = CSS.escape(itemId);
  const heroChip = document.querySelector(
    `#hero-candidate-pills .hero-candidate-chip[data-item-id="${escapedId}"]`
  );
  if (heroChip) {
    heroChip.classList.add("is-sweeping");
  }
}

function clearCompletingDecisionHold() {
  if (completingDecisionTimers.length > 0) {
    completingDecisionTimers.forEach((t) => clearTimeout(t));
    completingDecisionTimers = [];
  }
  completingDecisionSnapshot = null;
}

function spawnConfettiBurst(originEl, listColor) {
  spawnConfettiBurstFx(originEl, listColor, state.theme);
}

function triggerLotteryJackpotCelebration() {
  triggerLotteryJackpotCelebrationFx(state.theme);
}

/**
 * Snapshot current header stats so we can pop whichever pills increased.
 */
function getStatsSnapshot() {
  const { currentStreak, availableFreezes } = computeStreakAndFreezes();
  const todayStr = getLogicalTodayStr();
  const sevenDaysAgo = getLogicalTodayDate();
  sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 6);
  const sevenDaysAgoStr = toLocalDateStr(sevenDaysAgo);
  const weekCount = state.logs.filter((l) => l.date >= sevenDaysAgoStr && l.date <= todayStr).length;

  const viewedMonthPrefix = `${calYear}-${String(calMonth + 1).padStart(2, "0")}`;
  const monthCount = state.logs.filter((l) => l.date.startsWith(viewedMonthPrefix)).length;

  return { currentStreak, availableFreezes, weekCount, monthCount };
}

function animateStatBumps(prevStats) {
  animateStatBumpsFx(prevStats, getStatsSnapshot());
}

function triggerDecisionRoll(isReroll = false) {
  if (isRolling) return;
  clearCompletingDecisionHold();
  checkAndPerformDailyReset(false);

  const activeList = getActiveHeroPool();
  const checkedPool = activeList.items.filter((i) => i.checked);
  let candidates = checkedPool;

  if (candidates.length === 0) {
    showToast("Please check at least one activity first!");
    return;
  }

  const todayStr = getLogicalTodayStr();
  let nextRerollCount = 0;

  if (isReroll) {
    nextRerollCount = (state.activeDecision ? Number(state.activeDecision.rerolls) || 0 : 0) + 1;
  }

  const allCheckedCount = candidates.length;
  const totalWeightAllChecked = candidates.reduce((s, i) => s + normalizeWeight(i.weight), 0);

  if (isReroll && state.activeDecision && candidates.length > 1) {
    candidates = candidates.filter((i) => i.id !== state.activeDecision.itemId);
  }

  const availableProcrastinationTasks = (state.procrastinationTasks || []).filter(
    (t) => !t.doneToday
  );
  const hitHiddenProcrastination =
    !activeList.isProcrastination &&
    availableProcrastinationTasks.length > 0 &&
    Math.random() < 0.01;

  let chosen;
  let decisionPayload;
  let chosenListColor;

  if (hitHiddenProcrastination) {
    const rawProcrastTask =
      availableProcrastinationTasks[
        Math.floor(Math.random() * availableProcrastinationTasks.length)
      ];
    const target = getNextProcrastinationTarget(rawProcrastTask);
    chosen = {
      id: rawProcrastTask.id,
      title: target.title
    };
    chosenListColor = PROCRASTINATION_LIST_COLOR;
    decisionPayload = {
      itemId: rawProcrastTask.id,
      subtaskId: target.subtaskId,
      parentTitle: target.parentTitle,
      subtaskIndex: target.subtaskIndex,
      subtaskTotal: target.subtaskTotal,
      listId: PROCRASTINATION_LIST_ID,
      listName: "Procrastination List",
      title: target.title,
      color: chosenListColor,
      weight: 1,
      probabilityPct: 1,
      candidateCount: allCheckedCount,
      rerolls: nextRerollCount,
      isProcrastinationJackpot: true
    };
  } else {
    const picked = pickWeightedItem(candidates);
    chosen = picked.item;
    const chosenWeight = normalizeWeight(chosen.weight);
    const probabilityPct = Math.round((chosenWeight / totalWeightAllChecked) * 100);
    const chosenListId = chosen.listId || activeList.id;
    const chosenListName = chosen.listName || activeList.name;
    chosenListColor = chosen.listColor || activeList.color || PALETTE[0];
    decisionPayload = {
      itemId: chosen.id,
      subtaskId: chosen.subtaskId || null,
      parentTitle: chosen.parentTitle || null,
      subtaskIndex: chosen.subtaskIndex || 0,
      subtaskTotal: chosen.subtaskTotal || 0,
      listId: chosenListId,
      listName: chosenListName,
      title: chosen.title,
      color: chosenListColor,
      weight: chosenWeight,
      probabilityPct,
      candidateCount: allCheckedCount,
      rerolls: nextRerollCount,
      isProcrastinationJackpot: false
    };
  }

  const heroPoolMode = activeList.isProcrastination
    ? "procrastination"
    : activeList.isMultiList
      ? "multi_list"
      : "single_list";

  if (allCheckedCount === 1 && !hitHiddenProcrastination) {
    if (isReroll) {
      state.rerollsByDate[todayStr] = (Number(state.rerollsByDate[todayStr]) || 0) + 1;
    }
    state.activeDecision = decisionPayload;
    saveState();
    trackAnalyticsEvent("decide_spin", {
      is_reroll: nextRerollCount > 0,
      candidate_count: allCheckedCount,
      pool_mode: heroPoolMode
    });
    renderAll();
    triggerWinnerAura(chosenListColor);
    return;
  }

  // Animate Decelerating Slot Reel + Synchronized List Highlight Sweep
  cancelActiveRoll();
  isRolling = true;
  renderDecisionCard();

  const slotText = document.getElementById("rolling-slot-text");
  const rollDelays = getRollDelaysMs();
  const tickSequence = buildRollTickSequence(checkedPool, chosen, rollDelays.length);

  const runTick = (stepIndex) => {
    if (!isRolling) return;
    const tickItem = tickSequence[stepIndex];
    slotText.textContent = tickItem.title;
    slotText.classList.remove("slot-locked", "slot-tick");
    void slotText.offsetWidth;
    slotText.classList.add("slot-tick");

    applySweepingHighlight(tickItem.id);

    if (stepIndex >= rollDelays.length - 1) {
      slotText.classList.add("slot-locked");

      rollTimerId = setTimeout(() => {
        rollTimerId = null;
        if (!isRolling) return;
        clearSweepingHighlight();
        slotText.classList.remove("slot-locked", "slot-tick");
        isRolling = false;
        if (isReroll) {
          state.rerollsByDate[todayStr] = (Number(state.rerollsByDate[todayStr]) || 0) + 1;
        }
        state.activeDecision = decisionPayload;
        saveState();
        trackAnalyticsEvent("decide_spin", {
          is_reroll: nextRerollCount > 0,
          candidate_count: allCheckedCount,
          pool_mode: heroPoolMode,
          procrastination_jackpot: hitHiddenProcrastination
        });
        renderAll();
        if (hitHiddenProcrastination) {
          triggerLotteryJackpotCelebration();
        } else {
          triggerWinnerAura(chosenListColor);
        }
      }, Math.max(rollDelays[stepIndex], 480));
      return;
    }

    rollTimerId = setTimeout(() => runTick(stepIndex + 1), rollDelays[stepIndex]);
  };

  runTick(0);
}

function cancelActiveRoll() {
  if (rollTimerId !== null) {
    clearTimeout(rollTimerId);
    rollTimerId = null;
  }
  if (isRolling) {
    isRolling = false;
    clearSweepingHighlight();
    const slotText = document.getElementById("rolling-slot-text");
    if (slotText) {
      slotText.classList.remove("slot-locked", "slot-tick");
    }
  }
}

/**
 * Log Activity Completion to Calendar.
 * When marked as completed today (logical today), automatically unchecks the activity for the day.
 */
function logActivityCompletion(item, list, dateStr = getLogicalTodayStr(), originEl = null) {
  checkAndPerformDailyReset(false);
  const todayStr = getLogicalTodayStr();
  const prevStats = getStatsSnapshot();
  const resolvedColor = list.color || PALETTE[0];

  const newLog = {
    id: uid("log"),
    date: dateStr,
    timestamp: new Date().toISOString(),
    itemId: item.id,
    itemTitle: item.title,
    listId: list.id,
    listName: list.name,
    color: resolvedColor
  };

  state.logs.push(newLog);

  const isCompletingActiveHero =
    dateStr === todayStr &&
    state.activeDecision &&
    state.activeDecision.itemId === item.id;

  // If completed for today, automatically uncheck it for the rest of the day (until 3am reset)
  // and mark any linked Daily Task as complete for today (one-way sync).
  if (dateStr === todayStr) {
    state.lists.forEach((l) => {
      l.items.forEach((it) => {
        if (it.id === item.id) {
          it.checked = false;
        }
      });
    });

    const linkedDailyTask = findDailyTaskForActivity(item);
    if (linkedDailyTask && !linkedDailyTask.doneToday) {
      linkedDailyTask.doneToday = true;
    }

    if (isCompletingActiveHero) {
      if (!prefersReducedMotion()) {
        clearCompletingDecisionHold();
        completingDecisionSnapshot = {
          ...state.activeDecision,
          phase: "hold"
        };
        const exitTimer = setTimeout(() => {
          if (completingDecisionSnapshot) {
            completingDecisionSnapshot.phase = "exit";
            renderDecisionCard();
          }
        }, 750);
        const doneTimer = setTimeout(() => {
          completingDecisionSnapshot = null;
          completingDecisionTimers = [];
          renderDecisionCard();
        }, 1200);
        completingDecisionTimers.push(exitTimer, doneTimer);
      }
      state.activeDecision = null;
    }
  }

  selectedDateStr = dateStr;

  const [y, m] = dateStr.split("-").map(Number);
  calYear = y;
  calMonth = m - 1;

  const wasGoldToday =
    dateStr === todayStr &&
    getStarStatusForDate(todayStr, state.logs.filter((l) => l.date === todayStr).length > 1).hasGoldStar;
  const wasPerfectBefore = dateStr === todayStr && wasGoldToday && isTodayPerfectWeekSunday();

  if (dateStr === todayStr) {
    evaluateTodayDailyStar(false);
  }

  const todayStarAfter =
    dateStr === todayStr ? getStarStatusForDate(todayStr, true) : null;

  saveState();
  trackAnalyticsEvent("activity_completed", {
    from_active_decision: isCompletingActiveHero
  });
  spawnConfettiBurst(originEl, resolvedColor);
  renderAll();
  animateStatBumps(prevStats);
  const celebratedPerfectWeek =
    dateStr === todayStr && announcePerfectWeekIfEarned(wasPerfectBefore, originEl);
  if (celebratedPerfectWeek) {
    if (!wasGoldToday && todayStarAfter && todayStarAfter.hasGoldStar) {
      trackAnalyticsEvent("daily_star_earned", { star_type: "gold" });
    }
  } else if (dateStr === todayStr && !wasGoldToday && todayStarAfter && todayStarAfter.hasGoldStar) {
    trackAnalyticsEvent("daily_star_earned", { star_type: "gold" });
    showToast(`Completed "${item.title}"! ★ Upgraded to Gold Daily Star!`);
  } else if (
    dateStr === todayStr &&
    todayStarAfter &&
    todayStarAfter.hasBronzeStar &&
    !todayStarAfter.scheduledDone
  ) {
    showToast(`Completed "${item.title}"! Finish today's To-Do & Schedule tasks for a Gold Star!`);
  } else {
    showToast(`Completed "${item.title}"! 🎉`);
  }
  announceFreezeIfEarned(prevStats.availableFreezes);
}

const calendarController = createCalendarController({
  getState: () => state,
  getCalView: () => ({ calYear, calMonth, selectedDateStr }),
  setCalView: (next) => {
    if (typeof next.calYear === "number") calYear = next.calYear;
    if (typeof next.calMonth === "number") calMonth = next.calMonth;
    if (typeof next.selectedDateStr === "string") selectedDateStr = next.selectedDateStr;
  },
  computeStreakAndFreezes,
  computePerfectWeeks,
  isTodayPerfectWeekSunday,
  announcePerfectWeekIfEarned,
  getListColor,
  getStatsSnapshot,
  animateStatBumps,
  evaluateTodayDailyStar,
  saveState,
  renderAll,
  openInputModal,
  openConfirmModal,
  showToast,
  recordDeletedIds,
  clearDeletedIds,
  logActivityCompletion,
  spawnConfettiBurst,
  trackAnalyticsEvent
});

function closeCalendarDayPopover() {
  calendarController.closeCalendarDayPopover();
}

function renderCalendar() {
  calendarController.renderCalendar();
}

function renderDayInspector() {
  calendarController.renderDayInspector();
}

// Compute Streaks, Streak Freezes, Weekly/Monthly Stats & Top Activities
function renderStatsAndInsights() {
  const {
    currentStreak,
    bestStreak,
    availableFreezes,
    consecutiveActive
  } = computeStreakAndFreezes();

  const todayStr = getLogicalTodayStr();
  const sevenDaysAgo = getLogicalTodayDate();
  sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 6);
  const sevenDaysAgoStr = toLocalDateStr(sevenDaysAgo);
  const weekCount = state.logs.filter((l) => l.date >= sevenDaysAgoStr && l.date <= todayStr).length;

  const viewedMonthPrefix = `${calYear}-${String(calMonth + 1).padStart(2, "0")}`;
  const monthCount = state.logs.filter((l) => l.date.startsWith(viewedMonthPrefix)).length;

  document.getElementById("stat-current-streak").textContent = `${currentStreak}d`;
  document.getElementById("stat-best-streak").textContent = `(Best: ${bestStreak}d)`;

  const travelActiveToday = isTravelActiveToday();
  const streakPillEl = document.getElementById("stat-pill-streak");
  const streakTravelBadgeEl = document.getElementById("stat-streak-travel-badge");
  if (streakPillEl) {
    streakPillEl.classList.toggle("is-travel-active", travelActiveToday);
    streakPillEl.setAttribute(
      "title",
      travelActiveToday
        ? state.travelMode
          ? "Travel Mode active — streak paused & protected (click to end)"
          : "Travel Mode active until tomorrow — streak paused & protected (click to manage)"
        : "Consecutive days with at least one completed activity AND all Daily Tasks completed (protected by Streak Freezes)"
    );
  }
  if (streakTravelBadgeEl) {
    streakTravelBadgeEl.classList.toggle("hidden", !travelActiveToday);
  }

  const travelMenuBtn = document.getElementById("btn-travel-mode");
  const travelMenuStatus = document.getElementById("travel-mode-menu-status");
  if (travelMenuBtn) {
    travelMenuBtn.setAttribute("aria-checked", String(travelActiveToday));
    travelMenuBtn.classList.toggle("is-travel-on", travelActiveToday);
  }
  if (travelMenuStatus) {
    if (state.travelMode) {
      travelMenuStatus.textContent = "On";
    } else if (isTravelDate(todayStr)) {
      travelMenuStatus.textContent = "Until tomorrow";
    } else {
      travelMenuStatus.textContent = "Off";
    }
    travelMenuStatus.classList.toggle("is-active", travelActiveToday);
  }

  const travelBannerEl = document.getElementById("travel-mode-banner");
  const travelBannerCopyEl = document.getElementById("travel-mode-banner-copy");
  const travelBannerEndBtn = document.getElementById("btn-travel-banner-end");
  if (travelBannerEl) {
    travelBannerEl.classList.toggle("hidden", !travelActiveToday);
  }
  if (travelBannerCopyEl) {
    travelBannerCopyEl.textContent = state.travelMode
      ? "Travel Mode is active — your streak is paused and protected."
      : "Travel Mode ends tomorrow — today stays protected and your streak resumes tomorrow.";
  }
  if (travelBannerEndBtn) {
    travelBannerEndBtn.textContent = state.travelMode ? "End Travel Mode" : "Manage";
  }

  const freezeCountEl = document.getElementById("stat-freeze-count");
  const freezeSubEl = document.getElementById("stat-freeze-sub");
  if (freezeCountEl) {
    freezeCountEl.textContent = `${availableFreezes}/${MAX_STREAK_FREEZES}`;
  }
  if (freezeSubEl) {
    freezeSubEl.textContent =
      availableFreezes >= MAX_STREAK_FREEZES
        ? "(Maxed!)"
        : `(${consecutiveActive}/${STREAK_FREEZE_INTERVAL}d to +1)`;
  }

  document.getElementById("stat-week-count").textContent = String(weekCount);
  document.getElementById("stat-month-count").textContent = String(monthCount);

  const starPillEl = document.getElementById("stat-pill-daily-star");
  const starIconEl = document.getElementById("stat-daily-star-icon");
  const starValueEl = document.getElementById("stat-daily-star-value");
  const starSubEl = document.getElementById("stat-daily-star-sub");
  if (starPillEl && starIconEl && starValueEl && starSubEl) {
    const sp = getTodayStarProgress();
    const dailyPart = sp.dailyTotal === 0 ? "○ Daily Tasks (none)" : `${sp.allDailyDone ? "✓" : "○"} Daily (${sp.dailyDone}/${sp.dailyTotal})`;
    const activityPart = `${sp.hasActivityToday ? "✓" : "○"} 1+ Activity`;
    const schedPart = sp.schedDue === 0 ? "✓ To-Do (none due)" : `${sp.allSchedDone ? "✓" : "○"} To-Do (${sp.schedDone}/${sp.schedDue})`;
    const breakdown = `${dailyPart} • ${activityPart} • ${schedPart}`;

    starPillEl.classList.toggle("is-gold", sp.starTier === "gold");
    starPillEl.classList.toggle("is-silver", sp.starTier === "silver");
    starPillEl.classList.toggle("is-bronze", sp.starTier === "bronze");
    if (sp.starTier === "gold") {
      starIconEl.textContent = "⭐";
      starValueEl.textContent = "Gold";
      starSubEl.textContent = "(Earned!)";
      starPillEl.setAttribute("title", `Today's Gold Star earned! ${breakdown}`);
    } else if (sp.starTier === "silver") {
      starIconEl.textContent = "★";
      starValueEl.textContent = "Silver";
      starSubEl.textContent = "(Need 1+ activity)";
      starPillEl.setAttribute("title", `Silver Star earned! For Gold: ${breakdown}`);
    } else if (sp.starTier === "bronze") {
      starIconEl.textContent = "★";
      starValueEl.textContent = "Bronze";
      starSubEl.textContent = "(Need to-do)";
      starPillEl.setAttribute("title", `Bronze Star earned! Finish today's to-do tasks to upgrade: ${breakdown}`);
    } else {
      starIconEl.textContent = "☆";
      starValueEl.textContent = `${sp.criteriaMet}/${sp.criteriaTotal}`;
      starSubEl.textContent = "(To Gold)";
      starPillEl.setAttribute("title", `Today's Gold Star (${sp.criteriaMet}/${sp.criteriaTotal}): ${breakdown}`);
    }
  }

  document.getElementById("total-alltime-count").textContent = `${state.logs.length} total`;

  const { totalPerfectWeeks, bestConsecutivePerfectWeeks } = computePerfectWeeks();
  const pwTotalEl = document.getElementById("insights-pw-total");
  const pwBestEl = document.getElementById("insights-pw-best");
  if (pwTotalEl) pwTotalEl.textContent = String(totalPerfectWeeks);
  if (pwBestEl) pwBestEl.textContent = String(bestConsecutivePerfectWeeks);

  const currentTitleByItemId = new Map();
  state.lists.forEach((list) => {
    (list.items || []).forEach((item) => {
      if (item.id && item.title) {
        currentTitleByItemId.set(item.id, item.title);
      }
    });
  });

  const countsMap = new Map();
  state.logs.forEach((l) => {
    const key = l.itemId || l.itemTitle;
    const resolvedTitle = (l.itemId && currentTitleByItemId.get(l.itemId)) || l.itemTitle;
    const resolvedColor = getListColor(l.listId, l.color || PALETTE[0]);
    const existing = countsMap.get(key) || { title: resolvedTitle, count: 0, color: resolvedColor };
    existing.count++;
    existing.title = resolvedTitle;
    existing.color = resolvedColor;
    countsMap.set(key, existing);
  });

  const sortedTop = Array.from(countsMap.values())
    .sort((a, b) => b.count - a.count)
    .slice(0, 8);

  const topContainer = document.getElementById("top-activities-list");
  topContainer.innerHTML = "";

  if (sortedTop.length === 0) {
    topContainer.innerHTML = `<div class="empty-state">Complete your first activity to see your breakdown!</div>`;
    return;
  }

  const maxCount = sortedTop[0].count;
  sortedTop.forEach((entry) => {
    const pct = Math.max(8, Math.round((entry.count / maxCount) * 100));
    const row = document.createElement("div");
    row.className = "top-activity-row";
    row.innerHTML = `
      <div class="top-activity-labels">
        <span>${escapeHtml(entry.title)}</span>
        <span class="text-muted">${entry.count}×</span>
      </div>
      <div class="top-bar-track">
        <div class="top-bar-fill" style="width: ${pct}%; background-color: ${sanitizeHexColor(entry.color)}"></div>
      </div>
    `;
    topContainer.appendChild(row);
  });
}

function renderCollapsibleCards() {
  const configs = [
    {
      key: "activityLists",
      cardId: "pool-card",
      bodyId: "pool-card-body",
      btnId: "btn-toggle-activity-lists",
      label: "Activity Lists"
    },
    {
      key: "dailyTasks",
      cardId: "daily-tasks-card",
      bodyId: "daily-tasks-card-body",
      btnId: "btn-toggle-daily-tasks",
      label: "Daily Tasks"
    },
    {
      key: "scheduledTasks",
      cardId: "scheduled-tasks-card",
      bodyId: "scheduled-tasks-card-body",
      btnId: "btn-toggle-scheduled-tasks",
      label: "To-Do & Schedule"
    },
    {
      key: "procrastination",
      cardId: "procrastination-card",
      bodyId: "procrastination-card-body",
      btnId: "btn-toggle-procrastination",
      label: "Procrastination List"
    },
    {
      key: "insights",
      cardId: "insights-card",
      bodyId: "insights-card-body",
      btnId: "btn-toggle-insights",
      label: "All-Time Breakdown"
    }
  ];

  configs.forEach(({ key, cardId, bodyId, btnId, label }) => {
    const isCollapsed = Boolean(state.collapsedCards && state.collapsedCards[key]);
    const cardEl = document.getElementById(cardId);
    const bodyEl = document.getElementById(bodyId);
    const btnEl = document.getElementById(btnId);

    if (cardEl) {
      cardEl.classList.toggle("is-collapsed", isCollapsed);
    }
    if (bodyEl) {
      bodyEl.inert = isCollapsed;
    }
    if (btnEl) {
      const actionLabel = `${isCollapsed ? "Expand" : "Collapse"} ${label}`;
      btnEl.setAttribute("aria-expanded", isCollapsed ? "false" : "true");
      btnEl.setAttribute("title", actionLabel);
      btnEl.setAttribute("aria-label", actionLabel);
    }
  });
}

function setMobileView(viewName) {
  const validViews = ["decide", "tasks", "calendar"];
  const nextView = validViews.includes(viewName) ? viewName : "decide";
  const shell = document.getElementById("app-shell");
  if (shell) {
    shell.setAttribute("data-mobile-view", nextView);
  }
  document.querySelectorAll(".mobile-nav-btn").forEach((btn) => {
    const isActive = btn.dataset.mobileView === nextView;
    btn.classList.toggle("active", isActive);
    btn.setAttribute("aria-pressed", isActive ? "true" : "false");
  });
}

function renderAll() {
  applyTheme();
  renderCollapsibleCards();
  renderListTabs();
  renderDecisionCard();
  renderActivityPool();
  renderDailyTasks();
  renderScheduledTasks();
  renderProcrastinationList();
  renderCalendar();
  renderDayInspector();
  renderStatsAndInsights();
}

function bindDelegatedListContainers() {
  // 0a. Delegated Activity List Tabs (select, rename, delete)
  const listTabsEl = document.getElementById("list-tabs");
  if (listTabsEl) {
    listTabsEl.addEventListener("click", (e) => {
      const tab = e.target.closest(".list-tab");
      if (!tab) return;
      const listId = tab.dataset.listId;
      const list = state.lists.find((l) => l.id === listId);
      if (!list) return;

      if (e.target.closest(".edit-list-btn")) {
        e.stopPropagation();
        openInputModal({
          title: "Rename List",
          label: "List Name",
          initialValue: list.name,
          placeholder: "Enter list name...",
          showColorPicker: true,
          initialColor: sanitizeHexColor(list.color, PALETTE[0]),
          onSave: (name, color) => {
            list.name = name;
            list.color = sanitizeHexColor(color, PALETTE[0]);
            if (state.activeDecision && state.activeDecision.listId === list.id) {
              state.activeDecision.listName = name;
            }
            syncListColorReferences(list);
            saveState();
            renderAll();
            showToast(`Updated list "${name}"`);
          }
        });
        return;
      }

      if (e.target.closest(".delete-list-btn")) {
        e.stopPropagation();
        if (state.lists.length <= 1) return;
        openConfirmModal(
          "Delete List",
          `Are you sure you want to delete list "${list.name}" and its items? (Past calendar logs will be kept)`,
          () => {
            const linkedDailyIds = (list.items || [])
              .map((item) => findDailyTaskForActivity(item))
              .filter(Boolean)
              .map((t) => t.id);
            if (linkedDailyIds.length > 0) {
              const linkedSet = new Set(linkedDailyIds);
              state.dailyTasks = state.dailyTasks.filter((t) => !linkedSet.has(t.id));
            }
            recordDeletedIds(
              list.id,
              ...(list.items || []).map((i) => i.id),
              ...linkedDailyIds
            );
            state.lists = state.lists.filter((l) => l.id !== list.id);
            if (Array.isArray(state.heroListIds)) {
              state.heroListIds = state.heroListIds.filter((id) => id !== list.id);
            }
            if (state.activeListId === list.id) {
              state.activeListId = state.lists[0].id;
            }
            if (state.activeDecision && state.activeDecision.listId === list.id) {
              state.activeDecision = null;
            }
            evaluateTodayDailyStar(false);
            saveState();
            renderAll();
            showToast(`Deleted list "${list.name}"`);
          }
        );
        return;
      }

      if (e.target.closest(".list-tab-actions")) return;
      if (isRolling) return;
      if (state.activeListId !== list.id) {
        state.activeListId = list.id;
        saveState(true, { uiOnly: true });
        renderListTabs();
        renderActivityPool();
        renderDecisionCard();
      }
    });

    listTabsEl.addEventListener("keydown", (e) => {
      const tab = e.target.closest(".list-tab");
      if (!tab || e.target !== tab) return;
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        if (isRolling) return;
        const listId = tab.dataset.listId;
        if (listId && state.activeListId !== listId) {
          state.activeListId = listId;
          saveState(true, { uiOnly: true });
          renderListTabs();
          renderActivityPool();
          renderDecisionCard();
        }
      }
    });
  }

  // 0b. Delegated Hero List Switcher (idle & active re-roll)
  const handleHeroSwitcherClick = (e) => {
    const btn = e.target.closest(".hero-list-btn[data-hero-list-id]");
    if (!btn || isRolling) return;
    const listId = btn.dataset.heroListId;
    if (listId === PROCRASTINATION_LIST_ID) {
      state.heroListIds = [PROCRASTINATION_LIST_ID];
      saveState();
      renderDecisionCard();
      return;
    }
    const list = state.lists.find((l) => l.id === listId);
    if (!list) return;
    const current = getHeroSelectedIds();
    if (current.includes(PROCRASTINATION_LIST_ID)) {
      state.heroListIds = [list.id];
      state.activeListId = list.id;
    } else if (current.includes(list.id)) {
      if (current.length > 1) {
        const nextIds = current.filter((id) => id !== list.id);
        state.heroListIds = nextIds;
        if (!nextIds.includes(state.activeListId)) {
          state.activeListId = nextIds[nextIds.length - 1];
        }
      } else {
        state.activeListId = list.id;
      }
    } else {
      state.heroListIds = [...current, list.id];
      state.activeListId = list.id;
    }
    saveState();
    renderListTabs();
    renderActivityPool();
    renderDecisionCard();
  };
  document.getElementById("hero-list-switcher")?.addEventListener("click", handleHeroSwitcherClick);
  document.getElementById("active-reroll-list-switcher")?.addEventListener("click", handleHeroSwitcherClick);

  // 0c. Delegated Calendar Hover Tooltips & Day Popover
  calendarController.bindCalendarEvents();

  // 1. Activity Pool List
  const activityListEl = document.getElementById("activity-list");
  if (activityListEl) {
    activityListEl.addEventListener("change", (e) => {
      if (!e.target.classList.contains("activity-checkbox")) return;
      const li = e.target.closest(".activity-item");
      const activeList = getActiveList();
      const item = li && activeList.items.find((i) => i.id === li.dataset.itemId);
      if (!item) return;
      item.checked = !item.checked;
      saveState();
      renderListTabs();
      renderActivityPool();
      renderDecisionCard();
    });

    activityListEl.addEventListener("click", (e) => {
      const li = e.target.closest(".activity-item");
      if (!li) return;
      const activeList = getActiveList();
      const item = activeList.items.find((i) => i.id === li.dataset.itemId);
      if (!item) return;

      if (e.target.closest(".activity-title")) {
        item.checked = !item.checked;
        saveState();
        renderListTabs();
        renderActivityPool();
        renderDecisionCard();
      } else if (e.target.closest(".weight-badge")) {
        const currentIdx = WEIGHT_STEPS.indexOf(normalizeWeight(item.weight));
        item.weight = WEIGHT_STEPS[(currentIdx + 1) % WEIGHT_STEPS.length];
        saveState();
        renderActivityPool();
        renderDecisionCard();
      } else if (e.target.closest(".log-direct-btn")) {
        const logBtn = e.target.closest(".log-direct-btn");
        const todayStr = getLogicalTodayStr();
        const todayLogs = state.logs.filter((l) => l.date === todayStr && l.itemId === item.id);
        if (todayLogs.length > 0) {
          recordDeletedIds(...todayLogs.map((l) => l.id));
          state.logs = state.logs.filter((l) => !(l.date === todayStr && l.itemId === item.id));
          state.lists.forEach((l) => {
            l.items.forEach((it) => {
              if (it.id === item.id) {
                it.checked = true;
              }
            });
          });
          const linkedDailyTask = findDailyTaskForActivity(item);
          if (linkedDailyTask) {
            linkedDailyTask.doneToday = false;
          }
          evaluateTodayDailyStar(false);
          saveState();
          renderAll();
          showToast(`Unmarked "${item.title}" for today.`);
          return;
        }
        logActivityCompletion(item, activeList, todayStr, logBtn);
      } else if (e.target.closest(".edit-item-btn")) {
        openInputModal({
          title: "Edit Activity",
          label: "Activity Name",
          initialValue: item.title,
          placeholder: "Enter activity name...",
          showWeightPicker: true,
          initialWeight: normalizeWeight(item.weight),
          showDailyTaskToggle: true,
          initialIsDailyTask: Boolean(findDailyTaskForActivity(item)),
          onSave: (newTitle, _color, newWeight, _subtasks, isDailyTask) => {
            item.title = newTitle;
            item.weight = normalizeWeight(newWeight);
            if (state.activeDecision && state.activeDecision.itemId === item.id) {
              state.activeDecision.title = newTitle;
            }
            syncActivityDailyLink(item, isDailyTask);
            evaluateTodayDailyStar(false);
            saveState();
            renderAll();
            showToast(`Updated "${newTitle}"`);
          }
        });
      } else if (e.target.closest(".delete-item-btn")) {
        openConfirmModal(
          "Delete Activity",
          `Are you sure you want to delete "${item.title}" from "${activeList.name}"?`,
          () => {
            syncActivityDailyLink(item, false);
            recordDeletedIds(item.id);
            activeList.items = activeList.items.filter((i) => i.id !== item.id);
            if (state.activeDecision && state.activeDecision.itemId === item.id) {
              state.activeDecision = null;
            }
            evaluateTodayDailyStar(false);
            saveState();
            renderAll();
            showToast(`Deleted "${item.title}"`);
          }
        );
      }
    });

    bindListDragReorder({
      containerEl: activityListEl,
      itemSelector: ".activity-item",
      datasetKey: "itemId",
      onReorder: (fromId, toId) => {
        const activeList = getActiveList();
        if (reorderArrayById(activeList.items, fromId, toId)) {
          saveState();
          renderActivityPool();
        }
      }
    });
  }

  // 2. Daily Tasks List & Yesterday Catch-Up Nudge
  document.getElementById("btn-daily-catchup-confirm")?.addEventListener("click", (e) => {
    checkAndPerformDailyReset(false);
    const catchUp = getActiveYesterdayDailyCatchUp(state);
    if (!catchUp) {
      renderDailyTasks();
      return;
    }
    const catchUpSnapshot = { ...catchUp, dismissed: false };
    const yesterdayStr = catchUp.date;
    const prevStats = getStatsSnapshot();
    const prevStreakInfo = computeStreakAndFreezes();

    state.dailyStarsByDate[yesterdayStr] = true;
    if (!state.dailyCatchUpDatesByDate || typeof state.dailyCatchUpDatesByDate !== "object") {
      state.dailyCatchUpDatesByDate = {};
    }
    state.dailyCatchUpDatesByDate[yesterdayStr] = true;
    clearDeletedIds(`star_${yesterdayStr}`, `catchup_${yesterdayStr}`);
    state.yesterdayDailyCatchUp = null;

    saveState();
    const nextStreakInfo = computeStreakAndFreezes();
    const hasActivityYesterday = state.logs.some((l) => l.date === yesterdayStr);
    const yesterdayStar = getStarStatusForDate(yesterdayStr, hasActivityYesterday);
    const starType = yesterdayStar.hasGoldStar
      ? "gold"
      : yesterdayStar.hasSilverStar
        ? "silver"
        : "bronze";
    trackAnalyticsEvent("daily_star_earned", {
      star_type: starType,
      is_yesterday_catchup: true
    });

    spawnConfettiBurst(e.currentTarget, "#eab308");
    renderAll();
    animateStatBumps(prevStats);

    const refundedFreeze =
      prevStreakInfo.frozenDates.has(yesterdayStr) &&
      !nextStreakInfo.frozenDates.has(yesterdayStr);
    const restoredStreak = nextStreakInfo.currentStreak > prevStreakInfo.currentStreak;
    const toastMsg = refundedFreeze
      ? "⭐ Yesterday's Daily Tasks marked done — ❄️ Streak Freeze refunded!"
      : restoredStreak
        ? `⭐ Yesterday's Daily Tasks marked done — 🔥 ${nextStreakInfo.currentStreak}-day streak restored!`
        : "⭐ Yesterday's Daily Tasks marked done!";

    showToast(toastMsg, {
      actionLabel: "Undo",
      onAction: () => {
        delete state.dailyStarsByDate[yesterdayStr];
        if (state.dailyCatchUpDatesByDate) {
          delete state.dailyCatchUpDatesByDate[yesterdayStr];
        }
        recordDeletedIds(`star_${yesterdayStr}`, `catchup_${yesterdayStr}`);
        state.yesterdayDailyCatchUp = catchUpSnapshot;
        saveState();
        renderAll();
      }
    });
  });

  document.getElementById("btn-daily-catchup-dismiss")?.addEventListener("click", () => {
    if (state.yesterdayDailyCatchUp && typeof state.yesterdayDailyCatchUp === "object") {
      state.yesterdayDailyCatchUp.dismissed = true;
      saveState();
    }
    renderDailyTasks();
  });

  const dailyListEl = document.getElementById("daily-tasks-list");
  if (dailyListEl) {
    dailyListEl.addEventListener("click", (e) => {
      const li = e.target.closest(".daily-task-item");
      if (!li) return;
      const task = state.dailyTasks.find((t) => t.id === li.dataset.dailyId);
      if (!task) return;

      if (e.target.closest(".log-daily-btn") || e.target.closest(".daily-task-title")) {
        checkAndPerformDailyReset(false);
        const prevStats = getStatsSnapshot();
        const wasPerfectBefore = isTodayPerfectWeekSunday();
        task.doneToday = !task.doneToday;
        const linkedActivity = findActivityForDailyTask(task);
        if (linkedActivity) {
          if (task.doneToday) {
            state.lists.forEach((l) => {
              (l.items || []).forEach((it) => {
                if (it.id === linkedActivity.id) {
                  it.checked = false;
                }
              });
            });
          } else {
            const todayStr = getLogicalTodayStr();
            const todayLogs = state.logs.filter(
              (l) => l.date === todayStr && l.itemId === linkedActivity.id
            );
            if (todayLogs.length > 0) {
              recordDeletedIds(...todayLogs.map((l) => l.id));
              state.logs = state.logs.filter(
                (l) => !(l.date === todayStr && l.itemId === linkedActivity.id)
              );
            }
            state.lists.forEach((l) => {
              (l.items || []).forEach((it) => {
                if (it.id === linkedActivity.id) {
                  it.checked = true;
                }
              });
            });
          }
        }
        const dailyTargetEl = e.target.closest(".log-daily-btn") || li;
        if (task.doneToday) {
          spawnConfettiBurst(dailyTargetEl, "#eab308");
        }
        evaluateTodayDailyStar(true);
        saveState();
        if (task.doneToday) {
          trackAnalyticsEvent("daily_completed");
        }
        renderAll();
        animateStatBumps(prevStats);
        if (task.doneToday) {
          announcePerfectWeekIfEarned(wasPerfectBefore, dailyTargetEl);
        }
        announceFreezeIfEarned(prevStats.availableFreezes);
      } else if (e.target.closest(".edit-daily-btn")) {
        openInputModal({
          title: "Rename Daily Task",
          label: "Daily Task Name",
          initialValue: task.title,
          placeholder: "Enter daily task name...",
          onSave: (newTitle) => {
            task.title = newTitle;
            const linkedActivity = findActivityForDailyTask(task);
            if (linkedActivity) {
              linkedActivity.title = newTitle;
              if (state.activeDecision && state.activeDecision.itemId === linkedActivity.id) {
                state.activeDecision.title = newTitle;
              }
            }
            saveState();
            renderAll();
            showToast(`Renamed daily task to "${newTitle}"`);
          }
        });
      } else if (e.target.closest(".delete-daily-btn")) {
        openConfirmModal(
          "Delete Daily Task",
          `Are you sure you want to delete daily task "${task.title}"?`,
          () => {
            unlinkDailyTaskFromActivities(task.id);
            recordDeletedIds(task.id);
            state.dailyTasks = state.dailyTasks.filter((t) => t.id !== task.id);
            evaluateTodayDailyStar(false);
            saveState();
            renderAll();
            showToast(`Deleted daily task "${task.title}"`);
          }
        );
      }
    });

    bindListDragReorder({
      containerEl: dailyListEl,
      itemSelector: ".daily-task-item",
      datasetKey: "dailyId",
      onReorder: (fromId, toId) => {
        if (reorderArrayById(state.dailyTasks, fromId, toId)) {
          saveState();
          renderDailyTasks();
        }
      }
    });
  }

  // 3. Scheduled Tasks List
  const schedListEl = document.getElementById("scheduled-tasks-list");
  if (schedListEl) {
    schedListEl.addEventListener("click", (e) => {
      const li = e.target.closest(".scheduled-task-item");
      if (!li) return;
      const tasks = Array.isArray(state.scheduledTasks) ? state.scheduledTasks : [];
      const task = tasks.find((t) => t.id === li.dataset.schedId);
      if (!task) return;

      if (e.target.closest(".log-sched-btn") || e.target.closest(".daily-task-title")) {
        if (isEditingScheduledTasks) return;
        checkAndPerformDailyReset(false);
        const currentToday = getLogicalTodayStr();
        const activeTargetDate = getScheduledTaskTargetDate(task, currentToday);
        const activeIsAhead = activeTargetDate > currentToday;
        const prevStats = getStatsSnapshot();
        const wasGold = getStarStatusForDate(
          currentToday,
          state.logs.some((l) => l.date === currentToday)
        ).hasGoldStar;
        const wasPerfectBefore = !activeIsAhead && isTodayPerfectWeekSunday();

        if (!task.completedDates || typeof task.completedDates !== "object") {
          task.completedDates = {};
        }
        if (!task.completedAtByDate || typeof task.completedAtByDate !== "object") {
          task.completedAtByDate = {};
        }
        let markedDoneNow = false;
        if (task.completedDates[activeTargetDate]) {
          recordDeletedIds(`sched_done_${task.id}_${activeTargetDate}`);
          delete task.completedDates[activeTargetDate];
          delete task.completedAtByDate[activeTargetDate];
        } else {
          clearDeletedIds(`sched_done_${task.id}_${activeTargetDate}`);
          task.completedDates[activeTargetDate] = true;
          task.completedAtByDate[activeTargetDate] = currentToday;
          markedDoneNow = true;
          const targetEl = e.target.closest(".log-sched-btn") || li;
          spawnConfettiBurst(targetEl, "#eab308");
        }

        evaluateTodayDailyStar(false);
        const nowGold = getStarStatusForDate(
          currentToday,
          state.logs.some((l) => l.date === currentToday)
        ).hasGoldStar;

        saveState();
        if (markedDoneNow) {
          trackAnalyticsEvent("todo_completed", {
            is_scheduled_ahead: activeIsAhead
          });
        }
        renderScheduledTasks();
        renderDailyTasks();
        renderCalendar();
        renderDayInspector();
        renderStatsAndInsights();
        animateStatBumps(prevStats);

        const schedTargetEl = e.target.closest(".log-sched-btn") || li;
        const celebratedPerfectWeek =
          markedDoneNow &&
          !activeIsAhead &&
          announcePerfectWeekIfEarned(wasPerfectBefore, schedTargetEl);

        if (markedDoneNow && activeIsAhead) {
          const dObj = parseLocalDateStr(activeTargetDate);
          const dLabel = `${SHORT_MONTH_NAMES[dObj.getMonth()]} ${dObj.getDate()}`;
          showToast(`Completed "${task.title}" ahead of schedule (for ${dLabel})!`);
        } else if (celebratedPerfectWeek) {
          if (!wasGold && nowGold) {
            trackAnalyticsEvent("daily_star_earned", { star_type: "gold" });
          }
        } else if (!wasGold && nowGold) {
          trackAnalyticsEvent("daily_star_earned", { star_type: "gold" });
          showToast(`Completed "${task.title}"! ⭐ Gold Daily Star earned!`);
        }
        announceFreezeIfEarned(prevStats.availableFreezes);
      } else if (e.target.closest(".edit-sched-btn")) {
        openScheduledTaskModal(task);
      } else if (e.target.closest(".delete-sched-btn")) {
        openConfirmModal(
          "Delete Scheduled Task",
          `Are you sure you want to delete "${task.title}"?`,
          () => {
            recordDeletedIds(task.id);
            state.scheduledTasks = state.scheduledTasks.filter((t) => t.id !== task.id);
            evaluateTodayDailyStar(false);
            saveState();
            renderScheduledTasks();
            renderDailyTasks();
            renderCalendar();
            renderDayInspector();
            renderStatsAndInsights();
            showToast(`Deleted task "${task.title}"`);
          }
        );
      }
    });

    bindListDragReorder({
      containerEl: schedListEl,
      itemSelector: ".scheduled-task-item",
      datasetKey: "schedId",
      onReorder: (fromId, toId) => {
        if (reorderArrayById(state.scheduledTasks, fromId, toId)) {
          saveState();
          renderScheduledTasks();
        }
      }
    });
  }

  // 4. Procrastination List
  const procrastListEl = document.getElementById("procrastination-list");
  if (procrastListEl) {
    procrastListEl.addEventListener("click", (e) => {
      const li = e.target.closest(".procrastination-item");
      if (!li) return;
      const tasks = Array.isArray(state.procrastinationTasks) ? state.procrastinationTasks : [];
      const task = tasks.find((t) => t.id === li.dataset.procrastId);
      if (!task) return;

      const subtaskEl = e.target.closest(".procrastination-subtask-item");
      if (subtaskEl) {
        if (!Array.isArray(task.subtasks)) task.subtasks = [];
        const sub = task.subtasks.find((s) => s.id === subtaskEl.dataset.subtaskId);
        if (!sub) return;

        if (e.target.closest(".toggle-procrast-subtask-btn") || e.target.closest(".procrastination-subtask-title")) {
          if (isEditingProcrastination) return;
          checkAndPerformDailyReset(false);
          sub.done = !sub.done;
          if (sub.done) {
            clearDeletedIds(`sub_undone_${sub.id}`);
          } else {
            recordDeletedIds(`sub_undone_${sub.id}`);
          }
          const allSubtasksDone = task.subtasks.length > 0 && task.subtasks.every((s) => s.done);
          task.doneToday = allSubtasksDone;
          if (allSubtasksDone) {
            clearDeletedIds(`proc_undone_${task.id}`);
          } else {
            recordDeletedIds(`proc_undone_${task.id}`);
          }

          if (
            sub.done &&
            state.activeDecision &&
            state.activeDecision.listId === PROCRASTINATION_LIST_ID &&
            state.activeDecision.itemId === task.id &&
            state.activeDecision.subtaskId === sub.id
          ) {
            state.activeDecision = null;
          }

          saveState();
          if (allSubtasksDone) {
            trackAnalyticsEvent("procrastination_completed", {
              from_active_decision: false
            });
          }
          renderProcrastinationList();
          renderDecisionCard();
          if (allSubtasksDone) {
            triggerBigProcrastinationCelebration(e.target.closest(".toggle-procrast-subtask-btn") || subtaskEl);
            showToast(`🎉 Finally tackled "${task.title}"! It'll vanish tomorrow!`);
          } else if (sub.done) {
            spawnConfettiBurst(e.target.closest(".toggle-procrast-subtask-btn") || subtaskEl, PROCRASTINATION_LIST_COLOR);
            const doneCount = task.subtasks.filter((s) => s.done).length;
            showToast(`✓ Step done (${doneCount}/${task.subtasks.length}) for "${task.title}"`);
          }
          return;
        } else if (e.target.closest(".edit-procrast-subtask-btn")) {
          openInputModal({
            title: "Rename Subtask",
            label: "Subtask Name",
            initialValue: sub.title,
            placeholder: "Enter subtask name...",
            onSave: (newTitle) => {
              sub.title = newTitle;
              if (
                state.activeDecision &&
                state.activeDecision.listId === PROCRASTINATION_LIST_ID &&
                state.activeDecision.itemId === task.id &&
                state.activeDecision.subtaskId === sub.id
              ) {
                state.activeDecision.title = newTitle;
              }
              saveState();
              renderProcrastinationList();
              renderDecisionCard();
              showToast(`Renamed subtask to "${newTitle}"`);
            }
          });
          return;
        } else if (e.target.closest(".delete-procrast-subtask-btn")) {
          openConfirmModal(
            "Delete Subtask",
            `Are you sure you want to delete "${sub.title}"?`,
            () => {
              recordDeletedIds(sub.id);
              task.subtasks = task.subtasks.filter((s) => s.id !== sub.id);
              if (task.subtasks.length > 0 && task.subtasks.every((s) => s.done)) {
                task.doneToday = true;
                clearDeletedIds(`proc_undone_${task.id}`);
              }
              if (
                state.activeDecision &&
                state.activeDecision.listId === PROCRASTINATION_LIST_ID &&
                state.activeDecision.itemId === task.id &&
                state.activeDecision.subtaskId === sub.id
              ) {
                state.activeDecision = null;
              }
              saveState();
              renderProcrastinationList();
              renderDecisionCard();
              showToast(`Deleted subtask "${sub.title}"`);
            }
          );
          return;
        }
      }

      if (e.target.closest(".add-procrast-subtask-btn")) {
        inlineSubtaskTaskId = inlineSubtaskTaskId === task.id ? null : task.id;
        renderProcrastinationList();
        if (inlineSubtaskTaskId === task.id) {
          const inputEl = procrastListEl.querySelector(
            `.procrastination-item[data-procrast-id="${CSS.escape(task.id)}"] .inline-subtask-input`
          );
          if (inputEl) inputEl.focus();
        }
      } else if (e.target.closest(".cancel-inline-subtask-btn")) {
        inlineSubtaskTaskId = null;
        renderProcrastinationList();
      } else if (e.target.closest(".log-procrast-btn") || e.target.closest(".daily-task-title")) {
        if (isEditingProcrastination) return;
        checkAndPerformDailyReset(false);
        task.doneToday = !task.doneToday;
        if (task.doneToday) {
          clearDeletedIds(`proc_undone_${task.id}`);
        } else {
          recordDeletedIds(`proc_undone_${task.id}`);
        }
        if (
          task.doneToday &&
          state.activeDecision &&
          state.activeDecision.listId === PROCRASTINATION_LIST_ID &&
          state.activeDecision.itemId === task.id
        ) {
          state.activeDecision = null;
        }
        saveState();
        if (task.doneToday) {
          trackAnalyticsEvent("procrastination_completed", {
            from_active_decision: false
          });
        }
        renderProcrastinationList();
        renderDecisionCard();
        if (task.doneToday) {
          const targetEl = e.target.closest(".log-procrast-btn") || li;
          triggerBigProcrastinationCelebration(targetEl);
          showToast(`🎉 Finally tackled "${task.title}"! It'll vanish tomorrow!`);
        }
      } else if (e.target.closest(".edit-procrast-btn")) {
        openInputModal({
          title: "Rename Procrastination Task",
          label: "Task Name",
          initialValue: task.title,
          placeholder: "Enter task name...",
          onSave: (newTitle) => {
            task.title = newTitle;
            if (
              state.activeDecision &&
              state.activeDecision.listId === PROCRASTINATION_LIST_ID &&
              state.activeDecision.itemId === task.id
            ) {
              state.activeDecision.title = newTitle;
            }
            saveState();
            renderProcrastinationList();
            renderDecisionCard();
            showToast(`Renamed task to "${newTitle}"`);
          }
        });
      } else if (e.target.closest(".delete-procrast-btn")) {
        openConfirmModal(
          "Delete Procrastination Task",
          `Are you sure you want to delete "${task.title}"?`,
          () => {
            recordDeletedIds(task.id);
            state.procrastinationTasks = state.procrastinationTasks.filter((t) => t.id !== task.id);
            if (
              state.activeDecision &&
              state.activeDecision.listId === PROCRASTINATION_LIST_ID &&
              state.activeDecision.itemId === task.id
            ) {
              state.activeDecision = null;
            }
            saveState();
            renderProcrastinationList();
            renderDecisionCard();
            showToast(`Deleted task "${task.title}"`);
          }
        );
      }
    });

    procrastListEl.addEventListener("submit", (e) => {
      const form = e.target.closest(".inline-subtask-add");
      if (!form) return;
      e.preventDefault();
      const taskId = form.dataset.procrastId;
      const task = (state.procrastinationTasks || []).find((t) => t.id === taskId);
      const inputEl = form.querySelector(".inline-subtask-input");
      const subTitle = inputEl ? inputEl.value.trim() : "";
      if (!task || !subTitle) return;

      if (!Array.isArray(task.subtasks)) task.subtasks = [];
      task.subtasks.push({
        id: uid("sub"),
        title: subTitle,
        done: false
      });
      task.doneToday = false;
      recordDeletedIds(`proc_undone_${task.id}`);
      saveState();
      renderProcrastinationList();
      renderDecisionCard();
      showToast(`Added subtask "${subTitle}"`);

      const nextInputEl = procrastListEl.querySelector(
        `.procrastination-item[data-procrast-id="${CSS.escape(task.id)}"] .inline-subtask-input`
      );
      if (nextInputEl) nextInputEl.focus();
    });

    bindListDragReorder({
      containerEl: procrastListEl,
      itemSelector: ".procrastination-item",
      datasetKey: "procrastId",
      onReorder: (fromId, toId) => {
        if (reorderArrayById(state.procrastinationTasks, fromId, toId)) {
          saveState();
          renderProcrastinationList();
        }
      }
    });
  }
}

// Wire Up Event Listeners
function initEvents() {
  bindDelegatedListContainers();
  // Theme & Settings dropdowns
  const closeThemeDropdowns = () => {
    document.querySelectorAll(".theme-dropdown").forEach((dd) => dd.classList.add("hidden"));
    document.querySelectorAll(".theme-picker-btn").forEach((btn) => btn.setAttribute("aria-expanded", "false"));
  };

  const closeSettingsDropdown = () => {
    document.querySelectorAll(".settings-dropdown").forEach((dd) => dd.classList.add("hidden"));
    document.querySelectorAll(".btn-settings-toggle").forEach((btn) => btn.setAttribute("aria-expanded", "false"));
  };

  const closeAccountDropdown = () => {
    const dd = document.getElementById("account-dropdown");
    const btn = document.getElementById("btn-account-toggle");
    if (dd) dd.classList.add("hidden");
    if (btn) btn.setAttribute("aria-expanded", "false");
  };

  const bindThemePicker = (pickerId, btnId, dropdownId) => {
    const picker = document.getElementById(pickerId);
    const btn = document.getElementById(btnId);
    const dropdown = document.getElementById(dropdownId);
    if (!picker || !btn || !dropdown) return;

    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const willOpen = dropdown.classList.contains("hidden");
      closeThemeDropdowns();
      closeSettingsDropdown();
      closeAccountDropdown();
      if (willOpen) {
        dropdown.classList.remove("hidden");
        btn.setAttribute("aria-expanded", "true");
      }
    });

    dropdown.querySelectorAll(".theme-option").forEach((opt) => {
      opt.addEventListener("click", (e) => {
        e.stopPropagation();
        const nextTheme = normalizeTheme(opt.dataset.themeValue);
        if (nextTheme !== state.theme) {
          state.theme = nextTheme;
          randomizeThemeHeroPrompt(state.theme);
          saveState();
          applyTheme(true);
          renderDecisionCard();
        }
        closeThemeDropdowns();
      });
    });
  };

  bindThemePicker("theme-picker-header", "btn-theme-toggle", "theme-dropdown-header");

  const bindSettingsMenu = (btnId, dropdownId) => {
    const toggleBtn = document.getElementById(btnId);
    const dropdown = document.getElementById(dropdownId);
    if (!toggleBtn || !dropdown) return;
    toggleBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      const willOpen = dropdown.classList.contains("hidden");
      closeThemeDropdowns();
      closeSettingsDropdown();
      closeAccountDropdown();
      if (willOpen) {
        dropdown.classList.remove("hidden");
        toggleBtn.setAttribute("aria-expanded", "true");
      }
    });
    dropdown.addEventListener("click", () => {
      closeSettingsDropdown();
    });
  };

  bindSettingsMenu("btn-settings-toggle", "settings-dropdown");

  // Relocate single Theme & Data menus between header (desktop) and footer (mobile <= 640px)
  const mobileMenuQuery = window.matchMedia("(max-width: 640px)");
  const syncUtilityMenuPlacement = () => {
    const headerActions = document.querySelector(".header-actions");
    const footerWrap = document.getElementById("footer-data-wrap");
    const themePicker = document.getElementById("theme-picker-header");
    const settingsWrap = document.getElementById("settings-menu-wrap");
    if (!headerActions || !footerWrap || !themePicker || !settingsWrap) return;

    const isMobile = mobileMenuQuery.matches;
    const targetParent = isMobile ? footerWrap : headerActions;
    if (themePicker.parentElement !== targetParent) {
      targetParent.appendChild(themePicker);
    }
    if (settingsWrap.parentElement !== targetParent) {
      targetParent.appendChild(settingsWrap);
    }
    themePicker.classList.toggle("theme-picker-up", isMobile);
    settingsWrap.classList.toggle("settings-menu-up", isMobile);
    closeThemeDropdowns();
    closeSettingsDropdown();
  };
  syncUtilityMenuPlacement();
  if (typeof mobileMenuQuery.addEventListener === "function") {
    mobileMenuQuery.addEventListener("change", syncUtilityMenuPlacement);
  } else if (typeof mobileMenuQuery.addListener === "function") {
    mobileMenuQuery.addListener(syncUtilityMenuPlacement);
  }

  const accountToggleBtn = document.getElementById("btn-account-toggle");
  const accountDropdown = document.getElementById("account-dropdown");
  if (accountToggleBtn && accountDropdown) {
    accountToggleBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      const willOpen = accountDropdown.classList.contains("hidden");
      closeThemeDropdowns();
      closeSettingsDropdown();
      closeAccountDropdown();
      if (willOpen) {
        accountDropdown.classList.remove("hidden");
        accountToggleBtn.setAttribute("aria-expanded", "true");
      }
    });
    accountDropdown.addEventListener("click", (e) => {
      e.stopPropagation();
    });
  }

  const googleSignInBtn = document.getElementById("btn-google-signin");
  if (googleSignInBtn) {
    googleSignInBtn.addEventListener("click", () => {
      closeAccountDropdown();
      window.DecideForMeCloud?.signInWithGoogle();
    });
  }

  // Username + Password Auth Modal
  const usernameModal = document.getElementById("modal-username-auth");
  const usernameForm = document.getElementById("form-username-auth");
  const usernameInput = document.getElementById("input-auth-username");
  const passwordInput = document.getElementById("input-auth-password");
  const tabSignIn = document.getElementById("tab-username-signin");
  const tabSignUp = document.getElementById("tab-username-signup");
  const authNote = document.getElementById("username-auth-note");
  const authError = document.getElementById("username-auth-error");
  const authSubmitBtn = document.getElementById("btn-username-auth-submit");
  const authCancelBtn = document.getElementById("btn-username-auth-cancel");
  let usernameAuthMode = "signin";

  const setUsernameAuthMode = (mode) => {
    usernameAuthMode = mode === "signup" ? "signup" : "signin";
    const isSignUp = usernameAuthMode === "signup";
    if (tabSignIn) {
      tabSignIn.classList.toggle("is-active", !isSignUp);
      tabSignIn.setAttribute("aria-selected", String(!isSignUp));
    }
    if (tabSignUp) {
      tabSignUp.classList.toggle("is-active", isSignUp);
      tabSignUp.setAttribute("aria-selected", String(isSignUp));
    }
    if (passwordInput) {
      passwordInput.autocomplete = isSignUp ? "new-password" : "current-password";
    }
    if (authNote) {
      authNote.textContent = isSignUp
        ? "No email required — keep your username & password safe (there is no email reset)."
        : "Sign in with your username and password to sync across devices.";
    }
    if (authSubmitBtn) {
      authSubmitBtn.textContent = isSignUp ? "Create Account" : "Sign In";
    }
    if (authError) {
      authError.textContent = "";
      authError.classList.add("hidden");
    }
  };

  const closeUsernameAuthModal = () => {
    if (usernameModal) usernameModal.classList.add("hidden");
  };

  const openUsernameAuthModal = () => {
    if (!usernameModal) return;
    setUsernameAuthMode("signin");
    if (usernameForm) usernameForm.reset();
    usernameModal.classList.remove("hidden");
    if (usernameInput) usernameInput.focus();
  };
  openUsernameAuthModalHandler = openUsernameAuthModal;

  const usernameSignInBtn = document.getElementById("btn-username-signin");
  if (usernameSignInBtn) {
    usernameSignInBtn.addEventListener("click", () => {
      closeAccountDropdown();
      openUsernameAuthModal();
    });
  }

  if (tabSignIn) tabSignIn.addEventListener("click", () => setUsernameAuthMode("signin"));
  if (tabSignUp) tabSignUp.addEventListener("click", () => setUsernameAuthMode("signup"));
  if (authCancelBtn) authCancelBtn.addEventListener("click", closeUsernameAuthModal);
  if (usernameModal) {
    usernameModal.addEventListener("click", (e) => {
      if (e.target === usernameModal) closeUsernameAuthModal();
    });
  }

  if (usernameForm) {
    usernameForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!window.DecideForMeCloud?.signInWithUsername) return;
      if (authError) {
        authError.textContent = "";
        authError.classList.add("hidden");
      }
      if (authSubmitBtn) authSubmitBtn.disabled = true;
      try {
        await window.DecideForMeCloud.signInWithUsername(
          usernameInput?.value || "",
          passwordInput?.value || "",
          usernameAuthMode === "signup"
        );
        closeUsernameAuthModal();
      } catch (err) {
        if (authError) {
          authError.textContent = err?.message || "Could not sign in. Please try again.";
          authError.classList.remove("hidden");
        }
      } finally {
        if (authSubmitBtn) authSubmitBtn.disabled = false;
      }
    });
  }

  const googleSignOutBtn = document.getElementById("btn-google-signout");
  if (googleSignOutBtn) {
    googleSignOutBtn.addEventListener("click", () => {
      closeAccountDropdown();
      window.DecideForMeCloud?.signOut();
    });
  }

  document.addEventListener("click", (e) => {
    if (!e.target.closest(".theme-picker")) {
      closeThemeDropdowns();
    }
    if (!e.target.closest(".settings-menu-wrap")) {
      closeSettingsDropdown();
    }
    if (!e.target.closest(".account-menu-wrap")) {
      closeAccountDropdown();
    }
    if (
      !e._keepCalendarPopover &&
      calendarController.getOpenCalendarPopoverDate() &&
      !e.target.closest("#cal-day-popover") &&
      !e.target.closest("#calendar-grid .cal-day") &&
      !e.target.closest("#calendar-grid .week-day-row")
    ) {
      closeCalendarDayPopover();
    }
  });

  // Interactive Hero Candidate Chips (click to exclude from roll with Undo)
  const heroCandidatePillsEl = document.getElementById("hero-candidate-pills");
  if (heroCandidatePillsEl) {
    heroCandidatePillsEl.addEventListener("click", (e) => {
      if (isRolling) return;
      const chip = e.target.closest(".hero-candidate-chip.is-interactive");
      if (!chip) return;
      const itemId = chip.dataset.itemId;
      const listId = chip.dataset.listId;
      const targetList = state.lists.find((l) => l.id === listId);
      const targetItem = targetList ? targetList.items.find((i) => i.id === itemId) : null;
      if (!targetItem || !targetItem.checked) return;

      targetItem.checked = false;
      saveState();
      renderActivityPool();
      renderDecisionCard();

      showToast(`Excluded "${targetItem.title}" from roll`, {
        actionLabel: "Undo",
        onAction: () => {
          targetItem.checked = true;
          saveState();
          renderActivityPool();
          renderDecisionCard();
        }
      });
    });
  }

  // Inline Quick-Add Forms (Daily Checklist, Procrastination List, To-Do & Schedule)
  const quickAddDailyForm = document.getElementById("form-quick-add-daily");
  const quickAddDailyInput = document.getElementById("input-quick-add-daily");
  if (quickAddDailyForm && quickAddDailyInput) {
    quickAddDailyForm.addEventListener("submit", (e) => {
      e.preventDefault();
      const title = quickAddDailyInput.value.trim();
      if (!title) return;
      state.dailyTasks.push({
        id: uid("daily"),
        title,
        doneToday: false
      });
      quickAddDailyInput.value = "";
      evaluateTodayDailyStar(true);
      saveState();
      renderAll();
      showToast(`Added daily task "${title}"`);
    });
  }

  const quickAddProcrastForm = document.getElementById("form-quick-add-procrastination");
  const quickAddProcrastInput = document.getElementById("input-quick-add-procrastination");
  if (quickAddProcrastForm && quickAddProcrastInput) {
    quickAddProcrastForm.addEventListener("submit", (e) => {
      e.preventDefault();
      const title = quickAddProcrastInput.value.trim();
      if (!title) return;
      if (!Array.isArray(state.procrastinationTasks)) {
        state.procrastinationTasks = [];
      }
      state.procrastinationTasks.push({
        id: uid("proc"),
        title,
        doneToday: false,
        subtasks: []
      });
      quickAddProcrastInput.value = "";
      saveState();
      renderProcrastinationList();
      renderDecisionCard();
      showToast(`Added "${title}" to Procrastination List`);
    });
  }

  const quickAddSchedForm = document.getElementById("form-quick-add-scheduled");
  const quickAddSchedInput = document.getElementById("input-quick-add-scheduled");
  if (quickAddSchedForm && quickAddSchedInput) {
    quickAddSchedForm.addEventListener("submit", (e) => {
      e.preventDefault();
      const title = quickAddSchedInput.value.trim();
      if (!title) return;
      if (!Array.isArray(state.scheduledTasks)) {
        state.scheduledTasks = [];
      }
      const todayStr = getLogicalTodayStr();
      state.scheduledTasks.push({
        id: uid("sched"),
        title,
        type: "once",
        dueDate: todayStr,
        completedDates: {},
        createdAt: todayStr
      });
      scheduledViewMode = "today";
      quickAddSchedInput.value = "";
      evaluateTodayDailyStar(false);
      saveState();
      renderAll();
      showToast(`Added "${title}" for Today`);
    });
  }

  // Sticky Mobile Bottom Navigation
  document.querySelectorAll(".mobile-nav-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      setMobileView(btn.dataset.mobileView);
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
  });

  // Mobile Stat Pill Tap Explanations (desktop uses native hover title tooltips)
  document.querySelectorAll(".stats-bar .stat-pill").forEach((pill) => {
    pill.addEventListener("click", () => {
      if (pill.id === "stat-pill-streak" && isTravelActiveToday()) {
        openTravelEndModal();
        return;
      }
      if (
        !window.matchMedia("(max-width: 640px)").matches &&
        !window.matchMedia("(hover: none)").matches
      ) {
        return;
      }
      const explanation = pill.getAttribute("title");
      if (explanation) {
        showToast(explanation);
      }
    });
  });

  // Decide For Me & Active Choice Actions
  document.getElementById("btn-decide").addEventListener("click", () => triggerDecisionRoll(false));
  document.getElementById("btn-reroll").addEventListener("click", () => triggerDecisionRoll(true));

  document.getElementById("btn-complete-chosen").addEventListener("click", (e) => {
    if (!state.activeDecision || completingDecisionSnapshot) return;
    const d = state.activeDecision;
    if (d.listId === PROCRASTINATION_LIST_ID) {
      checkAndPerformDailyReset(false);
      const task = (state.procrastinationTasks || []).find((t) => t.id === d.itemId);
      let completedWholeTask = true;
      let doneSubCount = 0;
      let totalSubCount = 0;

      if (task) {
        if (d.subtaskId && Array.isArray(task.subtasks)) {
          const sub = task.subtasks.find((s) => s.id === d.subtaskId);
          if (sub) {
            sub.done = true;
            clearDeletedIds(`sub_undone_${sub.id}`);
          }
          totalSubCount = task.subtasks.length;
          doneSubCount = task.subtasks.filter((s) => s.done).length;
          completedWholeTask = totalSubCount === 0 || doneSubCount >= totalSubCount;
          if (completedWholeTask) {
            task.doneToday = true;
            clearDeletedIds(`proc_undone_${task.id}`);
          }
        } else {
          task.doneToday = true;
          clearDeletedIds(`proc_undone_${task.id}`);
        }
      }

      state.activeDecision = null;
      saveState();

      if (completedWholeTask) {
        trackAnalyticsEvent("procrastination_completed", {
          from_active_decision: true
        });
        renderAll();
        triggerBigProcrastinationCelebration(e.currentTarget);
        showToast(`🎉 Finally tackled "${(task && task.title) || d.title}"! It'll vanish tomorrow!`);
      } else {
        renderAll();
        spawnConfettiBurst(e.currentTarget, PROCRASTINATION_LIST_COLOR);
        showToast(`✓ Completed step "${d.title}"! (${doneSubCount}/${totalSubCount} done)`);
      }
      return;
    }
    const listColor = getListColor(d.listId, d.color || PALETTE[0]);
    logActivityCompletion(
      { id: d.itemId, title: d.title },
      { id: d.listId, name: d.listName, color: listColor },
      getLogicalTodayStr(),
      e.currentTarget
    );
  });

  // About Modal Actions
  const aboutBtn = document.getElementById("btn-about");
  const aboutCloseBtn = document.getElementById("btn-about-close");
  const aboutModalEl = document.getElementById("modal-about");
  if (aboutBtn) aboutBtn.addEventListener("click", openAboutModal);
  if (aboutCloseBtn) aboutCloseBtn.addEventListener("click", closeAboutModal);

  const checkUpdatesBtn = document.getElementById("btn-check-updates");
  if (checkUpdatesBtn) checkUpdatesBtn.addEventListener("click", checkForAppUpdates);
  if (aboutModalEl) {
    aboutModalEl.addEventListener("click", (e) => {
      if (e.target === aboutModalEl) closeAboutModal();
    });
  }

  // Confirmation Pop-up Modal Actions
  document.getElementById("btn-confirm-cancel").addEventListener("click", closeConfirmModal);
  document.getElementById("btn-confirm-accept").addEventListener("click", () => {
    if (typeof pendingConfirmAction === "function") {
      pendingConfirmAction();
    }
    closeConfirmModal();
  });

  // Smart Check All / Uncheck All Toggle
  const toggleCheckAllBtn = document.getElementById("btn-toggle-check-all");
  if (toggleCheckAllBtn) {
    toggleCheckAllBtn.addEventListener("click", () => {
      const activeList = getActiveList();
      const anyChecked = activeList.items.some((i) => i.checked);
      activeList.items.forEach((i) => (i.checked = !anyChecked));
      saveState();
      renderAll();
    });
  }

  // Edit Mode Toggles for Activity List & Daily Tasks
  const editActivitiesBtn = document.getElementById("btn-edit-activities");
  if (editActivitiesBtn) {
    editActivitiesBtn.addEventListener("click", () => {
      isEditingActivities = !isEditingActivities;
      renderActivityPool();
    });
  }

  const editDailyBtn = document.getElementById("btn-edit-daily");
  if (editDailyBtn) {
    editDailyBtn.addEventListener("click", () => {
      isEditingDailyTasks = !isEditingDailyTasks;
      renderDailyTasks();
    });
  }

  // Collapsible Card Toggles (entire card header is clickable)
  const bindCollapsibleHeader = (cardId, stateKey) => {
    const cardEl = document.getElementById(cardId);
    if (!cardEl) return;
    const headerEl = cardEl.querySelector(":scope > .section-header, :scope > .inspector-header");
    if (!headerEl) return;
    headerEl.classList.add("is-collapsible-header");
    headerEl.addEventListener("click", (e) => {
      if (e.target.closest("button:not(.btn-collapse-toggle), a, input")) return;
      state.collapsedCards[stateKey] = !state.collapsedCards[stateKey];
      saveState(true, { uiOnly: true });
      renderCollapsibleCards();
    });
  };

  bindCollapsibleHeader("pool-card", "activityLists");
  bindCollapsibleHeader("daily-tasks-card", "dailyTasks");
  bindCollapsibleHeader("scheduled-tasks-card", "scheduledTasks");
  bindCollapsibleHeader("procrastination-card", "procrastination");
  bindCollapsibleHeader("insights-card", "insights");

  const editProcrastinationBtn = document.getElementById("btn-edit-procrastination");
  if (editProcrastinationBtn) {
    editProcrastinationBtn.addEventListener("click", () => {
      isEditingProcrastination = !isEditingProcrastination;
      renderProcrastinationList();
    });
  }

  // To-Do & Schedule: View Switcher, Edit Mode, and Add/Edit Modal Events
  const schedViewTodayBtn = document.getElementById("btn-sched-view-today");
  if (schedViewTodayBtn) {
    schedViewTodayBtn.addEventListener("click", () => {
      scheduledViewMode = "today";
      renderScheduledTasks();
    });
  }

  const schedViewUpcomingBtn = document.getElementById("btn-sched-view-upcoming");
  if (schedViewUpcomingBtn) {
    schedViewUpcomingBtn.addEventListener("click", () => {
      scheduledViewMode = "upcoming";
      renderScheduledTasks();
    });
  }

  const editScheduledBtn = document.getElementById("btn-edit-scheduled");
  if (editScheduledBtn) {
    editScheduledBtn.addEventListener("click", () => {
      isEditingScheduledTasks = !isEditingScheduledTasks;
      renderScheduledTasks();
    });
  }

  const addScheduledBtn = document.getElementById("btn-add-scheduled");
  if (addScheduledBtn) {
    addScheduledBtn.addEventListener("click", () => {
      openScheduledTaskModal(null);
    });
  }

  const schedTypeGroup = document.getElementById("sched-type-group");
  if (schedTypeGroup) {
    schedTypeGroup.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-sched-type]");
      if (btn) setScheduledModalType(btn.dataset.schedType);
    });
  }

  const schedFreqGroup = document.getElementById("sched-freq-group");
  if (schedFreqGroup) {
    schedFreqGroup.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-sched-freq]");
      if (btn) setScheduledModalFreq(btn.dataset.schedFreq);
    });
  }

  const schedWeekdayPills = document.getElementById("sched-weekday-pills");
  if (schedWeekdayPills) {
    schedWeekdayPills.addEventListener("click", (e) => {
      const btn = e.target.closest(".weekday-pill-btn");
      if (!btn) return;
      const next = !btn.classList.contains("is-selected");
      btn.classList.toggle("is-selected", next);
      btn.setAttribute("aria-pressed", next ? "true" : "false");
    });
  }

  const schedTodayBtn = document.getElementById("btn-sched-today");
  if (schedTodayBtn) {
    schedTodayBtn.addEventListener("click", () => {
      const dateInput = document.getElementById("input-scheduled-date");
      if (dateInput) dateInput.value = getLogicalTodayStr();
    });
  }

  const schedTomorrowBtn = document.getElementById("btn-sched-tomorrow");
  if (schedTomorrowBtn) {
    schedTomorrowBtn.addEventListener("click", () => {
      const dateInput = document.getElementById("input-scheduled-date");
      if (dateInput) dateInput.value = getAdjacentDateStr(getLogicalTodayStr(), 1);
    });
  }

  const schedCancelBtn = document.getElementById("btn-sched-modal-cancel");
  if (schedCancelBtn) {
    schedCancelBtn.addEventListener("click", closeScheduledTaskModal);
  }

  const schedModalBackdrop = document.getElementById("modal-scheduled-task");
  if (schedModalBackdrop) {
    schedModalBackdrop.addEventListener("click", (e) => {
      if (e.target === schedModalBackdrop) closeScheduledTaskModal();
    });
  }

  const saveScheduledTaskFromModal = ({ closeAfter = true } = {}) => {
    const titleInput = document.getElementById("input-scheduled-title");
    const title = titleInput ? titleInput.value.trim() : "";
    if (!title) {
      if (titleInput) {
        titleInput.reportValidity();
        titleInput.focus();
      }
      return false;
    }

    const selectedTypeBtn = document.querySelector("#sched-type-group .weight-pill-btn.is-selected");
    const type = selectedTypeBtn ? selectedTypeBtn.dataset.schedType : "once";
    const todayStr = getLogicalTodayStr();

    let dueDate = todayStr;
    let repeatRule = null;

    if (type === "once") {
      const dateInput = document.getElementById("input-scheduled-date");
      dueDate = (dateInput && dateInput.value) || todayStr;
    } else {
      const selectedFreqBtn = document.querySelector("#sched-freq-group .weight-pill-btn.is-selected");
      const freq = selectedFreqBtn ? selectedFreqBtn.dataset.schedFreq : "weekly";
      if (freq === "monthly") {
        const monthdayInput = document.getElementById("input-scheduled-monthday");
        const monthDay = Math.min(31, Math.max(1, Number(monthdayInput && monthdayInput.value) || 1));
        repeatRule = { freq: "monthly", weekdays: [], monthDay };
      } else {
        const weekdays = Array.from(
          document.querySelectorAll("#sched-weekday-pills .weekday-pill-btn.is-selected")
        ).map((btn) => Number(btn.dataset.weekday));
        if (weekdays.length === 0) {
          showToast("Please select at least one day of the week.");
          return false;
        }
        repeatRule = { freq: "weekly", weekdays, monthDay: 1 };
      }
    }

    checkAndPerformDailyReset(false);
    if (!Array.isArray(state.scheduledTasks)) state.scheduledTasks = [];

    if (editingScheduledTaskId) {
      const existing = state.scheduledTasks.find((t) => t.id === editingScheduledTaskId);
      if (existing) {
        const prevType = existing.type;
        const prevRule = existing.repeatRule ? JSON.parse(JSON.stringify(existing.repeatRule)) : null;
        existing.title = title;
        existing.type = type;
        if (type === "once") {
          existing.dueDate = dueDate;
          if (prevType !== "once") {
            existing.completedDates = {};
            existing.completedAtByDate = {};
          }
          delete existing.repeatRule;
          delete existing.ruleEffectiveFrom;
          delete existing.ruleHistory;
        } else {
          delete existing.dueDate;
          if (prevType !== "repeat") {
            existing.createdAt = existing.createdAt || todayStr;
            existing.ruleEffectiveFrom = todayStr;
            delete existing.ruleHistory;
          } else if (!isSameRepeatRule(prevRule, repeatRule)) {
            const prevStart = existing.ruleEffectiveFrom || existing.createdAt;
            if (prevStart && prevStart < todayStr && prevRule) {
              if (!Array.isArray(existing.ruleHistory)) {
                existing.ruleHistory = [];
              }
              existing.ruleHistory.push({
                from: prevStart,
                until: getAdjacentDateStr(todayStr, -1),
                rule: prevRule
              });
            }
            existing.createdAt = existing.createdAt || todayStr;
            existing.ruleEffectiveFrom = todayStr;
          } else if (!existing.createdAt) {
            existing.createdAt = todayStr;
          }
          existing.repeatRule = repeatRule;
        }
      }
      showToast(`Updated task "${title}"`);
    } else {
      const newTask = {
        id: uid("sched"),
        title,
        type,
        completedDates: {},
        createdAt: todayStr
      };
      if (type === "once") {
        newTask.dueDate = dueDate;
      } else {
        newTask.repeatRule = repeatRule;
      }
      state.scheduledTasks.push(newTask);
      trackAnalyticsEvent("todo_added", { task_type: type });
      showToast(`Added task "${title}"`);
    }

    evaluateTodayDailyStar(false);
    saveState();
    if (closeAfter) {
      closeScheduledTaskModal();
    } else if (titleInput) {
      titleInput.value = "";
      titleInput.focus();
    }
    renderScheduledTasks();
    renderDailyTasks();
    renderCalendar();
    renderDayInspector();
    renderStatsAndInsights();
    return true;
  };

  const schedAddAnotherBtn = document.getElementById("btn-sched-modal-add-another");
  if (schedAddAnotherBtn) {
    schedAddAnotherBtn.addEventListener("click", () => {
      saveScheduledTaskFromModal({ closeAfter: false });
    });
  }

  const schedForm = document.getElementById("form-modal-scheduled");
  if (schedForm) {
    schedForm.addEventListener("submit", (e) => {
      e.preventDefault();
      saveScheduledTaskFromModal({ closeAfter: true });
    });
  }

  // Add New Activity Modal Trigger
  const addActivityBtn = document.getElementById("btn-add-activity");
  if (addActivityBtn) {
    addActivityBtn.addEventListener("click", () => {
      const activeList = getActiveList();
      openInputModal({
        title: `Add to ${activeList.name}`,
        label: "Activity Name",
        placeholder: "e.g. Read 20 pages",
        maxLength: 80,
        saveLabel: "Add",
        showWeightPicker: true,
        initialWeight: 1,
        showDailyTaskToggle: true,
        initialIsDailyTask: false,
        showAddAnother: true,
        onSave: (title, _color, weight, _subtasks, isDailyTask) => {
          const currentList = getActiveList();
          const newItem = {
            id: uid("item"),
            title,
            checked: true,
            weight: normalizeWeight(weight)
          };
          currentList.items.push(newItem);
          if (isDailyTask) {
            syncActivityDailyLink(newItem, true);
            evaluateTodayDailyStar(true);
          }
          saveState();
          trackAnalyticsEvent("activity_added");
          renderAll();
          showToast(`Added "${title}"`);
        }
      });
    });
  }

  // Quick-Log Drawer Toggle in Selected Date Inspector
  const quickLogDrawer = document.getElementById("quick-log-drawer");
  const toggleQuickLogBtn = document.getElementById("btn-toggle-quick-log");
  const addScheduledForDateBtn = document.getElementById("btn-add-scheduled-for-date");
  const closeQuickLogBtn = document.getElementById("btn-close-quick-log");

  toggleQuickLogBtn.addEventListener("click", () => {
    if (selectedDateStr !== getLogicalTodayStr()) return;
    quickLogDrawer.classList.toggle("hidden");
  });

  if (addScheduledForDateBtn) {
    addScheduledForDateBtn.addEventListener("click", () => {
      openScheduledTaskModal(null, selectedDateStr);
    });
  }

  closeQuickLogBtn.addEventListener("click", () => {
    quickLogDrawer.classList.add("hidden");
  });

  // Daily Note / Highlight Form & Clear button
  const dailyNoteForm = document.getElementById("form-daily-note");
  const dailyNoteInput = document.getElementById("input-daily-note");
  const clearDailyNoteBtn = document.getElementById("btn-clear-daily-note");

  const saveDailyNoteForSelectedDate = (showNotification = true) => {
    if (!dailyNoteInput) return;
    if (!state.dailyNotesByDate || typeof state.dailyNotesByDate !== "object") {
      state.dailyNotesByDate = {};
    }
    const trimmed = dailyNoteInput.value.trim();
    const prev = state.dailyNotesByDate[selectedDateStr] || "";
    if (trimmed) {
      state.dailyNotesByDate[selectedDateStr] = trimmed;
      clearDeletedIds(`note_${selectedDateStr}`);
      saveState();
      renderCalendar();
      renderDayInspector();
      if (showNotification && trimmed !== prev) {
        showToast(`📝 Saved note for ${selectedDateStr}`);
      }
    } else if (prev) {
      delete state.dailyNotesByDate[selectedDateStr];
      recordDeletedIds(`note_${selectedDateStr}`);
      saveState();
      renderCalendar();
      renderDayInspector();
      if (showNotification) {
        showToast(`Removed note for ${selectedDateStr}`);
      }
    }
  };

  if (dailyNoteForm) {
    dailyNoteForm.addEventListener("submit", (e) => {
      e.preventDefault();
      saveDailyNoteForSelectedDate(true);
      if (dailyNoteInput) dailyNoteInput.blur();
    });
  }

  if (clearDailyNoteBtn) {
    clearDailyNoteBtn.addEventListener("click", () => {
      if (dailyNoteInput) dailyNoteInput.value = "";
      if (state.dailyNotesByDate && state.dailyNotesByDate[selectedDateStr]) {
        const noteDate = selectedDateStr;
        const prevNote = state.dailyNotesByDate[noteDate];
        delete state.dailyNotesByDate[noteDate];
        recordDeletedIds(`note_${noteDate}`);
        saveState();
        renderCalendar();
        renderDayInspector();
        showToast(`Cleared note for ${noteDate}`, {
          actionLabel: "Undo",
          onAction: () => {
            if (!state.dailyNotesByDate || typeof state.dailyNotesByDate !== "object") {
              state.dailyNotesByDate = {};
            }
            state.dailyNotesByDate[noteDate] = prevNote;
            clearDeletedIds(`note_${noteDate}`);
            saveState();
            renderCalendar();
            renderDayInspector();
          }
        });
      }
    });
  }

  // Input / Rename Pop-up Modal (Create List, Rename List, Rename Activity, Rename Daily Task)
  const listNameInput = document.getElementById("input-list-name");

  document.getElementById("btn-new-list").addEventListener("click", () => {
    const defaultColor = PALETTE[state.lists.length % PALETTE.length];
    openInputModal({
      title: "Create New List",
      label: "List Name",
      initialValue: "",
      placeholder: "e.g., 15 Min Quick Wins, Weekend Deep Dive...",
      showColorPicker: true,
      initialColor: defaultColor,
      onSave: (name, color) => {
        const newList = { id: uid("list"), name, color, items: [] };
        state.lists.push(newList);
        state.activeListId = newList.id;
        saveState();
        trackAnalyticsEvent("list_created");
        renderAll();
        showToast(`Created list "${name}"`);
      }
    });
  });

  document.getElementById("btn-modal-cancel").addEventListener("click", closeInputModal);

  const listModalEl = document.getElementById("modal-list");
  if (listModalEl) {
    listModalEl.addEventListener("click", (e) => {
      if (e.target === listModalEl) closeInputModal();
    });
  }

  const confirmModalEl = document.getElementById("modal-confirm");
  if (confirmModalEl) {
    confirmModalEl.addEventListener("click", (e) => {
      if (e.target === confirmModalEl) closeConfirmModal();
    });
  }

  // Travel Mode Toggle & End Travel Mode Modal
  const travelEndModalEl = document.getElementById("modal-travel-end");
  const travelEndMsgEl = document.getElementById("modal-travel-end-message");
  const travelEndCancelBtn = document.getElementById("btn-travel-end-cancel");
  const travelEndTodayBtn = document.getElementById("btn-travel-end-today");
  const travelEndTomorrowBtn = document.getElementById("btn-travel-end-tomorrow");
  let travelEndPreviousFocus = null;

  function openTravelEndModal() {
    if (!travelEndModalEl) return;
    travelEndPreviousFocus = document.activeElement;
    const isEndingTomorrowOnly = !state.travelMode && isTravelDate(getLogicalTodayStr());
    if (travelEndMsgEl) {
      travelEndMsgEl.textContent = isEndingTomorrowOnly
        ? "Travel Mode is already scheduled to end tomorrow (today stays protected). Would you like to end it today instead, or keep Travel Mode on?"
        : "Do you want to end Travel Mode today (so today's Gold Star counts toward your streak) or keep today protected and resume normal tracking tomorrow?";
    }
    if (travelEndTomorrowBtn) {
      travelEndTomorrowBtn.textContent = isEndingTomorrowOnly ? "Keep On" : "End Tomorrow";
    }
    travelEndModalEl.classList.remove("hidden");
    travelEndTodayBtn?.focus();
  }

  function closeTravelEndModal() {
    if (!travelEndModalEl) return;
    travelEndModalEl.classList.add("hidden");
    if (travelEndPreviousFocus && typeof travelEndPreviousFocus.focus === "function") {
      travelEndPreviousFocus.focus();
    }
    travelEndPreviousFocus = null;
  }

  function enableTravelModeToday() {
    const todayStr = getLogicalTodayStr();
    if (!state.travelDatesByDate || typeof state.travelDatesByDate !== "object") {
      state.travelDatesByDate = {};
    }
    state.travelMode = true;
    state.travelDatesByDate[todayStr] = true;
    clearDeletedIds(`travel_${todayStr}`);
    saveState();
    renderAll();
    showToast("✈️ Travel Mode enabled — your streak is paused and protected.");
  }

  const travelModeBtn = document.getElementById("btn-travel-mode");
  if (travelModeBtn) {
    travelModeBtn.addEventListener("click", () => {
      closeSettingsDropdown();
      if (isTravelActiveToday()) {
        openTravelEndModal();
      } else {
        enableTravelModeToday();
      }
    });
  }

  const travelBannerEndBtn = document.getElementById("btn-travel-banner-end");
  if (travelBannerEndBtn) {
    travelBannerEndBtn.addEventListener("click", () => {
      if (isTravelActiveToday()) {
        openTravelEndModal();
      }
    });
  }

  if (travelEndCancelBtn) {
    travelEndCancelBtn.addEventListener("click", closeTravelEndModal);
  }
  if (travelEndTodayBtn) {
    travelEndTodayBtn.addEventListener("click", () => {
      const todayStr = getLogicalTodayStr();
      state.travelMode = false;
      if (state.travelDatesByDate && state.travelDatesByDate[todayStr]) {
        delete state.travelDatesByDate[todayStr];
        recordDeletedIds(`travel_${todayStr}`);
      }
      closeTravelEndModal();
      saveState();
      renderAll();
      showToast("✈️ Travel Mode ended — today counts toward your streak!");
    });
  }
  if (travelEndTomorrowBtn) {
    travelEndTomorrowBtn.addEventListener("click", () => {
      const todayStr = getLogicalTodayStr();
      const wasEndingTomorrowOnly = !state.travelMode && isTravelDate(todayStr);
      if (!state.travelDatesByDate || typeof state.travelDatesByDate !== "object") {
        state.travelDatesByDate = {};
      }
      state.travelDatesByDate[todayStr] = true;
      clearDeletedIds(`travel_${todayStr}`);
      if (wasEndingTomorrowOnly) {
        state.travelMode = true;
        closeTravelEndModal();
        saveState();
        renderAll();
        showToast("✈️ Travel Mode kept on — your streak stays paused and protected.");
      } else {
        state.travelMode = false;
        closeTravelEndModal();
        saveState();
        renderAll();
        showToast("✈️ Travel Mode will end tomorrow — today stays protected.");
      }
    });
  }
  if (travelEndModalEl) {
    travelEndModalEl.addEventListener("click", (e) => {
      if (e.target === travelEndModalEl) closeTravelEndModal();
    });
  }

  // Global Escape key dismissal for open modals, popovers, dropdowns, and quick-log drawer
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;

    const modalOrder = [
      { id: "modal-cheer", close: () => document.getElementById("btn-cheer-dismiss")?.click() },
      { id: "modal-confirm", close: closeConfirmModal },
      { id: "modal-travel-end", close: closeTravelEndModal },
      { id: "modal-username-auth", close: () => document.getElementById("btn-username-auth-cancel")?.click() },
      { id: "modal-list", close: closeInputModal },
      { id: "modal-scheduled-task", close: closeScheduledTaskModal },
      { id: "modal-friends", close: () => document.getElementById("btn-friends-close")?.click() },
      { id: "modal-about", close: closeAboutModal },
      { id: "modal-ios-install", close: () => document.getElementById("modal-ios-install")?.classList.add("hidden") }
    ];

    for (const entry of modalOrder) {
      const el = document.getElementById(entry.id);
      if (el && !el.classList.contains("hidden")) {
        e.preventDefault();
        entry.close();
        return;
      }
    }

    if (calendarController.getOpenCalendarPopoverDate()) {
      e.preventDefault();
      closeCalendarDayPopover();
      return;
    }

    const quickLogDrawer = document.getElementById("quick-log-drawer");
    if (quickLogDrawer && !quickLogDrawer.classList.contains("hidden")) {
      e.preventDefault();
      quickLogDrawer.classList.add("hidden");
      return;
    }

    const openDropdowns = [
      { dd: "theme-dropdown", btn: "btn-theme-toggle" },
      { dd: "settings-dropdown", btn: "btn-settings-toggle" },
      { dd: "account-dropdown", btn: "btn-account-toggle" }
    ];
    for (const item of openDropdowns) {
      const dd = document.getElementById(item.dd);
      if (dd && !dd.classList.contains("hidden")) {
        e.preventDefault();
        dd.classList.add("hidden");
        const btn = document.getElementById(item.btn);
        if (btn) {
          btn.setAttribute("aria-expanded", "false");
          btn.focus();
        }
        return;
      }
    }
  });

  const modalWeightsGroup = document.getElementById("modal-list-weights");
  if (modalWeightsGroup) {
    modalWeightsGroup.addEventListener("click", (e) => {
      const btn = e.target.closest(".weight-pill-btn");
      if (!btn) return;
      setModalWeight(btn.dataset.weight);
    });
  }

  const modalSubtaskInput = document.getElementById("input-modal-subtask");
  const modalAddSubtaskBtn = document.getElementById("btn-modal-add-subtask");
  const modalSubtasksListEl = document.getElementById("modal-subtasks-list");

  if (modalAddSubtaskBtn) {
    modalAddSubtaskBtn.addEventListener("click", addPendingModalSubtask);
  }
  if (modalSubtaskInput) {
    modalSubtaskInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        addPendingModalSubtask();
      }
    });
  }
  if (modalSubtasksListEl) {
    modalSubtasksListEl.addEventListener("click", (e) => {
      const removeBtn = e.target.closest(".modal-subtask-remove");
      if (!removeBtn) return;
      const idx = Number(removeBtn.dataset.subtaskIndex);
      if (Number.isInteger(idx) && idx >= 0 && idx < pendingModalSubtasks.length) {
        pendingModalSubtasks.splice(idx, 1);
        renderModalSubtasksList();
      }
    });
  }

  const addAnotherBtn = document.getElementById("btn-modal-add-another");
  if (addAnotherBtn) {
    addAnotherBtn.addEventListener("click", () => {
      const name = listNameInput.value.trim();
      if (!name) {
        listNameInput.reportValidity();
        listNameInput.focus();
        return;
      }
      const subtasks = collectPendingModalSubtasks();
      const dailyCheckbox = document.getElementById("input-modal-daily-task");
      const isDailyTask = Boolean(dailyCheckbox && dailyCheckbox.checked);
      if (typeof pendingInputAction === "function") {
        pendingInputAction(name, selectedListModalColor, selectedModalWeight, subtasks, isDailyTask);
      }
      listNameInput.value = "";
      if (dailyCheckbox) dailyCheckbox.checked = false;
      pendingModalSubtasks = [];
      renderModalSubtasksList();
      listNameInput.focus();
    });
  }

  document.getElementById("form-modal-list").addEventListener("submit", (e) => {
    e.preventDefault();
    const name = listNameInput.value.trim();
    if (!name) {
      listNameInput.reportValidity();
      listNameInput.focus();
      return;
    }

    const subtasks = collectPendingModalSubtasks();
    const dailyCheckbox = document.getElementById("input-modal-daily-task");
    const isDailyTask = Boolean(dailyCheckbox && dailyCheckbox.checked);
    if (typeof pendingInputAction === "function") {
      pendingInputAction(name, selectedListModalColor, selectedModalWeight, subtasks, isDailyTask);
    }
    closeInputModal();
  });

  // Calendar View Switcher (Month vs Week)
  document.getElementById("btn-view-month").addEventListener("click", () => {
    state.calendarView = "month";
    const selObj = parseLocalDateStr(selectedDateStr);
    calYear = selObj.getFullYear();
    calMonth = selObj.getMonth();
    saveState(true, { uiOnly: true });
    renderCalendar();
    renderDayInspector();
  });

  document.getElementById("btn-view-week").addEventListener("click", () => {
    state.calendarView = "week";
    saveState(true, { uiOnly: true });
    renderCalendar();
    renderDayInspector();
  });

  // Calendar Navigation
  document.getElementById("btn-cal-prev").addEventListener("click", () => {
    if (state.calendarView === "week") {
      const d = parseLocalDateStr(selectedDateStr);
      d.setDate(d.getDate() - 7);
      selectedDateStr = toLocalDateStr(d);
      calYear = d.getFullYear();
      calMonth = d.getMonth();
    } else {
      calMonth--;
      if (calMonth < 0) {
        calMonth = 11;
        calYear--;
      }
    }
    renderCalendar();
    renderDayInspector();
  });

  document.getElementById("btn-cal-next").addEventListener("click", () => {
    if (state.calendarView === "week") {
      const d = parseLocalDateStr(selectedDateStr);
      d.setDate(d.getDate() + 7);
      selectedDateStr = toLocalDateStr(d);
      calYear = d.getFullYear();
      calMonth = d.getMonth();
    } else {
      calMonth++;
      if (calMonth > 11) {
        calMonth = 0;
        calYear++;
      }
    }
    renderCalendar();
    renderDayInspector();
  });

  document.getElementById("btn-cal-today").addEventListener("click", () => {
    const logicalToday = getLogicalTodayDate();
    calYear = logicalToday.getFullYear();
    calMonth = logicalToday.getMonth();
    selectedDateStr = getLogicalTodayStr();
    renderCalendar();
    renderDayInspector();
  });

  // Delete Local Data & Reset to Defaults
  const handleResetData = () => {
    openConfirmModal(
      "Delete Local Data & Reset",
      "Are you sure you want to delete all local data (custom lists, calendar history, re-rolls, and daily stars) and restore default settings?",
      () => {
        localStorage.removeItem(getStorageKeyForScope());
        state = createDefaultState();
        state.resetAt = getActiveStorageScope() === "guest" ? 0 : Date.now();
        const logicalToday = getLogicalTodayDate();
        calYear = logicalToday.getFullYear();
        calMonth = logicalToday.getMonth();
        selectedDateStr = getLogicalTodayStr();
        saveState();
        renderAll();
        showToast("Local data deleted — all settings and defaults refreshed!");
      }
    );
  };

  document.getElementById("btn-reset-data").addEventListener("click", handleResetData);

  // Delete Logged-In Account & Cloud Data
  const handleDeleteAccount = () => {
    openConfirmModal(
      "Delete Account & Cloud Data",
      "Are you sure you want to permanently delete your account, all cloud-synced data, and local data? This cannot be undone.",
      () => {
        window.DecideForMeCloud?.deleteAccount();
      }
    );
  };

  const deleteAccountBtn = document.getElementById("btn-delete-account");
  if (deleteAccountBtn) {
    deleteAccountBtn.addEventListener("click", handleDeleteAccount);
  }

  // Watch for 3:00 AM daily rollover while tab is open or refocused
  const runAutomaticDailyRollover = () => {
    const didReset = checkAndPerformDailyReset(true, { skipCloud: true });
    if (didReset && document.visibilityState === "visible") {
      window.DecideForMeCloud?.refreshFromCloud?.({ force: true });
    }
  };
  window.addEventListener("focus", runAutomaticDailyRollover);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      runAutomaticDailyRollover();
    }
  });
  setInterval(runAutomaticDailyRollover, 30000);
}

// PWA Service Worker & Install App Prompt
let deferredInstallPrompt = null;
let isCheckingForUpdates = false;
const LAST_UPDATE_CHECK_KEY = "decideForMe_lastUpdateCheck_v1";
const AUTO_UPDATE_CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000; // 6 hours
let updatePromptShown = false;

function promptAppUpdateReady() {
  if (updatePromptShown) return;
  updatePromptShown = true;
  showToast("New version available", {
    actionLabel: "Reload",
    durationMs: 12000,
    onAction: () => window.location.reload()
  });
}

function recordLastUpdateCheck() {
  try {
    localStorage.setItem(LAST_UPDATE_CHECK_KEY, String(Date.now()));
  } catch {
    // Ignore storage errors
  }
}

async function runBackgroundUpdateCheck(registration) {
  if (!registration || !navigator.onLine || isCheckingForUpdates || updatePromptShown) return;
  try {
    const lastCheck = Number(localStorage.getItem(LAST_UPDATE_CHECK_KEY)) || 0;
    if (Date.now() - lastCheck < AUTO_UPDATE_CHECK_INTERVAL_MS) return;
  } catch {
    // Proceed if localStorage is unavailable
  }

  recordLastUpdateCheck();
  if (registration.waiting) {
    promptAppUpdateReady();
    return;
  }
  try {
    await registration.update();
  } catch {
    // Silent background check; ignore transient network errors
  }
}

async function checkForAppUpdates() {
  if (isCheckingForUpdates) return;

  if (!("serviceWorker" in navigator)) {
    showToast("Updates are not supported in this browser.");
    return;
  }

  if (!navigator.onLine) {
    showToast("You're offline — connect to the internet to check for updates.");
    return;
  }

  isCheckingForUpdates = true;
  recordLastUpdateCheck();
  showToast("Checking for updates...");

  try {
    let registration = await navigator.serviceWorker.getRegistration();
    if (!registration) {
      registration = await navigator.serviceWorker.register("./sw.js", {
        updateViaCache: "none",
      });
    }

    let reloadScheduled = false;
    const triggerReload = () => {
      if (reloadScheduled) return;
      reloadScheduled = true;
      showToast("Update found! Reloading...");
      setTimeout(() => window.location.reload(), 800);
    };

    if (registration.waiting) {
      triggerReload();
      return;
    }

    let updateFound = false;
    let keepCheckingFlag = false;
    const onUpdateFound = () => {
      updateFound = true;
      keepCheckingFlag = true;
      const newWorker = registration.installing;
      if (!newWorker) {
        keepCheckingFlag = false;
        isCheckingForUpdates = false;
        return;
      }

      newWorker.addEventListener("statechange", () => {
        if (newWorker.state === "activated") {
          triggerReload();
        } else if (newWorker.state === "installed" && navigator.serviceWorker.controller) {
          triggerReload();
        } else if (newWorker.state === "redundant") {
          isCheckingForUpdates = false;
          showToast("Update check failed. Please try again.");
        }
      });
    };

    registration.addEventListener("updatefound", onUpdateFound, { once: true });
    await registration.update();

    if (!updateFound && !registration.installing && !registration.waiting) {
      registration.removeEventListener("updatefound", onUpdateFound);

      if (!("caches" in window)) {
        showToast("You're on the latest version!");
        return;
      }

      const coreAssets = [
        "./index.html",
        "./styles.css",
        "./defaults.js",
        "./logic.js",
        "./themes.js",
        "./effects.js",
        "./calendar.js",
        "./app.js",
        "./firebase-sync.js",
        "./firebase-social.js",
        "./manifest.json"
      ];

      const cacheBust = Date.now();
      const fetched = await Promise.all(
        coreAssets.map(async (url) => {
          const separator = url.includes("?") ? "&" : "?";
          const res = await fetch(`${url}${separator}_ts=${cacheBust}`, { cache: "no-store" });
          if (!res.ok) {
            throw new Error(`Failed to fetch ${url}: ${res.status}`);
          }
          const text = await res.clone().text();
          return { url, res, text };
        })
      );

      const appCacheNames = (await caches.keys()).filter((name) =>
        name.startsWith(SW_CACHE_PREFIX)
      );
      const appCaches = await Promise.all(appCacheNames.map((name) => caches.open(name)));

      let hasAssetChanges = false;
      for (const { url, text } of fetched) {
        let cached = null;
        for (const cache of appCaches) {
          cached = await cache.match(url);
          if (cached) break;
        }
        if (!cached || (await cached.text()) !== text) {
          hasAssetChanges = true;
          break;
        }
      }

      if (!hasAssetChanges) {
        showToast("You're on the latest version!");
        return;
      }

      if (appCaches.length > 0) {
        await Promise.all(
          appCaches.map(async (cache) => {
            await Promise.all(
              fetched.map(async ({ url, res }) => {
                await cache.put(url, res.clone());
                if (url === "./index.html") {
                  await cache.put("./", res.clone());
                }
              })
            );
          })
        );
      }

      triggerReload();
    }
  } catch (err) {
    console.warn("Update check failed:", err);
    showToast("Could not check for updates right now. Please try again later.");
  } finally {
    if (!keepCheckingFlag) {
      isCheckingForUpdates = false;
    }
  }
}

function initPwa() {
  if ("serviceWorker" in navigator) {
    const hadController = Boolean(navigator.serviceWorker.controller);
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (hadController && !isCheckingForUpdates) {
        promptAppUpdateReady();
      }
    });

    window.addEventListener("load", () => {
      navigator.serviceWorker
        .register("./sw.js", { updateViaCache: "none" })
        .then((registration) => {
          if (registration.waiting) {
            promptAppUpdateReady();
          }
          registration.addEventListener("updatefound", () => {
            const newWorker = registration.installing;
            if (!newWorker) return;
            newWorker.addEventListener("statechange", () => {
              if (
                newWorker.state === "installed" &&
                navigator.serviceWorker.controller &&
                !isCheckingForUpdates
              ) {
                promptAppUpdateReady();
              }
            });
          });
          document.addEventListener("visibilitychange", () => {
            if (document.visibilityState === "visible") {
              runBackgroundUpdateCheck(registration);
            }
          });
          runBackgroundUpdateCheck(registration);
        })
        .catch((err) => {
          console.warn("Service worker registration skipped or failed:", err);
        });
    });
  }

  const installBtn = document.getElementById("btn-install-pwa");
  if (!installBtn) return;

  const isIos =
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const isMobileOrTablet =
    isIos ||
    /Android|webOS|BlackBerry|IEMobile|Opera Mini|Mobile|Tablet/i.test(navigator.userAgent) ||
    (navigator.maxTouchPoints > 1 && window.matchMedia("(pointer: coarse)").matches);
  const isStandalone =
    Boolean(window.navigator.standalone) ||
    window.matchMedia("(display-mode: standalone)").matches;

  const iosInstallModal = document.getElementById("modal-ios-install");
  const iosInstallCloseBtn = document.getElementById("btn-ios-install-close");

  if (isIos && !isStandalone) {
    installBtn.classList.remove("hidden");
  }

  if (iosInstallModal && iosInstallCloseBtn) {
    iosInstallCloseBtn.addEventListener("click", () => {
      iosInstallModal.classList.add("hidden");
    });
    iosInstallModal.addEventListener("click", (e) => {
      if (e.target === iosInstallModal) {
        iosInstallModal.classList.add("hidden");
      }
    });
  }

  window.addEventListener("beforeinstallprompt", (e) => {
    if (!isMobileOrTablet) return;
    e.preventDefault();
    deferredInstallPrompt = e;
    installBtn.classList.remove("hidden");
  });

  installBtn.addEventListener("click", async () => {
    if (deferredInstallPrompt) {
      deferredInstallPrompt.prompt();
      const { outcome } = await deferredInstallPrompt.userChoice;
      if (outcome === "accepted") {
        installBtn.classList.add("hidden");
        showToast("Installing DecideForMe...");
      }
      deferredInstallPrompt = null;
      return;
    }

    if (isIos && !isStandalone && iosInstallModal) {
      iosInstallModal.classList.remove("hidden");
    }
  });

  window.addEventListener("appinstalled", () => {
    deferredInstallPrompt = null;
    installBtn.classList.add("hidden");
    trackAnalyticsEvent("pwa_installed");
    showToast("DecideForMe installed! You can now launch it offline anytime.");
  });
}

let openUsernameAuthModalHandler = null;

function resetTransientUiState() {
  cancelActiveRoll();
  clearCompletingDecisionHold();
  closeCalendarDayPopover();
  inlineSubtaskTaskId = null;
  isEditingActivities = false;
  isEditingDailyTasks = false;
  isEditingScheduledTasks = false;
  isEditingProcrastination = false;
}

// Expose state hooks for Firebase cloud sync
window.DecideForMeApp = {
  openUsernameAuthModal: () => openUsernameAuthModalHandler?.(),
  getState: () => state,
  getSocialStarSummary,
  applyCloudState: (nextState) => {
    resetTransientUiState();
    lastSyncedSocialSummaryJson = "";
    const prevLocal = state;
    const mergedNext = {
      ...JSON.parse(JSON.stringify(nextState)),
      collapsedCards: prevLocal?.collapsedCards,
      activeDecision: prevLocal?.activeDecision,
      activeListId: prevLocal?.activeListId,
      calendarView: prevLocal?.calendarView
    };
    state = normalizeLoadedState(mergedNext);
    state.lists.forEach(syncListColorReferences);
    checkAndPerformDailyReset(false, { skipCloud: true });
    saveState(true);
    renderAll();
  },
  switchStorageScope: (nextScope, { resetIfMissing = true } = {}) => {
    const targetScope = normalizeStorageScope(nextScope);
    const currentScope = getActiveStorageScope();
    if (targetScope === currentScope && !resetIfMissing) {
      return;
    }
    resetTransientUiState();
    lastSyncedSocialSummaryJson = "";
    localStorage.setItem(ACTIVE_SCOPE_KEY, targetScope);
    const raw = localStorage.getItem(getStorageKeyForScope(targetScope));
    if (raw) {
      try {
        state = normalizeLoadedState(JSON.parse(raw));
      } catch {
        state = createDefaultState();
      }
    } else if (resetIfMissing || targetScope !== currentScope) {
      state = createDefaultState();
    }
    state.lists.forEach(syncListColorReferences);
    checkAndPerformDailyReset(false, { skipCloud: true });
    saveState(true);
    const logicalToday = getLogicalTodayDate();
    calYear = logicalToday.getFullYear();
    calMonth = logicalToday.getMonth();
    selectedDateStr = getLogicalTodayStr();
    renderAll();
  },
  resetToDefaultState: ({ uid = null, clearGuest = false } = {}) => {
    resetTransientUiState();
    lastSyncedSocialSummaryJson = "";
    const scopeToRemove = uid ? normalizeStorageScope(`uid_${uid}`) : getActiveStorageScope();
    if (scopeToRemove !== "guest" || clearGuest) {
      localStorage.removeItem(getStorageKeyForScope(scopeToRemove));
    }
    localStorage.setItem(ACTIVE_SCOPE_KEY, "guest");
    if (clearGuest) {
      localStorage.removeItem(getStorageKeyForScope("guest"));
      state = createDefaultState();
    } else {
      const guestRaw = localStorage.getItem(getStorageKeyForScope("guest"));
      if (guestRaw) {
        try {
          state = normalizeLoadedState(JSON.parse(guestRaw));
        } catch {
          state = createDefaultState();
        }
      } else {
        state = createDefaultState();
      }
    }
    state.lists.forEach(syncListColorReferences);
    checkAndPerformDailyReset(false, { skipCloud: true });
    const logicalToday = getLogicalTodayDate();
    calYear = logicalToday.getFullYear();
    calMonth = logicalToday.getMonth();
    selectedDateStr = getLogicalTodayStr();
    saveState(true);
    renderAll();
  },
  showToast,
  getLogicalTodayStr
};

// Initialize App
function bootApp() {
  checkAndPerformDailyReset(false, { skipCloud: true });
  initEvents();
  initPwa();
  renderAll();
  syncSocialStarSummaryIfChanged();

  // Fallback binding for Friends modal so guest prompt always opens even if Firebase module is still loading or cached
  document.getElementById("btn-friends")?.addEventListener("click", () => {
    if (typeof window.DecideForMeSocial?.openFriendsModal === "function") {
      window.DecideForMeSocial.openFriendsModal();
      return;
    }
    const modal = document.getElementById("modal-friends");
    if (!modal) return;
    document.getElementById("friends-guest-view")?.classList.remove("hidden");
    document.getElementById("friends-setup-view")?.classList.add("hidden");
    document.getElementById("friends-main-view")?.classList.add("hidden");
    document.getElementById("friends-error")?.classList.add("hidden");
    modal.classList.remove("hidden");
  });
  document.getElementById("btn-friends-close")?.addEventListener("click", () => {
    document.getElementById("modal-friends")?.classList.add("hidden");
  });
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", bootApp);
} else {
  bootApp();
}
