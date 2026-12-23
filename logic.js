/**
 * DecideForMe — Pure Domain Logic (Dates, Normalization, Scheduled Rules, Stars, Streaks & Picker)
 */

import {
  DAILY_RESET_HOUR,
  ROLL_DURATION_MS,
  STREAK_FREEZE_INTERVAL,
  MAX_STREAK_FREEZES,
  PROCRASTINATION_LIST_ID,
  PALETTE,
  SHORT_MONTH_NAMES,
  TEMPLATE_VERSION,
  TOMBSTONE_TTL_MS,
  normalizeWeight,
  normalizeTheme,
  sanitizeHexColor,
  createDefaultDailyTasks,
  createDefaultLists,
  pruneDeletedIds,
  isUntouchedDefaultState
} from "./defaults.js";

// Format exact Date object as YYYY-MM-DD
export function toLocalDateStr(dateObj = new Date()) {
  const year = dateObj.getFullYear();
  const month = String(dateObj.getMonth() + 1).padStart(2, "0");
  const day = String(dateObj.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function parseUtcDateMs(dateStr) {
  const [y, m, d] = dateStr.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}

function formatUtcDateStr(utcDateObj) {
  const year = utcDateObj.getUTCFullYear();
  const month = String(utcDateObj.getUTCMonth() + 1).padStart(2, "0");
  const day = String(utcDateObj.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/**
 * Logical "Today" Date using a 3:00 AM daily rollover boundary.
 * E.g. at 1:30 AM on Nov 18, logical today is still Nov 17 until 3:00 AM.
 * Uses local wall-clock hour directly so DST spring-forward/fall-back mornings
 * still roll over cleanly at 3:00 AM local time.
 */
export function getLogicalTodayDate(nowObj = new Date()) {
  const d = new Date(nowObj.getFullYear(), nowObj.getMonth(), nowObj.getDate());
  if (nowObj.getHours() < DAILY_RESET_HOUR) {
    d.setDate(d.getDate() - 1);
  }
  return d;
}

export function getLogicalTodayStr(nowObj = new Date()) {
  return toLocalDateStr(getLogicalTodayDate(nowObj));
}

export function parseLocalDateStr(dateStr, nowObj = new Date()) {
  if (typeof dateStr !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    return getLogicalTodayDate(nowObj);
  }
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(y, m - 1, d);
}

// Get Monday of the week containing dateObj
export function getMondayOfWeek(dateObj) {
  const d = new Date(dateObj.getFullYear(), dateObj.getMonth(), dateObj.getDate());
  const dayOffset = (d.getDay() + 6) % 7; // Monday = 0 .. Sunday = 6
  d.setDate(d.getDate() - dayOffset);
  return d;
}

// Get adjacent YYYY-MM-DD date string (-1 for yesterday, +1 for tomorrow) using DST-free UTC math
export function getAdjacentDateStr(dateStr, offsetDays) {
  const baseStr =
    typeof dateStr === "string" && /^\d{4}-\d{2}-\d{2}$/.test(dateStr)
      ? dateStr
      : getLogicalTodayStr();
  const d = new Date(parseUtcDateMs(baseStr));
  d.setUTCDate(d.getUTCDate() + offsetDays);
  return formatUtcDateStr(d);
}

// Enumerate inclusive YYYY-MM-DD dates using DST-free UTC day stepping
export function enumerateDateRange(startDateStr, endDateStr, maxDays = 366) {
  if (
    typeof startDateStr !== "string" ||
    typeof endDateStr !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(startDateStr) ||
    !/^\d{4}-\d{2}-\d{2}$/.test(endDateStr) ||
    startDateStr > endDateStr
  ) {
    return [];
  }
  const dates = [];
  const cursor = new Date(parseUtcDateMs(startDateStr));
  const endMs = parseUtcDateMs(endDateStr);
  while (cursor.getTime() <= endMs && dates.length < maxDays) {
    dates.push(formatUtcDateStr(cursor));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return dates;
}

// Default starter state
export function createDefaultState(nowObj = new Date()) {
  return {
    templateVersion: TEMPLATE_VERSION,
    theme: "dark",
    calendarView: "month", // "month" | "week"
    activeListId: "list_30m",
    heroListIds: ["list_30m"],
    activeDecision: null,
    lastDailyResetDate: getLogicalTodayStr(nowObj),
    rerollsByDate: {}, // { "YYYY-MM-DD": number }
    dailyTasks: createDefaultDailyTasks(),
    scheduledTasks: [], // One-time & repeating To-Do / Schedule tasks
    procrastinationTasks: [], // One-time procrastination tasks (vanish next day after completion)
    dailyStarsByDate: {}, // { "YYYY-MM-DD": true }
    dailyCatchUpDatesByDate: {}, // { "YYYY-MM-DD": true }
    yesterdayDailyCatchUp: null, // { date: "YYYY-MM-DD", doneCount: number, totalCount: number, dismissed?: boolean }
    dailyNotesByDate: {}, // { "YYYY-MM-DD": string }
    travelMode: false, // Ongoing Travel Mode toggle (extends to each new day at 3:00 AM)
    travelDatesByDate: {}, // { "YYYY-MM-DD": true }
    collapsedCards: {
      activityLists: false,
      dailyTasks: false,
      scheduledTasks: false,
      procrastination: false,
      insights: true
    },
    lists: createDefaultLists(),
    logs: [],
    deletedIds: {},
    resetAt: 0
  };
}

export function normalizeLists(lists) {
  lists.forEach((list, idx) => {
    list.color = sanitizeHexColor(list.color, PALETTE[idx % PALETTE.length]);
    if (Array.isArray(list.items)) {
      list.items.forEach((item) => {
        item.weight = normalizeWeight(item.weight);
        delete item.color;
      });
    } else {
      list.items = [];
    }
  });
}

export function findDailyTaskForActivity(item, targetState) {
  if (!item || !targetState || !Array.isArray(targetState.dailyTasks)) return null;
  if (item.dailyTaskId) {
    const byId = targetState.dailyTasks.find((t) => t.id === item.dailyTaskId);
    if (byId) return byId;
  }
  return targetState.dailyTasks.find((t) => t.linkedActivityId === item.id) || null;
}

export function findActivityForDailyTask(task, targetState) {
  if (!task || !targetState || !Array.isArray(targetState.lists)) return null;
  for (const list of targetState.lists) {
    if (!Array.isArray(list.items)) continue;
    const match = list.items.find(
      (i) => (task.linkedActivityId && i.id === task.linkedActivityId) || i.dailyTaskId === task.id
    );
    if (match) return match;
  }
  return null;
}

export function reconcileActivityDailyLinks(targetState) {
  if (!targetState || !Array.isArray(targetState.lists) || !Array.isArray(targetState.dailyTasks)) return;
  const dailyIds = new Set(targetState.dailyTasks.map((t) => t.id));
  const activityIds = new Set();
  targetState.lists.forEach((list) => {
    if (!Array.isArray(list.items)) return;
    list.items.forEach((item) => {
      if (item && item.id) activityIds.add(item.id);
      if (item && item.dailyTaskId && !dailyIds.has(item.dailyTaskId)) {
        delete item.dailyTaskId;
      }
    });
  });
  targetState.dailyTasks.forEach((task) => {
    if (task && task.linkedActivityId && !activityIds.has(task.linkedActivityId)) {
      delete task.linkedActivityId;
    }
  });
}

export function normalizeLoadedState(parsed, nowObj = new Date()) {
  if (!parsed || !Array.isArray(parsed.lists) || parsed.lists.length === 0) {
    return createDefaultState(nowObj);
  }
  parsed.logs = Array.isArray(parsed.logs)
    ? parsed.logs
        .map((log) => (log && typeof log === "object" ? { ...log, color: sanitizeHexColor(log.color) } : log))
        .filter(Boolean)
    : [];
  parsed.theme = normalizeTheme(parsed.theme);
  parsed.calendarView = parsed.calendarView === "week" ? "week" : "month";
  parsed.rerollsByDate =
    parsed.rerollsByDate && typeof parsed.rerollsByDate === "object"
      ? parsed.rerollsByDate
      : {};
  parsed.dailyTasks = Array.isArray(parsed.dailyTasks)
    ? parsed.dailyTasks
    : createDefaultDailyTasks();
  parsed.scheduledTasks = Array.isArray(parsed.scheduledTasks)
    ? parsed.scheduledTasks
    : [];
  parsed.procrastinationTasks = Array.isArray(parsed.procrastinationTasks)
    ? parsed.procrastinationTasks
    : [];
  parsed.dailyStarsByDate =
    parsed.dailyStarsByDate && typeof parsed.dailyStarsByDate === "object"
      ? parsed.dailyStarsByDate
      : {};
  parsed.dailyCatchUpDatesByDate =
    parsed.dailyCatchUpDatesByDate && typeof parsed.dailyCatchUpDatesByDate === "object"
      ? parsed.dailyCatchUpDatesByDate
      : {};
  parsed.dailyNotesByDate =
    parsed.dailyNotesByDate && typeof parsed.dailyNotesByDate === "object"
      ? parsed.dailyNotesByDate
      : {};
  parsed.travelMode = Boolean(parsed.travelMode);
  parsed.travelDatesByDate =
    parsed.travelDatesByDate && typeof parsed.travelDatesByDate === "object"
      ? parsed.travelDatesByDate
      : {};
  parsed.collapsedCards = {
    activityLists: Boolean(parsed.collapsedCards && parsed.collapsedCards.activityLists),
    dailyTasks: Boolean(parsed.collapsedCards && parsed.collapsedCards.dailyTasks),
    scheduledTasks: Boolean(parsed.collapsedCards && parsed.collapsedCards.scheduledTasks),
    procrastination: Boolean(parsed.collapsedCards && parsed.collapsedCards.procrastination),
    insights:
      parsed.collapsedCards && "insights" in parsed.collapsedCards
        ? Boolean(parsed.collapsedCards.insights)
        : true
  };

  if (parsed.templateVersion !== TEMPLATE_VERSION) {
    if (!Array.isArray(parsed.lists) || parsed.lists.length === 0) {
      parsed.lists = createDefaultLists();
    }
    parsed.templateVersion = TEMPLATE_VERSION;
  }

  parsed.deletedIds = pruneDeletedIds(parsed.deletedIds, nowObj.getTime());
  parsed.resetAt = typeof parsed.resetAt === "number" ? parsed.resetAt : 0;

  if (Object.keys(parsed.deletedIds).length > 0) {
    const isDeleted = (id) => Boolean(id && parsed.deletedIds[id]);
    parsed.lists = parsed.lists.filter((l) => !isDeleted(l.id));
    parsed.lists.forEach((l) => {
      if (Array.isArray(l.items)) {
        l.items = l.items.filter((i) => !isDeleted(i.id));
      }
    });
    parsed.dailyTasks = parsed.dailyTasks.filter((t) => !isDeleted(t.id));
    parsed.scheduledTasks = parsed.scheduledTasks
      .filter((t) => !isDeleted(t.id))
      .map((t) => {
        if (!t || !t.completedDates || typeof t.completedDates !== "object") return t;
        const nextDates = {};
        const nextAt = t.completedAtByDate && typeof t.completedAtByDate === "object" ? {} : null;
        Object.entries(t.completedDates).forEach(([dStr, done]) => {
          if (done && !isDeleted(`sched_done_${t.id}_${dStr}`)) {
            nextDates[dStr] = true;
            if (nextAt && t.completedAtByDate[dStr]) {
              nextAt[dStr] = t.completedAtByDate[dStr];
            }
          }
        });
        const updated = { ...t, completedDates: nextDates };
        if (nextAt) updated.completedAtByDate = nextAt;
        return updated;
      });
    parsed.procrastinationTasks = parsed.procrastinationTasks
      .filter((t) => !isDeleted(t.id))
      .map((t) => {
        if (!t || !Array.isArray(t.subtasks)) return t;
        return {
          ...t,
          subtasks: t.subtasks.filter((s) => s && !isDeleted(s.id))
        };
      });
    parsed.logs = parsed.logs.filter((l) => !isDeleted(l.id));
    Object.keys(parsed.travelDatesByDate).forEach((dStr) => {
      if (isDeleted(`travel_${dStr}`)) {
        delete parsed.travelDatesByDate[dStr];
      }
    });
    Object.keys(parsed.dailyCatchUpDatesByDate).forEach((dStr) => {
      if (isDeleted(`catchup_${dStr}`) || isDeleted(`star_${dStr}`) || !parsed.dailyStarsByDate[dStr]) {
        delete parsed.dailyCatchUpDatesByDate[dStr];
      }
    });
    if (parsed.lists.length === 0) {
      parsed.lists = createDefaultLists();
    }
  }

  if (parsed.travelMode) {
    const todayStr = getLogicalTodayStr(nowObj);
    parsed.travelDatesByDate[todayStr] = true;
  }

  const logicalYesterdayStr = getAdjacentDateStr(getLogicalTodayStr(nowObj), -1);
  const normalizedCatchUp = normalizeYesterdayDailyCatchUp(
    parsed.yesterdayDailyCatchUp,
    logicalYesterdayStr
  );
  parsed.yesterdayDailyCatchUp =
    normalizedCatchUp &&
    !parsed.dailyStarsByDate[logicalYesterdayStr] &&
    !parsed.travelDatesByDate[logicalYesterdayStr]
      ? normalizedCatchUp
      : null;

  normalizeLists(parsed.lists);
  reconcileActivityDailyLinks(parsed);
  if (!parsed.lists.some((l) => l.id === parsed.activeListId)) {
    parsed.activeListId = parsed.lists[0].id;
  }
  if (!Array.isArray(parsed.heroListIds) || parsed.heroListIds.length === 0) {
    if (parsed.heroListId === PROCRASTINATION_LIST_ID) {
      parsed.heroListIds = [PROCRASTINATION_LIST_ID];
    } else if (parsed.lists.some((l) => l.id === parsed.heroListId)) {
      parsed.heroListIds = [parsed.heroListId];
    } else {
      parsed.heroListIds = [parsed.activeListId];
    }
  } else if (parsed.heroListIds.includes(PROCRASTINATION_LIST_ID)) {
    parsed.heroListIds = [PROCRASTINATION_LIST_ID];
  } else {
    parsed.heroListIds = parsed.heroListIds.filter((id) =>
      parsed.lists.some((l) => l.id === id)
    );
    if (parsed.heroListIds.length === 0) {
      parsed.heroListIds = [parsed.activeListId];
    }
  }
  return parsed;
}

// Scheduled Task & Repeat-Rule Engine
export function matchesRepeatRule(rule, dateObj) {
  const r = rule || {};
  if (r.freq === "monthly") {
    const daysInMonth = new Date(dateObj.getFullYear(), dateObj.getMonth() + 1, 0).getDate();
    const targetDay = Math.min(Math.max(1, Number(r.monthDay) || 1), daysInMonth);
    return dateObj.getDate() === targetDay;
  }
  const weekday = (dateObj.getDay() + 6) % 7; // 0=Mon .. 6=Sun
  const weekdays = Array.isArray(r.weekdays) ? r.weekdays : [];
  return weekdays.includes(weekday);
}

export function isSameRepeatRule(ruleA, ruleB) {
  const a = ruleA || {};
  const b = ruleB || {};
  const freqA = a.freq === "monthly" ? "monthly" : "weekly";
  const freqB = b.freq === "monthly" ? "monthly" : "weekly";
  if (freqA !== freqB) return false;
  if (freqA === "monthly") {
    return (Number(a.monthDay) || 1) === (Number(b.monthDay) || 1);
  }
  const daysA = Array.isArray(a.weekdays) ? [...new Set(a.weekdays.map(Number))].sort((x, y) => x - y) : [];
  const daysB = Array.isArray(b.weekdays) ? [...new Set(b.weekdays.map(Number))].sort((x, y) => x - y) : [];
  if (daysA.length !== daysB.length) return false;
  return daysA.every((day, idx) => day === daysB[idx]);
}

export function isTaskDueOnDate(task, dateStr) {
  if (!task) return false;
  if (task.type === "once") {
    return task.dueDate === dateStr;
  }
  if (task.type === "repeat") {
    const effectiveStart = task.ruleEffectiveFrom || task.createdAt;
    const d = parseLocalDateStr(dateStr);
    if (effectiveStart && dateStr < effectiveStart) {
      if (Array.isArray(task.ruleHistory) && task.ruleHistory.length > 0) {
        const entry = task.ruleHistory.find(
          (h) => h && h.from && h.until && dateStr >= h.from && dateStr <= h.until
        );
        if (entry) {
          return matchesRepeatRule(entry.rule, d);
        }
      }
      return false;
    }
    return matchesRepeatRule(task.repeatRule, d);
  }
  return false;
}

export function isScheduledTaskDoneOnDate(task, dateStr) {
  return Boolean(task && task.completedDates && task.completedDates[dateStr]);
}

export function shouldShowTaskOnCalendar(task, dateStr) {
  if (!isTaskDueOnDate(task, dateStr)) return false;
  if (task.type === "once" && task.createdAt && task.dueDate === task.createdAt) {
    return false;
  }
  return true;
}

export function isScheduledTaskDoneOnCalendarDate(task, dateStr) {
  if (isScheduledTaskDoneOnDate(task, dateStr)) return true;
  if (task && task.type === "once" && task.completedDates) {
    return Object.values(task.completedDates).some(Boolean);
  }
  return false;
}

export function getScheduledTaskTargetDate(task, todayStr) {
  if (!task) return todayStr;
  if (task.type === "once") {
    return task.dueDate && task.dueDate > todayStr ? task.dueDate : todayStr;
  }
  if (isTaskDueOnDate(task, todayStr)) {
    return todayStr;
  }
  const cursor = parseLocalDateStr(todayStr);
  for (let i = 1; i <= 35; i++) {
    cursor.setDate(cursor.getDate() + 1);
    const dStr = toLocalDateStr(cursor);
    if (isTaskDueOnDate(task, dStr)) return dStr;
  }
  return todayStr;
}

export function isOneTimeTaskCompleted(task) {
  return Boolean(
    task &&
      task.type === "once" &&
      task.completedDates &&
      Object.values(task.completedDates).some(Boolean)
  );
}

export function isScheduledTaskOverdue(task, todayStr) {
  return (
    task &&
    task.type === "once" &&
    Boolean(task.dueDate) &&
    task.dueDate < todayStr &&
    !isOneTimeTaskCompleted(task)
  );
}

export function areAllScheduledTasksDoneForDate(state, dateStr) {
  const tasks = Array.isArray(state?.scheduledTasks) ? state.scheduledTasks : [];
  const dueTasks = tasks.filter((t) => isTaskDueOnDate(t, dateStr));
  return dueTasks.length === 0 || dueTasks.every((t) => isScheduledTaskDoneOnDate(t, dateStr));
}

export function formatScheduledTaskMeta(task, todayStr) {
  if (task.type === "repeat") {
    const rule = task.repeatRule || {};
    if (rule.freq === "monthly") {
      const dayNum = Math.min(Math.max(1, Number(rule.monthDay) || 1), 31);
      const suffix =
        dayNum % 10 === 1 && dayNum !== 11
          ? "st"
          : dayNum % 10 === 2 && dayNum !== 12
            ? "nd"
            : dayNum % 10 === 3 && dayNum !== 13
              ? "rd"
              : "th";
      return { label: `Monthly · ${dayNum}${suffix}`, isRepeat: true, isOverdue: false };
    }
    const shortDays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
    const days = Array.isArray(rule.weekdays) ? [...rule.weekdays].sort((a, b) => a - b) : [];
    const label =
      days.length === 7
        ? "Every day"
        : days.length > 0
          ? days.map((d) => shortDays[d]).filter(Boolean).join(", ")
          : "Weekly";
    return { label, isRepeat: true, isOverdue: false };
  }

  if (!task.dueDate || task.dueDate === todayStr) {
    return { label: "Today", isRepeat: false, isOverdue: false };
  }

  const overdue = isScheduledTaskOverdue(task, todayStr);
  const d = parseLocalDateStr(task.dueDate);
  const dateLabel = `${SHORT_MONTH_NAMES[d.getMonth()]} ${d.getDate()}`;
  if (overdue) {
    return { label: `Overdue · ${dateLabel}`, isRepeat: false, isOverdue: true };
  }
  return { label: dateLabel, isRepeat: false, isOverdue: false };
}

// Travel Mode, Stars & Streaks Engine
export function isTravelDate(state, dateStr) {
  return Boolean(state?.travelDatesByDate && state.travelDatesByDate[dateStr]);
}

export function isTravelActiveToday(state, nowObj = new Date()) {
  return Boolean(state?.travelMode || isTravelDate(state, getLogicalTodayStr(nowObj)));
}

export function isCatchUpDate(state, dateStr) {
  return Boolean(
    state?.dailyCatchUpDatesByDate &&
      state.dailyCatchUpDatesByDate[dateStr] &&
      state?.dailyStarsByDate &&
      state.dailyStarsByDate[dateStr]
  );
}

export function normalizeYesterdayDailyCatchUp(raw, expectedDateStr = null) {
  if (!raw || typeof raw !== "object") return null;
  if (typeof raw.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(raw.date)) return null;
  if (expectedDateStr && raw.date !== expectedDateStr) return null;
  const doneCount = Number(raw.doneCount);
  const totalCount = Number(raw.totalCount);
  if (!Number.isInteger(doneCount) || !Number.isInteger(totalCount) || totalCount <= 0) {
    return null;
  }
  if (doneCount < 0 || doneCount >= totalCount || doneCount * 2 < totalCount) {
    return null;
  }
  return {
    date: raw.date,
    doneCount,
    totalCount,
    dismissed: Boolean(raw.dismissed)
  };
}

export function buildYesterdayDailyCatchUp(prevState, newLogicalTodayStr) {
  if (!prevState || typeof prevState !== "object") return null;
  if (typeof newLogicalTodayStr !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(newLogicalTodayStr)) {
    return null;
  }
  const yesterdayStr = getAdjacentDateStr(newLogicalTodayStr, -1);
  if (prevState.lastDailyResetDate !== yesterdayStr) return null;
  if (prevState.dailyStarsByDate && prevState.dailyStarsByDate[yesterdayStr]) return null;
  if (prevState.travelMode || isTravelDate(prevState, yesterdayStr)) return null;
  const dailyTasks = Array.isArray(prevState.dailyTasks) ? prevState.dailyTasks : [];
  const totalCount = dailyTasks.length;
  if (totalCount === 0) return null;
  const doneCount = dailyTasks.filter((t) => Boolean(t && t.doneToday)).length;
  if (doneCount >= totalCount || doneCount * 2 < totalCount) return null;
  return {
    date: yesterdayStr,
    doneCount,
    totalCount,
    dismissed: false
  };
}

export function getActiveYesterdayDailyCatchUp(state, nowObj = new Date()) {
  if (!state || typeof state !== "object") return null;
  const todayStr = getLogicalTodayStr(nowObj);
  const yesterdayStr = getAdjacentDateStr(todayStr, -1);
  const normalized = normalizeYesterdayDailyCatchUp(state.yesterdayDailyCatchUp, yesterdayStr);
  if (!normalized || normalized.dismissed) return null;
  if (state.dailyStarsByDate && state.dailyStarsByDate[yesterdayStr]) return null;
  if (isTravelDate(state, yesterdayStr)) return null;
  return {
    date: normalized.date,
    doneCount: normalized.doneCount,
    totalCount: normalized.totalCount
  };
}

export function getStarStatusForDate(state, dateStr, hasActivity) {
  const hasDailyTasksDone = Boolean(state?.dailyStarsByDate?.[dateStr]);
  const scheduledDone = areAllScheduledTasksDoneForDate(state, dateStr);
  const hasGoldStar = hasDailyTasksDone && scheduledDone && hasActivity;
  const hasSilverStar = hasDailyTasksDone && scheduledDone && !hasActivity;
  const hasBronzeStar = hasDailyTasksDone && !scheduledDone;
  return { hasDailyTasksDone, scheduledDone, hasGoldStar, hasSilverStar, hasBronzeStar };
}

/**
 * Computes current streak, best streak, available Streak Freezes (0..3),
 * consecutive active days toward the next freeze (0..2), and the set of dates
 * where a Streak Freeze or Travel Mode bridged/protected the streak.
 */
export function computeStreakAndFreezes(state, nowObj = new Date()) {
  const dailyTasks = Array.isArray(state?.dailyTasks) ? state.dailyTasks : [];
  const logs = Array.isArray(state?.logs) ? state.logs : [];
  const dailyStarsByDate = state?.dailyStarsByDate || {};
  const requireDailyStar = dailyTasks.length > 0;
  const travelDates = new Set(
    Object.keys(state?.travelDatesByDate || {}).filter(
      (dStr) => Boolean(state.travelDatesByDate[dStr]) && /^\d{4}-\d{2}-\d{2}$/.test(dStr)
    )
  );
  const travelBridgeDates = new Set();
  const qualifyingDates = Array.from(
    new Set(
      logs
        .map((l) => l.date)
        .filter((dStr) => {
          if (travelDates.has(dStr)) return false;
          const dailyOk = !requireDailyStar || Boolean(dailyStarsByDate[dStr]);
          return dailyOk && areAllScheduledTasksDoneForDate(state, dStr);
        })
    )
  ).sort();
  const qualifyingSet = new Set(qualifyingDates);
  const frozenDates = new Set();
  const streakDayNumByDate = new Map();

  if (qualifyingDates.length === 0) {
    return {
      currentStreak: 0,
      bestStreak: 0,
      availableFreezes: 0,
      consecutiveActive: 0,
      frozenDates,
      travelDates,
      travelBridgeDates,
      qualifyingSet,
      streakChainSet: new Set(),
      streakDayNumByDate
    };
  }

  const todayObj = getLogicalTodayDate(nowObj);
  const todayStr = toLocalDateStr(todayObj);
  const minAllowedStr = toLocalDateStr(
    new Date(todayObj.getFullYear() - 10, todayObj.getMonth(), todayObj.getDate())
  );
  const maxAllowedStr = toLocalDateStr(
    new Date(todayObj.getFullYear() + 1, todayObj.getMonth(), todayObj.getDate())
  );
  const validQualifyingDates = qualifyingDates.filter((dStr) => {
    if (typeof dStr !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(dStr)) return false;
    return dStr >= minAllowedStr && dStr <= maxAllowedStr;
  });
  if (validQualifyingDates.length === 0) {
    return {
      currentStreak: 0,
      bestStreak: 0,
      availableFreezes: 0,
      consecutiveActive: 0,
      frozenDates,
      travelDates,
      travelBridgeDates,
      qualifyingSet,
      streakChainSet: new Set(),
      streakDayNumByDate
    };
  }

  const firstDateStr = validQualifyingDates[0];
  const lastQualifyingStr = validQualifyingDates[validQualifyingDates.length - 1];
  const endDateStr = lastQualifyingStr > todayStr ? lastQualifyingStr : todayStr;

  let currentStreak = 0;
  let bestStreak = 0;
  let availableFreezes = 0;
  let consecutiveActive = 0;

  const cursorUtc = new Date(parseUtcDateMs(firstDateStr));
  const endUtcMs = parseUtcDateMs(endDateStr);

  while (cursorUtc.getTime() <= endUtcMs) {
    const dStr = formatUtcDateStr(cursorUtc);

    if (travelDates.has(dStr)) {
      // Travel Mode day: streak paused, no freeze consumed, freeze progress reset to 0/3d
      consecutiveActive = 0;
      if (currentStreak > 0) {
        travelBridgeDates.add(dStr);
        streakDayNumByDate.set(dStr, currentStreak);
      }
    } else if (qualifyingSet.has(dStr)) {
      currentStreak++;
      consecutiveActive++;
      streakDayNumByDate.set(dStr, currentStreak);
      if (currentStreak > bestStreak) {
        bestStreak = currentStreak;
      }
      if (consecutiveActive >= STREAK_FREEZE_INTERVAL) {
        if (availableFreezes < MAX_STREAK_FREEZES) {
          availableFreezes++;
        }
        consecutiveActive = 0;
      }
    } else if (dStr < todayStr) {
      // Missed past day
      consecutiveActive = 0;
      if (currentStreak > 0) {
        if (availableFreezes > 0) {
          availableFreezes--;
          frozenDates.add(dStr);
          streakDayNumByDate.set(dStr, currentStreak);
        } else {
          currentStreak = 0;
        }
      }
    }

    cursorUtc.setUTCDate(cursorUtc.getUTCDate() + 1);
  }

  const streakChainSet = new Set([...qualifyingSet, ...frozenDates, ...travelBridgeDates]);

  return {
    currentStreak,
    bestStreak,
    availableFreezes,
    consecutiveActive,
    frozenDates,
    travelDates,
    travelBridgeDates,
    qualifyingSet,
    streakChainSet,
    streakDayNumByDate
  };
}

/**
 * Computes all completed Perfect Weeks (Monday–Sunday where all 7 days earned
 * a clean Gold Star with zero Streak Freezes, zero Travel Mode days, and zero
 * Yesterday Catch-Up days).
 */
export function computePerfectWeeks(state) {
  const logs = Array.isArray(state?.logs) ? state.logs : [];
  const dailyStarsByDate = state?.dailyStarsByDate || {};
  const activityDates = new Set(
    logs
      .map((l) => l?.date)
      .filter((dStr) => typeof dStr === "string" && /^\d{4}-\d{2}-\d{2}$/.test(dStr))
  );

  const cleanGoldDates = new Set();
  const candidateMondays = new Set();

  Object.keys(dailyStarsByDate).forEach((dStr) => {
    if (!dailyStarsByDate[dStr]) return;
    if (typeof dStr !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(dStr)) return;
    if (!activityDates.has(dStr)) return;
    if (isTravelDate(state, dStr)) return;
    if (isCatchUpDate(state, dStr)) return;
    if (!areAllScheduledTasksDoneForDate(state, dStr)) return;

    cleanGoldDates.add(dStr);
    const utcDay = new Date(parseUtcDateMs(dStr)).getUTCDay();
    const mondayOffset = -((utcDay + 6) % 7);
    candidateMondays.add(getAdjacentDateStr(dStr, mondayOffset));
  });

  const sortedMondays = Array.from(candidateMondays).sort();
  const perfectWeeks = [];
  const perfectWeekMondays = new Set();
  const perfectWeekSundays = new Set();
  const perfectWeekDates = new Set();

  sortedMondays.forEach((mondayStr) => {
    const weekDates = [];
    for (let offset = 0; offset < 7; offset++) {
      const dStr = getAdjacentDateStr(mondayStr, offset);
      if (!cleanGoldDates.has(dStr)) return;
      weekDates.push(dStr);
    }
    const sundayStr = weekDates[6];
    perfectWeeks.push({
      mondayStr,
      sundayStr,
      sundayMonthPrefix: sundayStr.slice(0, 7)
    });
    perfectWeekMondays.add(mondayStr);
    perfectWeekSundays.add(sundayStr);
    weekDates.forEach((dStr) => perfectWeekDates.add(dStr));
  });

  let bestConsecutivePerfectWeeks = 0;
  let currentRun = 0;
  let prevMondayStr = null;
  perfectWeeks.forEach(({ mondayStr }) => {
    if (prevMondayStr && getAdjacentDateStr(prevMondayStr, 7) === mondayStr) {
      currentRun++;
    } else {
      currentRun = 1;
    }
    if (currentRun > bestConsecutivePerfectWeeks) {
      bestConsecutivePerfectWeeks = currentRun;
    }
    prevMondayStr = mondayStr;
  });

  return {
    perfectWeeks,
    perfectWeekMondays,
    perfectWeekSundays,
    perfectWeekDates,
    totalPerfectWeeks: perfectWeeks.length,
    bestConsecutivePerfectWeeks
  };
}

export function countPerfectWeeksInMonth(perfectWeeksData, year, monthIndex) {
  const list = Array.isArray(perfectWeeksData?.perfectWeeks) ? perfectWeeksData.perfectWeeks : [];
  const monthPrefix = `${year}-${String(monthIndex + 1).padStart(2, "0")}`;
  return list.filter((w) => w.sundayMonthPrefix === monthPrefix).length;
}

export function getTodayStarProgress(state, nowObj = new Date()) {
  const todayStr = getLogicalTodayStr(nowObj);
  const dailyTasks = Array.isArray(state?.dailyTasks) ? state.dailyTasks : [];
  const dailyTotal = dailyTasks.length;
  const dailyDone = dailyTasks.filter((t) => Boolean(t.doneToday)).length;
  const allDailyDone = dailyTotal > 0 && dailyDone === dailyTotal;

  const logs = Array.isArray(state?.logs) ? state.logs : [];
  const hasActivityToday = logs.some((l) => l.date === todayStr);

  const schedTasks = Array.isArray(state?.scheduledTasks) ? state.scheduledTasks : [];
  const schedDueTasks = schedTasks.filter((t) => isTaskDueOnDate(t, todayStr));
  const schedDue = schedDueTasks.length;
  const schedDone = schedDueTasks.filter((t) => isScheduledTaskDoneOnDate(t, todayStr)).length;
  const allSchedDone = schedDue === 0 || schedDone === schedDue;

  const criteriaMet =
    (allDailyDone ? 1 : 0) +
    (hasActivityToday ? 1 : 0) +
    (allSchedDone ? 1 : 0);
  const criteriaTotal = 3;

  const starTier =
    allDailyDone && allSchedDone && hasActivityToday
      ? "gold"
      : allDailyDone && allSchedDone
        ? "silver"
        : allDailyDone
          ? "bronze"
          : "none";

  return {
    dailyDone,
    dailyTotal,
    allDailyDone,
    hasActivityToday,
    schedDone,
    schedDue,
    allSchedDone,
    criteriaMet,
    criteriaTotal,
    starTier
  };
}

export function getNextProcrastinationTarget(task) {
  const subtasks = Array.isArray(task && task.subtasks) ? task.subtasks : [];
  const firstIncompleteIndex = subtasks.findIndex((s) => !s.done);
  if (firstIncompleteIndex !== -1) {
    const firstIncomplete = subtasks[firstIncompleteIndex];
    return {
      title: firstIncomplete.title,
      subtaskId: firstIncomplete.id,
      parentTitle: task.title,
      subtaskIndex: firstIncompleteIndex + 1,
      subtaskTotal: subtasks.length
    };
  }
  return {
    title: task.title,
    subtaskId: null,
    parentTitle: null,
    subtaskIndex: 0,
    subtaskTotal: 0
  };
}

// Weighted Random Pick Engine
export function pickWeightedItem(candidates, rng = Math.random) {
  const totalWeight = candidates.reduce((sum, item) => sum + normalizeWeight(item.weight), 0);
  let randomVal = rng() * totalWeight;
  for (const item of candidates) {
    randomVal -= normalizeWeight(item.weight);
    if (randomVal <= 0) {
      return { item, totalWeight };
    }
  }
  return { item: candidates[candidates.length - 1], totalWeight };
}

/**
 * Builds a dynamic deceleration delay schedule whose total matches rollDurationMs.
 * Keeps individual ticks snappy regardless of duration and finishes with a brief lock-in hold.
 */
export function getRollDelaysMs(rollDurationMs = ROLL_DURATION_MS) {
  const totalMs = Math.max(150, rollDurationMs);
  const lockHoldMs = Math.min(240, Math.max(80, Math.round(totalMs * 0.1)));
  const spinBudgetMs = totalMs - lockHoldMs;

  const MIN_TICK_MS = 55;
  const MAX_TICK_MS = 250;
  const DECEL_EXPONENT = 2.4;
  const spinTicks = Math.max(3, Math.round(spinBudgetMs / 112));

  const rawWeights = [];
  for (let i = 0; i < spinTicks; i++) {
    const t = i / (spinTicks - 1);
    rawWeights.push(MIN_TICK_MS + (MAX_TICK_MS - MIN_TICK_MS) * Math.pow(t, DECEL_EXPONENT));
  }

  const rawSum = rawWeights.reduce((sum, w) => sum + w, 0);
  const scale = spinBudgetMs / rawSum;
  const delays = rawWeights.map((w) => Math.round(w * scale));

  const roundedSum = delays.reduce((sum, d) => sum + d, 0);
  delays[delays.length - 1] += spinBudgetMs - roundedSum;
  delays.push(lockHoldMs);

  return delays;
}

export function buildRollTickSequence(pool, chosen, totalTicks, rng = Math.random) {
  const sequence = new Array(totalTicks);
  sequence[totalTicks - 1] = chosen;
  let nextItem = chosen;
  for (let i = totalTicks - 2; i >= 0; i--) {
    const filtered = pool.filter((item) => item.id !== nextItem.id);
    const pickFrom = filtered.length > 0 ? filtered : pool;
    const picked = pickFrom[Math.floor(rng() * pickFrom.length)];
    sequence[i] = picked;
    nextItem = picked;
  }
  return sequence;
}

export function reorderArrayById(arr, fromId, toId) {
  if (!Array.isArray(arr)) return false;
  const fromIdx = arr.findIndex((item) => item.id === fromId);
  const toIdx = arr.findIndex((item) => item.id === toId);
  if (fromIdx === -1 || toIdx === -1 || fromIdx === toIdx) return false;
  const [moved] = arr.splice(fromIdx, 1);
  arr.splice(toIdx, 0, moved);
  return true;
}

// Cloud Sync State Sanitization & Merge Helpers
export const LOCAL_ONLY_STATE_KEYS = [
  "collapsedCards",
  "activeDecision",
  "activeListId",
  "calendarView"
];

export function sanitizeCloudState(obj) {
  if (!obj || typeof obj !== "object") return {};
  const shallow = { ...obj };
  for (const key of LOCAL_ONLY_STATE_KEYS) {
    delete shallow[key];
  }
  return JSON.parse(JSON.stringify(shallow));
}

export function serializeCloudState(obj) {
  if (!obj || typeof obj !== "object") return "{}";
  const shallow = { ...obj };
  for (const key of LOCAL_ONLY_STATE_KEYS) {
    delete shallow[key];
  }
  return JSON.stringify(shallow);
}

export function mergeDeletedIds(cloudDeleted = {}, localDeleted = {}, nowMs = Date.now()) {
  const cutoff = nowMs - TOMBSTONE_TTL_MS;
  const merged = {};
  [cloudDeleted, localDeleted].forEach((source) => {
    if (!source || typeof source !== "object") return;
    Object.entries(source).forEach(([id, ts]) => {
      if (typeof ts === "number" && ts >= cutoff) {
        if (!merged[id] || ts > merged[id]) {
          merged[id] = ts;
        }
      }
    });
  });
  return merged;
}

export function mergeById(primary = [], secondary = [], deletedIds = {}) {
  const map = new Map();
  primary.forEach((item) => {
    if (item && item.id && !deletedIds[item.id]) map.set(item.id, item);
  });
  secondary.forEach((item) => {
    if (item && item.id && !deletedIds[item.id] && !map.has(item.id)) {
      map.set(item.id, item);
    }
  });
  return Array.from(map.values());
}

export function mergeLists(primaryLists = [], secondaryLists = [], deletedIds = {}) {
  const byId = new Map();
  primaryLists.forEach((l) => {
    if (l && l.id && !deletedIds[l.id]) {
      const items = Array.isArray(l.items)
        ? l.items.filter((i) => i && i.id && !deletedIds[i.id])
        : [];
      byId.set(l.id, { ...l, items });
    }
  });
  secondaryLists.forEach((l) => {
    if (!l || !l.id || deletedIds[l.id]) return;
    const secondaryItems = Array.isArray(l.items)
      ? l.items.filter((i) => i && i.id && !deletedIds[i.id])
      : [];
    if (!byId.has(l.id)) {
      byId.set(l.id, { ...l, items: secondaryItems });
    } else {
      const existing = byId.get(l.id);
      existing.items = mergeById(existing.items, secondaryItems, deletedIds);
    }
  });
  return Array.from(byId.values());
}

function isValidYmdString(val) {
  return typeof val === "string" && /^\d{4}-\d{2}-\d{2}$/.test(val);
}

function filterScheduledCompletions(task, deletedIds = {}) {
  const filteredDates = {};
  const filteredAt = {};
  const rawDates =
    task?.completedDates && typeof task.completedDates === "object" ? task.completedDates : {};
  const rawAt =
    task?.completedAtByDate && typeof task.completedAtByDate === "object"
      ? task.completedAtByDate
      : {};
  for (const [dateStr, done] of Object.entries(rawDates)) {
    if (done && !deletedIds[`sched_done_${task.id}_${dateStr}`]) {
      filteredDates[dateStr] = true;
      if (rawAt[dateStr]) {
        filteredAt[dateStr] = rawAt[dateStr];
      }
    }
  }
  const next = { ...task, completedDates: filteredDates };
  if (Object.keys(filteredAt).length > 0 || task?.completedAtByDate) {
    next.completedAtByDate = filteredAt;
  }
  return next;
}

export function mergeScheduledTasks(primary = [], secondary = [], deletedIds = {}) {
  const map = new Map();
  primary.forEach((task) => {
    if (task && task.id && !deletedIds[task.id]) {
      map.set(task.id, filterScheduledCompletions(task, deletedIds));
    }
  });
  secondary.forEach((task) => {
    if (!task || !task.id || deletedIds[task.id]) return;
    const cleanSec = filterScheduledCompletions(task, deletedIds);
    if (!map.has(task.id)) {
      map.set(task.id, cleanSec);
      return;
    }
    const existing = map.get(task.id);
    if (existing.type !== cleanSec.type) {
      return;
    }
    const mergedDates = { ...(existing.completedDates || {}) };
    const mergedAt = { ...(existing.completedAtByDate || {}) };
    for (const [dateStr, done] of Object.entries(cleanSec.completedDates || {})) {
      if (done) {
        mergedDates[dateStr] = true;
        if (!mergedAt[dateStr] && cleanSec.completedAtByDate?.[dateStr]) {
          mergedAt[dateStr] = cleanSec.completedAtByDate[dateStr];
        }
      }
    }
    existing.completedDates = mergedDates;
    if (
      Object.keys(mergedAt).length > 0 ||
      existing.completedAtByDate ||
      cleanSec.completedAtByDate
    ) {
      existing.completedAtByDate = mergedAt;
    }
    if (existing.type === "repeat") {
      if (
        isValidYmdString(cleanSec.createdAt) &&
        (!isValidYmdString(existing.createdAt) || cleanSec.createdAt < existing.createdAt)
      ) {
        existing.createdAt = cleanSec.createdAt;
      }
      const priHistory = Array.isArray(existing.ruleHistory) ? existing.ruleHistory : [];
      const secHistory = Array.isArray(cleanSec.ruleHistory) ? cleanSec.ruleHistory : [];
      if (secHistory.length > 0) {
        const effectiveFrom = existing.ruleEffectiveFrom || "9999-99-99";
        const seen = new Set(priHistory.map((h) => `${h?.from}|${h?.until}`));
        const mergedHistory = [...priHistory];
        secHistory.forEach((h) => {
          if (!h || !isValidYmdString(h.from) || !isValidYmdString(h.until)) return;
          const key = `${h.from}|${h.until}`;
          if (seen.has(key) || h.until >= effectiveFrom) return;
          const overlapsExisting = mergedHistory.some(
            (e) => e && e.from && e.until && !(h.until < e.from || h.from > e.until)
          );
          if (!overlapsExisting) {
            seen.add(key);
            mergedHistory.push(h);
          }
        });
        if (mergedHistory.length > 0) {
          mergedHistory.sort((a, b) => String(a.from).localeCompare(String(b.from)));
          existing.ruleHistory = mergedHistory;
        }
      }
    }
  });
  return Array.from(map.values());
}

function sanitizeSubtasks(subtasks, deletedIds = {}) {
  if (!Array.isArray(subtasks)) return [];
  return subtasks
    .filter((s) => s && s.id && !deletedIds[s.id])
    .map((s) => ({
      ...s,
      done: Boolean(s.done && !deletedIds[`sub_undone_${s.id}`])
    }));
}

export function mergeProcrastinationTasks(primary = [], secondary = [], deletedIds = {}) {
  const map = new Map();
  primary.forEach((task) => {
    if (task && task.id && !deletedIds[task.id]) {
      const next = { ...task };
      if (Array.isArray(task.subtasks)) {
        next.subtasks = sanitizeSubtasks(task.subtasks, deletedIds);
      }
      map.set(task.id, next);
    }
  });
  secondary.forEach((task) => {
    if (!task || !task.id || deletedIds[task.id]) return;
    const secSubtasks = sanitizeSubtasks(task.subtasks, deletedIds);
    if (!map.has(task.id)) {
      const next = { ...task };
      if (Array.isArray(task.subtasks)) {
        next.subtasks = secSubtasks;
      }
      map.set(task.id, next);
      return;
    }
    const existing = map.get(task.id);
    const priSubtasks = Array.isArray(existing.subtasks) ? existing.subtasks : [];
    if (priSubtasks.length > 0 || secSubtasks.length > 0) {
      const subMap = new Map();
      priSubtasks.forEach((s) => subMap.set(s.id, { ...s }));
      secSubtasks.forEach((s) => {
        if (!subMap.has(s.id)) {
          subMap.set(s.id, { ...s });
        } else {
          const cur = subMap.get(s.id);
          cur.done = Boolean((cur.done || s.done) && !deletedIds[`sub_undone_${s.id}`]);
        }
      });
      existing.subtasks = Array.from(subMap.values());
      if (existing.subtasks.length > 0 && existing.subtasks.every((s) => s.done)) {
        existing.doneToday = true;
      }
    } else {
      existing.doneToday = Boolean(
        (existing.doneToday || task.doneToday) && !deletedIds[`proc_undone_${task.id}`]
      );
    }
  });
  return Array.from(map.values());
}

export function mergeLocalAndCloudState(
  localState,
  cloudState,
  preferLocal = false,
  { allowLocalResetOverride = true, nowMs = Date.now() } = {}
) {
  const cleanCloud = cloudState ? sanitizeCloudState(cloudState) : null;
  const cleanLocal = localState ? sanitizeCloudState(localState) : null;
  if (!cleanCloud) return cleanLocal;
  const localForDefaultCheck = allowLocalResetOverride
    ? cleanLocal
    : cleanLocal
      ? { ...cleanLocal, resetAt: 0 }
      : null;
  if (!cleanLocal || (!preferLocal && isUntouchedDefaultState(localForDefaultCheck))) {
    return cleanCloud;
  }

  const cloudResetAt = typeof cleanCloud.resetAt === "number" ? cleanCloud.resetAt : 0;
  const localResetAt = typeof cleanLocal.resetAt === "number" ? cleanLocal.resetAt : 0;
  if (allowLocalResetOverride) {
    if (cloudResetAt > localResetAt) return cleanCloud;
    if (localResetAt > cloudResetAt) return cleanLocal;
  }

  const deletedIds = mergeDeletedIds(cleanCloud.deletedIds, cleanLocal.deletedIds, nowMs);
  const primary = preferLocal ? cleanLocal : cleanCloud;
  const secondary = preferLocal ? cleanCloud : cleanLocal;

  const priResetDate = isValidYmdString(primary.lastDailyResetDate) ? primary.lastDailyResetDate : "";
  const secResetDate = isValidYmdString(secondary.lastDailyResetDate) ? secondary.lastDailyResetDate : "";
  const secondaryHasNewerDailyReset = Boolean(
    secResetDate && (!priResetDate || secResetDate > priResetDate)
  );
  const primaryHasNewerDailyReset = Boolean(
    priResetDate && secResetDate && priResetDate > secResetDate
  );

  let mergedLists = mergeLists(primary.lists, secondary.lists, deletedIds);
  let mergedDailyTasks = mergeById(primary.dailyTasks, secondary.dailyTasks, deletedIds);
  const mergedLastDailyResetDate = secondaryHasNewerDailyReset
    ? secResetDate
    : priResetDate || secResetDate || primary.lastDailyResetDate;

  // Preserve daily ephemeral status (doneToday / checked) from whichever side rolled over to a newer day
  if (secondaryHasNewerDailyReset) {
    const secDailyById = new Map(
      (Array.isArray(secondary.dailyTasks) ? secondary.dailyTasks : [])
        .filter((t) => t && t.id)
        .map((t) => [t.id, t])
    );
    mergedDailyTasks = mergedDailyTasks.map((t) => ({
      ...t,
      doneToday: secDailyById.has(t.id) ? Boolean(secDailyById.get(t.id).doneToday) : false
    }));

    const secItemCheckedById = new Map();
    (Array.isArray(secondary.lists) ? secondary.lists : []).forEach((l) => {
      (Array.isArray(l?.items) ? l.items : []).forEach((item) => {
        if (item && item.id) {
          secItemCheckedById.set(item.id, Boolean(item.checked));
        }
      });
    });
    mergedLists = mergedLists.map((l) => ({
      ...l,
      items: (Array.isArray(l.items) ? l.items : []).map((item) => ({
        ...item,
        checked: secItemCheckedById.has(item.id) ? secItemCheckedById.get(item.id) : true
      }))
    }));
  } else if (primaryHasNewerDailyReset) {
    const priDailyIds = new Set(
      (Array.isArray(primary.dailyTasks) ? primary.dailyTasks : [])
        .filter((t) => t && t.id)
        .map((t) => t.id)
    );
    mergedDailyTasks = mergedDailyTasks.map((t) =>
      priDailyIds.has(t.id) ? t : { ...t, doneToday: false }
    );

    const priItemIds = new Set();
    (Array.isArray(primary.lists) ? primary.lists : []).forEach((l) => {
      (Array.isArray(l?.items) ? l.items : []).forEach((item) => {
        if (item && item.id) priItemIds.add(item.id);
      });
    });
    mergedLists = mergedLists.map((l) => ({
      ...l,
      items: (Array.isArray(l.items) ? l.items : []).map((item) =>
        priItemIds.has(item.id) ? item : { ...item, checked: true }
      )
    }));
  }

  const mergedStars = {};
  const rawStars = { ...(secondary.dailyStarsByDate || {}), ...(primary.dailyStarsByDate || {}) };
  for (const [dateKey, val] of Object.entries(rawStars)) {
    if (val && !deletedIds[`star_${dateKey}`]) {
      mergedStars[dateKey] = val;
    }
  }

  const mergedCatchUpDates = {};
  const rawCatchUpDates = {
    ...(secondary.dailyCatchUpDatesByDate || {}),
    ...(primary.dailyCatchUpDatesByDate || {})
  };
  for (const [dateKey, val] of Object.entries(rawCatchUpDates)) {
    if (val && mergedStars[dateKey] && !deletedIds[`catchup_${dateKey}`]) {
      mergedCatchUpDates[dateKey] = true;
    }
  }

  const mergedNotes = {};
  const rawNotes = { ...(secondary.dailyNotesByDate || {}), ...(primary.dailyNotesByDate || {}) };
  for (const [dateKey, val] of Object.entries(rawNotes)) {
    if (typeof val === "string" && val.trim() && !deletedIds[`note_${dateKey}`]) {
      mergedNotes[dateKey] = val;
    }
  }

  const mergedRerolls = {};
  const secRerolls = secondary.rerollsByDate || {};
  const priRerolls = primary.rerollsByDate || {};
  const allRerollDates = new Set([...Object.keys(secRerolls), ...Object.keys(priRerolls)]);
  for (const dateKey of allRerollDates) {
    const count = Math.max(Number(secRerolls[dateKey]) || 0, Number(priRerolls[dateKey]) || 0);
    if (count > 0) {
      mergedRerolls[dateKey] = count;
    }
  }

  const mergedTravelDates = {};
  const rawTravelDates = {
    ...(secondary.travelDatesByDate || {}),
    ...(primary.travelDatesByDate || {})
  };
  for (const [dateKey, val] of Object.entries(rawTravelDates)) {
    if (val && !deletedIds[`travel_${dateKey}`]) {
      mergedTravelDates[dateKey] = true;
    }
  }

  const expectedCatchUpDate = isValidYmdString(mergedLastDailyResetDate)
    ? getAdjacentDateStr(mergedLastDailyResetDate, -1)
    : null;
  let mergedYesterdayCatchUp = null;
  if (
    expectedCatchUpDate &&
    !mergedStars[expectedCatchUpDate] &&
    !mergedTravelDates[expectedCatchUpDate]
  ) {
    const catchUpCandidates = [
      normalizeYesterdayDailyCatchUp(primary.yesterdayDailyCatchUp, expectedCatchUpDate),
      normalizeYesterdayDailyCatchUp(secondary.yesterdayDailyCatchUp, expectedCatchUpDate)
    ];
    if (secondaryHasNewerDailyReset) {
      catchUpCandidates.push(buildYesterdayDailyCatchUp(primary, secResetDate));
    } else if (primaryHasNewerDailyReset) {
      catchUpCandidates.push(buildYesterdayDailyCatchUp(secondary, priResetDate));
    }
    const validCandidates = catchUpCandidates.filter(Boolean);
    if (validCandidates.length > 0) {
      const best = validCandidates.reduce((acc, cur) =>
        cur.doneCount > acc.doneCount ? cur : acc
      );
      mergedYesterdayCatchUp = {
        date: expectedCatchUpDate,
        doneCount: best.doneCount,
        totalCount: best.totalCount,
        dismissed: validCandidates.some((c) => Boolean(c.dismissed))
      };
    }
  }

  return {
    ...primary,
    lastDailyResetDate: mergedLastDailyResetDate,
    deletedIds,
    resetAt: allowLocalResetOverride ? Math.max(cloudResetAt, localResetAt) : cloudResetAt,
    lists: mergedLists,
    dailyTasks: mergedDailyTasks,
    scheduledTasks: mergeScheduledTasks(primary.scheduledTasks, secondary.scheduledTasks, deletedIds),
    procrastinationTasks: mergeProcrastinationTasks(
      primary.procrastinationTasks,
      secondary.procrastinationTasks,
      deletedIds
    ),
    logs: mergeById(primary.logs, secondary.logs, deletedIds).sort(
      (a, b) => new Date(a.timestamp || 0) - new Date(b.timestamp || 0)
    ),
    dailyStarsByDate: mergedStars,
    dailyCatchUpDatesByDate: mergedCatchUpDates,
    yesterdayDailyCatchUp: mergedYesterdayCatchUp,
    dailyNotesByDate: mergedNotes,
    rerollsByDate: mergedRerolls,
    travelMode: Boolean(primary.travelMode),
    travelDatesByDate: mergedTravelDates
  };
}
