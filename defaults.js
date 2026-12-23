/**
 * DecideForMe — Shared Constants, Starter Templates & Pure Helpers
 */

export const STORAGE_KEY_PREFIX = "decideForMe_state_v1";
export const ACTIVE_SCOPE_KEY = "decideForMe_activeScope_v1";
export const SW_CACHE_PREFIX = "decide-for-me-pwa-";

export const WEIGHT_STEPS = [1, 2, 4];
export const DAILY_RESET_HOUR = 3; // 3:00 AM local time daily reset
export const ROLL_DURATION_MS = 3000; // Total roll animation duration in milliseconds
export const STREAK_FREEZE_INTERVAL = 3; // Consecutive active streak days required to earn +1 Streak Freeze
export const MAX_STREAK_FREEZES = 3; // Maximum Streak Freezes a user can hold at once
export const PROCRASTINATION_LIST_ID = "__procrastination__";
export const PROCRASTINATION_LIST_COLOR = "#f97316";

export const ICON_EDIT_SVG = `<svg class="icon-svg" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"></path><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"></path></svg>`;
export const ICON_TRASH_SVG = `<svg class="icon-svg" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"></path><path d="M10 11v6"></path><path d="M14 11v6"></path><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"></path></svg>`;

export const PALETTE = [
  "#ef4444", // Red
  "#f97316", // Orange
  "#f59e0b", // Amber
  "#eab308", // Yellow
  "#84cc16", // Lime
  "#10b981", // Emerald
  "#14b8a6", // Teal
  "#06b6d4", // Cyan
  "#3b82f6", // Blue
  "#6366f1", // Indigo
  "#8b5cf6", // Violet
  "#ec4899"  // Pink
];

export const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December"
];

export const SHORT_MONTH_NAMES = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"
];

export const WEEKDAY_NAMES = [
  "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"
];

export const TEMPLATE_VERSION = 5;
export const TOMBSTONE_TTL_MS = 60 * 24 * 60 * 60 * 1000;
export const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
export const VALID_THEMES = ["dark", "astrology", "tarot", "win95", "satc", "christmas"];

export function normalizeWeight(w) {
  const num = Number(w) || 1;
  if (num >= 4) return 4;
  if (num >= 2) return 2;
  return 1;
}

export function normalizeTheme(theme) {
  if (
    theme === "astrology" ||
    theme === "tarot" ||
    theme === "win95" ||
    theme === "satc" ||
    theme === "christmas"
  ) {
    return theme;
  }
  return "dark";
}

export function uid(prefix = "id") {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function sanitizeHexColor(color, fallback = PALETTE[0]) {
  if (typeof color === "string" && HEX_COLOR_RE.test(color.trim())) {
    return color.trim();
  }
  return typeof fallback === "string" && HEX_COLOR_RE.test(fallback.trim())
    ? fallback.trim()
    : PALETTE[0];
}

export function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function createDefaultDailyTasks() {
  return [
    { id: "daily_1", title: "Make bed", doneToday: false },
    { id: "daily_2", title: "Drink 2L water", doneToday: false },
    { id: "daily_3", title: "Take vitamins", doneToday: false }
  ];
}

export function createDefaultLists() {
  return [
    {
      id: "list_chill",
      name: "Low Energy / Chill",
      color: "#3b82f6",
      items: [
        { id: "item_ch_1", title: "Light 10-min stretch", checked: true, weight: 1 },
        { id: "item_ch_2", title: "Make tea & look outside", checked: true, weight: 1 },
        { id: "item_ch_3", title: "Guided breathing or 10-min meditation", checked: true, weight: 1 }
      ]
    },
    {
      id: "list_30m",
      name: "30 Min Tasks",
      color: "#f59e0b",
      items: [
        { id: "item_30_1", title: "Read a book", checked: true, weight: 1 },
        { id: "item_30_2", title: "Exercise at home", checked: true, weight: 1 },
        { id: "item_30_3", title: "Mobility & full-body stretching", checked: true, weight: 1 },
        { id: "item_30_4", title: "Outdoor walk", checked: true, weight: 1 },
        { id: "item_30_5", title: "Tidy space & quick reset", checked: true, weight: 1 }
      ]
    },
    {
      id: "list_60m",
      name: "60+ Min Tasks",
      color: "#ef4444",
      items: [
        { id: "item_60_1", title: "Go to the gym", checked: true, weight: 1 },
        { id: "item_60_2", title: "Full home workout", checked: true, weight: 1 },
        { id: "item_60_3", title: "Cook a proper meal from scratch", checked: true, weight: 1 },
        { id: "item_60_4", title: "Long walk or run", checked: true, weight: 1 }
      ]
    }
  ];
}

export const DEFAULT_DAILY_TASKS_SIGNATURE = JSON.stringify(createDefaultDailyTasks());
export const DEFAULT_LISTS_SIGNATURE = JSON.stringify(createDefaultLists());

export function pruneDeletedIds(deletedIds, nowMs = Date.now()) {
  if (!deletedIds || typeof deletedIds !== "object") return {};
  const cutoff = nowMs - TOMBSTONE_TTL_MS;
  const pruned = {};
  Object.entries(deletedIds).forEach(([id, ts]) => {
    if (typeof ts === "number" && ts >= cutoff) {
      pruned[id] = ts;
    }
  });
  return pruned;
}

export function isUntouchedDefaultState(s) {
  if (!s || typeof s !== "object") return true;
  const hasLogs = Array.isArray(s.logs) && s.logs.length > 0;
  const hasScheduled = Array.isArray(s.scheduledTasks) && s.scheduledTasks.length > 0;
  const hasProc = Array.isArray(s.procrastinationTasks) && s.procrastinationTasks.length > 0;
  const hasStars = s.dailyStarsByDate && Object.keys(s.dailyStarsByDate).length > 0;
  const hasCatchUp = Boolean(s.yesterdayDailyCatchUp);
  const hasCatchUpDates =
    s.dailyCatchUpDatesByDate && Object.keys(s.dailyCatchUpDatesByDate).length > 0;
  const hasNotes = s.dailyNotesByDate && Object.keys(s.dailyNotesByDate).length > 0;
  const hasRerolls = s.rerollsByDate && Object.keys(s.rerollsByDate).length > 0;
  const hasTravel =
    Boolean(s.travelMode) ||
    (s.travelDatesByDate && Object.keys(s.travelDatesByDate).length > 0);
  const hasActiveDecision = Boolean(s.activeDecision);
  const hasDeletedIds = s.deletedIds && Object.keys(s.deletedIds).length > 0;
  const hasResetAt = typeof s.resetAt === "number" && s.resetAt > 0;
  if (
    hasLogs ||
    hasScheduled ||
    hasProc ||
    hasStars ||
    hasCatchUp ||
    hasCatchUpDates ||
    hasNotes ||
    hasRerolls ||
    hasTravel ||
    hasActiveDecision ||
    hasDeletedIds ||
    hasResetAt
  ) {
    return false;
  }

  if (Array.isArray(s.dailyTasks)) {
    const dailySig = JSON.stringify(
      s.dailyTasks.map((t) => ({ id: t?.id, title: t?.title, doneToday: Boolean(t?.doneToday) }))
    );
    if (dailySig !== DEFAULT_DAILY_TASKS_SIGNATURE) return false;
  }

  if (Array.isArray(s.lists)) {
    const listsSig = JSON.stringify(
      s.lists.map((l) => ({
        id: l?.id,
        name: l?.name,
        color: l?.color,
        items: Array.isArray(l?.items)
          ? l.items.map((i) => ({
              id: i?.id,
              title: i?.title,
              checked: Boolean(i?.checked),
              weight: i?.weight ?? 1
            }))
          : []
      }))
    );
    if (listsSig !== DEFAULT_LISTS_SIGNATURE) return false;
  }

  return true;
}
