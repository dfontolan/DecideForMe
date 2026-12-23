/**
 * DecideForMe — Calendar Grid (Monthly & Weekly), Tooltips, Day Popover & Selected Date Inspector
 */

import {
  PALETTE,
  MONTH_NAMES,
  SHORT_MONTH_NAMES,
  WEEKDAY_NAMES,
  ICON_EDIT_SVG,
  ICON_TRASH_SVG,
  sanitizeHexColor,
  escapeHtml
} from "./defaults.js";
import {
  toLocalDateStr,
  getLogicalTodayStr,
  parseLocalDateStr,
  getMondayOfWeek,
  getAdjacentDateStr,
  findDailyTaskForActivity,
  shouldShowTaskOnCalendar,
  isScheduledTaskDoneOnCalendarDate,
  formatScheduledTaskMeta,
  isCatchUpDate,
  getStarStatusForDate,
  countPerfectWeeksInMonth
} from "./logic.js";

const ICON_SNOWFLAKE_SVG = `<svg class="ui-icon" viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="12" y1="2" x2="12" y2="22"></line><line x1="3.34" y1="7" x2="20.66" y2="17"></line><line x1="20.66" y1="7" x2="3.34" y2="17"></line><polyline points="9.5 4.5 12 7 14.5 4.5"></polyline><polyline points="9.5 19.5 12 17 14.5 19.5"></polyline><polyline points="4.25 10.4 7.67 9.5 6.75 6.1"></polyline><polyline points="19.75 13.6 16.33 14.5 17.25 17.9"></polyline><polyline points="17.25 6.1 16.33 9.5 19.75 10.4"></polyline><polyline points="6.75 17.9 7.67 14.5 4.25 13.6"></polyline></svg>`;

export function createCalendarController({
  getState,
  getCalView,
  setCalView,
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
}) {
  let openCalendarPopoverDate = null;
  let quickLogFilterListId = "ALL";

  function showCalendarTooltip(htmlContent, mouseEvent) {
    const tooltip = document.getElementById("cal-hover-tooltip");
    if (!tooltip) return;
    tooltip.innerHTML = htmlContent;
    tooltip.classList.remove("hidden");
    positionCalendarTooltip(mouseEvent);
  }

  function positionCalendarTooltip(mouseEvent) {
    const tooltip = document.getElementById("cal-hover-tooltip");
    if (!tooltip || tooltip.classList.contains("hidden")) return;

    const offset = 12;
    const rect = tooltip.getBoundingClientRect();
    let left = mouseEvent.clientX + offset;
    let top = mouseEvent.clientY + offset;

    if (left + rect.width > window.innerWidth - 12) {
      left = mouseEvent.clientX - rect.width - offset;
    }
    if (top + rect.height > window.innerHeight - 12) {
      top = mouseEvent.clientY - rect.height - offset;
    }

    tooltip.style.left = `${Math.max(8, left)}px`;
    tooltip.style.top = `${Math.max(8, top)}px`;
  }

  function hideCalendarTooltip() {
    const tooltip = document.getElementById("cal-hover-tooltip");
    if (tooltip) {
      tooltip.classList.add("hidden");
    }
  }

  function closeCalendarDayPopover() {
    openCalendarPopoverDate = null;
    const popover = document.getElementById("cal-day-popover");
    if (!popover) return;
    popover.classList.add("hidden");
    popover.classList.remove("is-open");
    popover.innerHTML = "";
  }

  function getOpenCalendarPopoverDate() {
    return openCalendarPopoverDate;
  }

  function openCalendarDayPopover(dateStr, anchorEl = null) {
    const popover = document.getElementById("cal-day-popover");
    if (!popover) return;

    const state = getState();
    const scheduledTasksList = Array.isArray(state.scheduledTasks) ? state.scheduledTasks : [];
    const dayScheduled = scheduledTasksList.filter((t) => shouldShowTaskOnCalendar(t, dateStr));
    const dayNote = (state.dailyNotesByDate && state.dailyNotesByDate[dateStr]) || "";
    if (dayScheduled.length === 0 && !dayNote) {
      closeCalendarDayPopover();
      return;
    }

    openCalendarPopoverDate = dateStr;
    const todayStr = getLogicalTodayStr();
    const dateObj = parseLocalDateStr(dateStr);
    const dateLabel =
      dateStr === todayStr
        ? "Today"
        : `${SHORT_MONTH_NAMES[dateObj.getMonth()]} ${dateObj.getDate()}, ${dateObj.getFullYear()}`;
    const doneCount = dayScheduled.filter((t) => isScheduledTaskDoneOnCalendarDate(t, dateStr)).length;

    popover.dataset.dateStr = dateStr;
    popover.innerHTML = `
      <div class="cal-popover-header">
        <div class="cal-popover-title-group">
          <strong class="cal-popover-date">${escapeHtml(dateLabel)}</strong>
          ${
            dayScheduled.length > 0
              ? `<span class="badge ${doneCount === dayScheduled.length ? "badge-success" : ""}">${doneCount}/${dayScheduled.length} done</span>`
              : ""
          }
        </div>
        <button type="button" class="btn-icon cal-popover-close-btn" title="Close" aria-label="Close day details popover">✕</button>
      </div>
      ${
        dayNote
          ? `
        <div class="cal-popover-note">
          <div class="cal-popover-note-content">
            <span class="cal-popover-note-label">📝 Note</span>
            <p class="cal-popover-note-text">${escapeHtml(dayNote)}</p>
          </div>
          <div class="cal-popover-note-actions">
            <button type="button" class="btn-icon cal-popover-edit-note-btn" title="Edit note" aria-label="Edit note">
              ${ICON_EDIT_SVG}
            </button>
            <button type="button" class="btn-icon danger cal-popover-delete-note-btn" title="Delete note" aria-label="Delete note">
              ${ICON_TRASH_SVG}
            </button>
          </div>
        </div>
      `
          : ""
      }
      ${
        dayScheduled.length > 0
          ? `
        <ul class="cal-popover-list">
          ${dayScheduled
            .map((task) => {
              const isDone = isScheduledTaskDoneOnCalendarDate(task, dateStr);
              const isOverdue = task.type === "once" && dateStr < todayStr && !isDone;
              const typeLabel =
                task.type === "repeat"
                  ? formatScheduledTaskMeta(task, todayStr).label
                  : isOverdue
                    ? "Overdue"
                    : "Scheduled";
              return `
                <li class="cal-popover-item ${isDone ? "is-done" : ""} ${isOverdue ? "is-overdue" : ""}" data-sched-id="${escapeHtml(task.id)}">
                  <div class="cal-popover-item-info">
                    <span class="cal-popover-item-title">${escapeHtml(task.title)}</span>
                    <span class="cal-popover-item-meta">${escapeHtml(typeLabel)}</span>
                  </div>
                  <button
                    type="button"
                    class="btn-icon cal-popover-toggle-btn ${isDone ? "is-done" : ""}"
                    title="${isDone ? `Unmark '${escapeHtml(task.title)}'` : `Mark '${escapeHtml(task.title)}' as complete`}"
                    aria-pressed="${isDone ? "true" : "false"}"
                  >✓</button>
                </li>
              `;
            })
            .join("")}
        </ul>
      `
          : ""
      }
    `;

    popover.classList.remove("hidden");
    popover.classList.remove("is-open");

    const resolvedAnchor =
      anchorEl ||
      document.querySelector(`#calendar-grid [data-date-str="${CSS.escape(dateStr)}"]`);

    if (resolvedAnchor) {
      const anchorRect = resolvedAnchor.getBoundingClientRect();
      const popRect = popover.getBoundingClientRect();
      const margin = 10;

      let left = anchorRect.left + anchorRect.width / 2 - popRect.width / 2;
      left = Math.max(margin, Math.min(left, window.innerWidth - popRect.width - margin));

      let top = anchorRect.bottom + 8;
      if (top + popRect.height > window.innerHeight - margin) {
        top = anchorRect.top - popRect.height - 8;
      }
      top = Math.max(margin, Math.min(top, window.innerHeight - popRect.height - margin));

      popover.style.left = `${left}px`;
      popover.style.top = `${top}px`;
    }

    requestAnimationFrame(() => {
      popover.classList.add("is-open");
    });
  }

  function createMonthlyDayCell({
    dayNum,
    dateStr,
    todayStr,
    dayLogs,
    dayScheduled = [],
    dayRerolls,
    hasGoldStar,
    hasSilverStar,
    hasBronzeStar,
    isFrozen,
    isTravelDay = false,
    isCatchUp = false,
    isPerfectWeekDay = false,
    isPerfectWeekSunday = false,
    isPerfectWeekStart = false,
    isPerfectWeekEnd = false,
    isStreakDay,
    chainLeft,
    chainRight,
    chainLeftIsFrozen,
    chainRightIsFrozen,
    chainLeftIsTravel = false,
    chainRightIsTravel = false,
    dayNote,
    streakDayNum,
    isOtherMonth,
    isToday,
    isSelected,
    maxPills = 2,
    cellYear,
    cellMonth
  }) {
    const cell = document.createElement("div");
    cell.dataset.dateStr = dateStr;
    cell.className = [
      "cal-day",
      dayLogs.length > 0 ? "has-logs" : "",
      isStreakDay ? "is-streak-day" : "",
      isPerfectWeekDay ? "is-perfect-week" : "",
      isPerfectWeekStart ? "pw-row-start" : "",
      isPerfectWeekEnd ? "pw-row-end" : "",
      isFrozen ? "is-frozen" : "",
      isTravelDay ? "is-travel" : "",
      chainLeft ? "chain-left" : "",
      chainRight ? "chain-right" : "",
      chainLeftIsFrozen ? "chain-left-frozen" : "",
      chainRightIsFrozen ? "chain-right-frozen" : "",
      chainLeftIsTravel ? "chain-left-travel" : "",
      chainRightIsTravel ? "chain-right-travel" : "",
      isOtherMonth ? "other-month" : "",
      isToday ? "is-today" : "",
      isSelected ? "is-selected" : ""
    ]
      .filter(Boolean)
      .join(" ");

    const visiblePills = dayScheduled.slice(0, maxPills);
    const hiddenPills = dayScheduled.slice(maxPills);
    const extraCount = hiddenPills.length;

    cell.innerHTML = `
      <div class="cal-day-header">
        <span class="cal-day-num">${dayNum}</span>
        <span class="cal-day-badges">
          ${dayNote ? `<span class="cal-note-inline" aria-label="Daily note"><svg class="ui-icon" viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path><polyline points="14 2 14 8 20 8"></polyline></svg></span>` : ""}
          ${isFrozen ? `<span class="cal-freeze-inline" aria-label="Streak Freeze used">${ICON_SNOWFLAKE_SVG}</span>` : ""}
          ${isTravelDay ? `<span class="cal-travel-inline" aria-label="Travel Mode day">✈️</span>` : ""}
          ${isCatchUp ? `<span class="cal-catchup-inline" aria-label="Yesterday catch-up used">⏳</span>` : ""}
          ${isPerfectWeekSunday ? `<span class="cal-perfect-week-inline" aria-label="Perfect Week completed">🏆</span>` : ""}
          ${hasGoldStar ? `<span class="cal-star-inline" aria-label="Gold Star: Daily Tasks, Scheduled Tasks and activity completed">★</span>` : ""}
          ${hasSilverStar ? `<span class="cal-star-inline is-silver" aria-label="Silver Star: Daily and Scheduled Tasks completed">★</span>` : ""}
          ${hasBronzeStar ? `<span class="cal-star-inline is-bronze" aria-label="Bronze Star: Daily Tasks completed (scheduled tasks incomplete)">★</span>` : ""}
          ${dayRerolls > 0 ? `<span class="cal-reroll-inline">🎲${dayRerolls}</span>` : ""}
        </span>
      </div>
      <div class="cal-pills"></div>
    `;

    // Hover tooltip for the Daily Note indicator (delegated on #calendar-grid)
    const noteEl = cell.querySelector(".cal-note-inline");
    if (noteEl && dayNote) {
      noteEl.dataset.hasTooltip = "1";
      noteEl._tooltipHtml = `
        <div class="tooltip-header">Daily Note (${escapeHtml(dateStr)})</div>
        <div class="tooltip-item"><span>📝</span><span>${escapeHtml(dayNote)}</span></div>
      `;
    }

    // Hover tooltip for the Streak Freeze indicator
    const freezeEl = cell.querySelector(".cal-freeze-inline");
    if (freezeEl) {
      freezeEl.dataset.hasTooltip = "1";
      freezeEl._tooltipHtml = `<div class="tooltip-item"><span>❄️</span><span>Streak Freeze used — streak protected on ${escapeHtml(dateStr)}!</span></div>`;
    }

    // Hover tooltip for the Travel Mode indicator
    const travelEl = cell.querySelector(".cal-travel-inline");
    if (travelEl) {
      travelEl.dataset.hasTooltip = "1";
      travelEl._tooltipHtml = `<div class="tooltip-item"><span>✈️</span><span>Travel Mode — streak paused &amp; protected on ${escapeHtml(dateStr)}</span></div>`;
    }

    // Hover tooltip for the Yesterday Catch-Up indicator
    const catchUpEl = cell.querySelector(".cal-catchup-inline");
    if (catchUpEl) {
      catchUpEl.dataset.hasTooltip = "1";
      catchUpEl._tooltipHtml = `<div class="tooltip-item"><span>⏳</span><span>Daily Tasks marked done via next-day catch-up on ${escapeHtml(dateStr)}</span></div>`;
    }

    // Hover tooltip for the Perfect Week Sunday trophy
    const pwEl = cell.querySelector(".cal-perfect-week-inline");
    if (pwEl) {
      pwEl.dataset.hasTooltip = "1";
      pwEl._tooltipHtml = `<div class="tooltip-item"><span>🏆</span><span>Perfect Week! All 7 days Mon–Sun earned a clean Gold Star (no freezes, travel, or catch-up).</span></div>`;
    }

    // Hover tooltip for the Star indicator (Gold vs Silver vs Bronze)
    const starEl = cell.querySelector(".cal-star-inline");
    if (starEl) {
      let starTooltipHtml = "";
      if (hasGoldStar) {
        const streakSuffix = isTravelDay
          ? " (Travel Mode — not added to streak)"
          : isStreakDay && streakDayNum > 0
            ? ` (🔥 Streak Day ${streakDayNum})`
            : "";
        starTooltipHtml = `<div class="tooltip-item"><span style="color: var(--star-gold-glyph, var(--star-gold))">★</span><span>Gold Star: All Daily Tasks + Scheduled Tasks + Activity completed on ${escapeHtml(dateStr)}${escapeHtml(streakSuffix)}!</span></div>`;
      } else if (hasSilverStar) {
        starTooltipHtml = `<div class="tooltip-item"><span style="color: var(--star-silver)">★</span><span>Silver Star: All Daily &amp; Scheduled Tasks completed on ${escapeHtml(dateStr)} (no activity logged)</span></div>`;
      } else {
        starTooltipHtml = `<div class="tooltip-item"><span style="color: var(--star-bronze)">★</span><span>Bronze Star: Daily Tasks completed on ${escapeHtml(dateStr)} (scheduled tasks incomplete)</span></div>`;
      }
      starEl.dataset.hasTooltip = "1";
      starEl._tooltipHtml = starTooltipHtml;
    }

    // Hover tooltip for the Re-roll indicator
    const rerollEl = cell.querySelector(".cal-reroll-inline");
    if (rerollEl) {
      rerollEl.dataset.hasTooltip = "1";
      rerollEl._tooltipHtml = `<div class="tooltip-item"><span>🎲</span><span>${dayRerolls} re-roll${dayRerolls === 1 ? "" : "s"} on ${escapeHtml(dateStr)}</span></div>`;
    }

    const pillsContainer = cell.querySelector(".cal-pills");

    const getScheduledPillMeta = (task) => {
      const isDone = isScheduledTaskDoneOnCalendarDate(task, dateStr);
      const isOverdue = task.type === "once" && dateStr < todayStr && !isDone;
      const pillColor = isDone
        ? "var(--success)"
        : isOverdue
          ? "var(--danger)"
          : task.type === "repeat"
            ? "var(--accent-secondary, var(--accent-primary))"
            : "var(--accent-primary)";
      const statusLabel = isDone
        ? "Completed"
        : isOverdue
          ? "Overdue"
          : task.type === "repeat"
            ? "Repeating task"
            : "Scheduled task";
      return { isDone, isOverdue, pillColor, statusLabel };
    };

    // Render visible scheduled task pills with delegated full-text hover tooltip
    visiblePills.forEach((task) => {
      const { isDone, isOverdue, pillColor, statusLabel } = getScheduledPillMeta(task);
      const pill = document.createElement("div");
      pill.className = `cal-pill ${isDone ? "is-done" : ""} ${isOverdue ? "is-overdue" : ""}`.trim();
      pill.style.borderLeftColor = pillColor;
      pill.textContent = isDone ? `✓ ${task.title}` : task.title;
      pill.dataset.hasTooltip = "1";
      pill._tooltipHtml = `
        <div class="tooltip-item">
          <span class="color-dot" style="background-color: ${pillColor}"></span>
          <div>
            <div>${escapeHtml(task.title)}</div>
            <div class="tooltip-item-sub">${statusLabel}</div>
          </div>
        </div>
      `;
      pillsContainer.appendChild(pill);
    });

    // Render "+N more" with delegated hover tooltip showing the hidden scheduled tasks
    if (extraCount > 0) {
      const moreEl = document.createElement("div");
      moreEl.className = "cal-more";
      moreEl.textContent = `+${extraCount} more`;
      moreEl.dataset.hasTooltip = "1";
      moreEl._tooltipHtml = `
        <div class="tooltip-header">${extraCount} more on ${escapeHtml(dateStr)}</div>
        <ul class="tooltip-list">
          ${hiddenPills
            .map((task) => {
              const { isDone, pillColor, statusLabel } = getScheduledPillMeta(task);
              return `
            <li class="tooltip-item">
              <span class="color-dot" style="background-color: ${pillColor}"></span>
              <div>
                <div>${isDone ? "✓ " : ""}${escapeHtml(task.title)}</div>
                <div class="tooltip-item-sub">${statusLabel}</div>
              </div>
            </li>
          `;
            })
            .join("")}
        </ul>
      `;
      pillsContainer.appendChild(moreEl);
    }

    cell.addEventListener("click", (e) => {
      e._keepCalendarPopover = true;
      const shouldToggleClose = openCalendarPopoverDate === dateStr;
      setCalView({ selectedDateStr: dateStr, calYear: cellYear, calMonth: cellMonth });
      renderCalendar();
      renderDayInspector();
      if ((dayScheduled.length > 0 || dayNote) && !shouldToggleClose) {
        openCalendarDayPopover(dateStr);
      } else {
        closeCalendarDayPopover();
      }
    });

    return cell;
  }

  function renderCalendar() {
    hideCalendarTooltip();

    const state = getState();
    const { calYear, calMonth, selectedDateStr } = getCalView();

    const isWeekView = state.calendarView === "week";
    const monthBtn = document.getElementById("btn-view-month");
    const weekBtn = document.getElementById("btn-view-week");
    monthBtn.classList.toggle("active", !isWeekView);
    monthBtn.setAttribute("aria-pressed", String(!isWeekView));
    weekBtn.classList.toggle("active", isWeekView);
    weekBtn.setAttribute("aria-pressed", String(isWeekView));

    const weekdaysHeaderEl = document.querySelector(".calendar-weekdays");
    if (weekdaysHeaderEl) {
      weekdaysHeaderEl.classList.toggle("hidden", isWeekView);
    }

    const gridEl = document.getElementById("calendar-grid");
    gridEl.classList.toggle("week-view", isWeekView);
    gridEl.innerHTML = "";

    const logsByDate = new Map();
    state.logs.forEach((log) => {
      if (!logsByDate.has(log.date)) logsByDate.set(log.date, []);
      logsByDate.get(log.date).push(log);
    });

    const scheduledTasksList = Array.isArray(state.scheduledTasks) ? state.scheduledTasks : [];
    const todayStr = getLogicalTodayStr();
    const titleEl = document.getElementById("calendar-period-title");
    const rerollSummaryEl = document.getElementById("calendar-reroll-summary");
    const starSummaryEl = document.getElementById("calendar-star-summary");
    const perfectWeekSummaryEl = document.getElementById("calendar-perfect-week-summary");
    const perfectWeekLabelEl = document.getElementById("cal-perfect-week-label");
    let periodRerollTotal = 0;
    let periodBronzeStars = 0;
    let periodSilverStars = 0;
    let periodGoldStars = 0;
    const {
      frozenDates,
      travelDates,
      travelBridgeDates,
      qualifyingSet,
      streakChainSet,
      streakDayNumByDate
    } = computeStreakAndFreezes();
    const perfectWeeksData = computePerfectWeeks();
    let isViewedWeekPerfect = false;
    let viewedMonthPerfectWeeks = 0;

    if (isWeekView) {
      const selectedObj = parseLocalDateStr(selectedDateStr);
      const mondayObj = getMondayOfWeek(selectedObj);
      const sundayObj = new Date(mondayObj.getFullYear(), mondayObj.getMonth(), mondayObj.getDate() + 6);
      const mondayStr = toLocalDateStr(mondayObj);
      isViewedWeekPerfect = perfectWeeksData.perfectWeekMondays.has(mondayStr);
      gridEl.classList.toggle("is-perfect-week-view", isViewedWeekPerfect);

      const startLabel = `${SHORT_MONTH_NAMES[mondayObj.getMonth()]} ${mondayObj.getDate()}`;
      const endLabel =
        mondayObj.getMonth() === sundayObj.getMonth()
          ? `${sundayObj.getDate()}, ${sundayObj.getFullYear()}`
          : `${SHORT_MONTH_NAMES[sundayObj.getMonth()]} ${sundayObj.getDate()}, ${sundayObj.getFullYear()}`;
      titleEl.textContent = `${startLabel} – ${endLabel}`;

      let weekRerollTotal = 0;

      for (let i = 0; i < 7; i++) {
        const cellDate = new Date(mondayObj.getFullYear(), mondayObj.getMonth(), mondayObj.getDate() + i);
        const dateStr = toLocalDateStr(cellDate);
        const dayLogs = logsByDate.get(dateStr) || [];
        const dayScheduled = scheduledTasksList.filter((t) => shouldShowTaskOnCalendar(t, dateStr));
        const dayRerolls = Number(state.rerollsByDate[dateStr]) || 0;
        const { hasGoldStar, hasSilverStar, hasBronzeStar } = getStarStatusForDate(
          state,
          dateStr,
          dayLogs.length > 0
        );
        if (hasGoldStar) periodGoldStars++;
        else if (hasSilverStar) periodSilverStars++;
        else if (hasBronzeStar) periodBronzeStars++;
        const isFrozen = frozenDates.has(dateStr);
        const isTravelDay = travelDates.has(dateStr);
        const isCatchUp = isCatchUpDate(state, dateStr);
        const isStreakDay = qualifyingSet.has(dateStr);
        const isChainNode = streakChainSet.has(dateStr);
        const chainPrev = isChainNode && i > 0 && streakChainSet.has(getAdjacentDateStr(dateStr, -1));
        const chainNext = isChainNode && i < 6 && streakChainSet.has(getAdjacentDateStr(dateStr, 1));
        const dayNote = (state.dailyNotesByDate && state.dailyNotesByDate[dateStr]) || "";
        const streakDayNum = streakDayNumByDate.get(dateStr) || 0;
        weekRerollTotal += dayRerolls;

        const isToday = dateStr === todayStr;
        const isSelected = dateStr === selectedDateStr;

        const row = document.createElement("div");
        row.dataset.dateStr = dateStr;
        row.className = [
          "week-day-row",
          dayLogs.length > 0 ? "has-logs" : "",
          isStreakDay ? "is-streak-day" : "",
          isViewedWeekPerfect ? "is-perfect-week" : "",
          isFrozen ? "is-frozen" : "",
          isTravelDay ? "is-travel" : "",
          chainPrev ? "chain-prev" : "",
          chainNext ? "chain-next" : "",
          isToday ? "is-today" : "",
          isSelected ? "is-selected" : ""
        ]
          .filter(Boolean)
          .join(" ");

        const formattedShortDate = `${SHORT_MONTH_NAMES[cellDate.getMonth()]} ${cellDate.getDate()}`;

        const badgesHtml = [
          isStreakDay && streakDayNum > 0 ? `<span class="cal-done-tag" title="Qualifying Streak Day #${streakDayNum}">🔥 Day ${streakDayNum}</span>` : "",
          isFrozen ? `<span class="cal-freeze-tag" title="Streak Freeze automatically used on ${dateStr}">${ICON_SNOWFLAKE_SVG}<span>Freeze</span></span>` : "",
          isTravelDay ? `<span class="cal-travel-tag" title="Travel Mode active on ${dateStr} — streak paused &amp; protected">✈️ Travel</span>` : "",
          isCatchUp ? `<span class="cal-catchup-tag" title="Daily Tasks marked done via next-day catch-up on ${dateStr}">⏳ Catch-up</span>` : "",
          hasGoldStar ? `<span class="cal-star-tag" title="Gold Star: All Daily Tasks + Scheduled Tasks + Activity completed on ${dateStr}${isTravelDay ? " (Travel Mode — not added to streak)" : ""}">★</span>` : "",
          hasSilverStar ? `<span class="cal-star-tag is-silver" title="Silver Star: All Daily & Scheduled Tasks completed on ${dateStr} (no activities logged)">★</span>` : "",
          hasBronzeStar ? `<span class="cal-star-tag is-bronze" title="Bronze Star: Daily Tasks completed on ${dateStr} (scheduled tasks incomplete)">★</span>` : "",
          dayRerolls > 0 ? `<span class="cal-reroll-tag" title="${dayRerolls} re-roll${dayRerolls === 1 ? "" : "s"}">🎲 ${dayRerolls}</span>` : ""
        ]
          .filter(Boolean)
          .join("");

        row.innerHTML = `
          <div class="week-day-main">
            <div class="week-day-left">
              ${badgesHtml ? `<div class="week-day-badges">${badgesHtml}</div>` : ""}
              <div class="week-day-name">
                <span>${WEEKDAY_NAMES[i]}</span>
                ${isToday ? `<span class="week-today-pill">Today</span>` : ""}
              </div>
              <div class="week-day-date">${formattedShortDate}</div>
            </div>
            <div class="week-day-middle">
              ${
                dayScheduled.length > 0
                  ? dayScheduled
                      .map((t) => {
                        const isDone = isScheduledTaskDoneOnCalendarDate(t, dateStr);
                        const isOverdue = t.type === "once" && dateStr < todayStr && !isDone;
                        const chipColor = isDone
                          ? "var(--success)"
                          : isOverdue
                            ? "var(--danger)"
                            : t.type === "repeat"
                              ? "var(--accent-secondary, var(--accent-primary))"
                              : "var(--accent-primary)";
                        return `<span class="week-activity-chip ${isDone ? "is-done" : ""} ${isOverdue ? "is-overdue" : ""}" style="border-left-color: ${chipColor}">${isDone ? "✓ " : ""}${escapeHtml(t.title)}</span>`;
                      })
                      .join("")
                  : isFrozen
                    ? `<span class="week-empty-label">❄️ Streak protected by Streak Freeze</span>`
                    : isTravelDay
                      ? `<span class="week-empty-label">✈️ Travel Mode — streak paused &amp; protected</span>`
                      : `<span class="week-empty-label">No scheduled tasks</span>`
              }
              ${dayNote ? `<div class="week-day-note"><span aria-hidden="true">📝</span> <span>${escapeHtml(dayNote)}</span></div>` : ""}
            </div>
          </div>
        `;

        row.addEventListener("click", (e) => {
          e._keepCalendarPopover = true;
          const shouldToggleClose = openCalendarPopoverDate === dateStr;
          setCalView({
            selectedDateStr: dateStr,
            calYear: cellDate.getFullYear(),
            calMonth: cellDate.getMonth()
          });
          renderCalendar();
          renderDayInspector();
          if ((dayScheduled.length > 0 || dayNote) && !shouldToggleClose) {
            openCalendarDayPopover(dateStr);
          } else {
            closeCalendarDayPopover();
          }
        });

        gridEl.appendChild(row);
      }

      periodRerollTotal = weekRerollTotal;
    } else {
      gridEl.classList.remove("is-perfect-week-view");
      viewedMonthPerfectWeeks = countPerfectWeeksInMonth(perfectWeeksData, calYear, calMonth);
      titleEl.textContent = `${MONTH_NAMES[calMonth]} ${calYear}`;

      const firstDayObj = new Date(calYear, calMonth, 1);
      const startOffset = (firstDayObj.getDay() + 6) % 7;
      const daysInMonth = new Date(calYear, calMonth + 1, 0).getDate();
      const daysInPrevMonth = new Date(calYear, calMonth, 0).getDate();
      const totalCells = Math.ceil((startOffset + daysInMonth) / 7) * 7;

      let monthRerollTotal = 0;
      const monthPrefix = `${calYear}-${String(calMonth + 1).padStart(2, "0")}`;
      Object.entries(state.rerollsByDate).forEach(([dStr, count]) => {
        if (dStr.startsWith(monthPrefix)) {
          monthRerollTotal += Number(count) || 0;
        }
      });

      let monthGoldStars = 0;
      let monthSilverStars = 0;
      let monthBronzeStars = 0;

      for (let i = 0; i < totalCells; i++) {
        let cellYear = calYear;
        let cellMonth = calMonth;
        let dayNum = i - startOffset + 1;
        let isOtherMonth = false;

        if (dayNum < 1) {
          isOtherMonth = true;
          cellMonth = calMonth - 1;
          if (cellMonth < 0) {
            cellMonth = 11;
            cellYear--;
          }
          dayNum = daysInPrevMonth + dayNum;
        } else if (dayNum > daysInMonth) {
          isOtherMonth = true;
          cellMonth = calMonth + 1;
          if (cellMonth > 11) {
            cellMonth = 0;
            cellYear++;
          }
          dayNum = dayNum - daysInMonth;
        }

        const dateStr = `${cellYear}-${String(cellMonth + 1).padStart(2, "0")}-${String(dayNum).padStart(2, "0")}`;
        const dayLogs = logsByDate.get(dateStr) || [];
        const dayScheduled = scheduledTasksList.filter((t) => shouldShowTaskOnCalendar(t, dateStr));
        const dayRerolls = Number(state.rerollsByDate[dateStr]) || 0;
        const { hasGoldStar, hasSilverStar, hasBronzeStar } = getStarStatusForDate(
          state,
          dateStr,
          dayLogs.length > 0
        );
        if (!isOtherMonth) {
          if (hasGoldStar) monthGoldStars++;
          else if (hasSilverStar) monthSilverStars++;
          else if (hasBronzeStar) monthBronzeStars++;
        }
        const isFrozen = frozenDates.has(dateStr);
        const isTravelDay = travelDates.has(dateStr);
        const isCatchUp = isCatchUpDate(state, dateStr);
        const isStreakDay = qualifyingSet.has(dateStr);
        const isPerfectWeekDay = perfectWeeksData.perfectWeekDates.has(dateStr);
        const isChainNode = streakChainSet.has(dateStr);
        const colIndex = i % 7;
        const isPerfectWeekSunday = isPerfectWeekDay && colIndex === 6;
        const isPerfectWeekStart = isPerfectWeekDay && colIndex === 0;
        const isPerfectWeekEnd = isPerfectWeekDay && colIndex === 6;
        const prevDateStr = getAdjacentDateStr(dateStr, -1);
        const nextDateStr = getAdjacentDateStr(dateStr, 1);
        const chainLeft = isChainNode && colIndex > 0 && streakChainSet.has(prevDateStr);
        const chainRight = isChainNode && colIndex < 6 && streakChainSet.has(nextDateStr);
        const chainLeftIsFrozen = chainLeft && (isFrozen || frozenDates.has(prevDateStr));
        const chainRightIsFrozen = chainRight && (isFrozen || frozenDates.has(nextDateStr));
        const chainLeftIsTravel =
          chainLeft && !chainLeftIsFrozen && (travelBridgeDates.has(dateStr) || travelBridgeDates.has(prevDateStr));
        const chainRightIsTravel =
          chainRight && !chainRightIsFrozen && (travelBridgeDates.has(dateStr) || travelBridgeDates.has(nextDateStr));
        const dayNote = (state.dailyNotesByDate && state.dailyNotesByDate[dateStr]) || "";
        const streakDayNum = streakDayNumByDate.get(dateStr) || 0;

        const cell = createMonthlyDayCell({
          dayNum,
          dateStr,
          todayStr,
          dayLogs,
          dayScheduled,
          dayRerolls,
          hasGoldStar,
          hasSilverStar,
          hasBronzeStar,
          isFrozen,
          isTravelDay,
          isCatchUp,
          isPerfectWeekDay,
          isPerfectWeekSunday,
          isPerfectWeekStart,
          isPerfectWeekEnd,
          isStreakDay,
          chainLeft,
          chainRight,
          chainLeftIsFrozen,
          chainRightIsFrozen,
          chainLeftIsTravel,
          chainRightIsTravel,
          dayNote,
          streakDayNum,
          isOtherMonth,
          isToday: dateStr === todayStr,
          isSelected: dateStr === selectedDateStr,
          maxPills: 2,
          cellYear,
          cellMonth
        });
        gridEl.appendChild(cell);
      }

      periodRerollTotal = monthRerollTotal;
      periodBronzeStars = monthBronzeStars;
      periodSilverStars = monthSilverStars;
      periodGoldStars = monthGoldStars;
    }

    if (rerollSummaryEl) {
      rerollSummaryEl.textContent = `🎲 ${periodRerollTotal}`;
      rerollSummaryEl.classList.toggle("badge-reroll", periodRerollTotal > 0);
      rerollSummaryEl.classList.toggle("hidden", periodRerollTotal === 0);
    }

    if (starSummaryEl) {
      starSummaryEl.classList.remove("hidden");
      starSummaryEl.title = isWeekView
        ? "Stars earned this week (Bronze / Silver / Gold)"
        : "Stars earned this month (Bronze / Silver / Gold)";
    }

    const bronzeCountEl = document.getElementById("cal-month-bronze-count");
    const silverCountEl = document.getElementById("cal-month-silver-count");
    const goldCountEl = document.getElementById("cal-month-gold-count");
    if (bronzeCountEl) bronzeCountEl.textContent = String(periodBronzeStars);
    if (silverCountEl) silverCountEl.textContent = String(periodSilverStars);
    if (goldCountEl) goldCountEl.textContent = String(periodGoldStars);

    if (perfectWeekSummaryEl && perfectWeekLabelEl) {
      if (isWeekView) {
        perfectWeekSummaryEl.classList.toggle("hidden", !isViewedWeekPerfect);
        perfectWeekLabelEl.textContent = "Perfect Week";
        perfectWeekSummaryEl.title =
          "Perfect Week! All 7 days Mon–Sun earned a clean Gold Star (no freezes, travel, or catch-up).";
      } else {
        perfectWeekSummaryEl.classList.toggle("hidden", viewedMonthPerfectWeeks === 0);
        perfectWeekLabelEl.textContent = String(viewedMonthPerfectWeeks);
        perfectWeekSummaryEl.title = `${viewedMonthPerfectWeeks} Perfect Week${viewedMonthPerfectWeeks === 1 ? "" : "s"} completed in ${MONTH_NAMES[calMonth]} ${calYear} (counted by Sunday)`;
      }
    }
  }

  function renderDayInspector() {
    const state = getState();
    const { selectedDateStr } = getCalView();

    const todayStr = getLogicalTodayStr();
    const isToday = selectedDateStr === todayStr;
    const isFutureDate = selectedDateStr > todayStr;
    const dateTitleEl = document.getElementById("inspector-date-title");
    const dateLabelReadable = isToday ? `Today (${selectedDateStr})` : selectedDateStr;
    dateTitleEl.textContent = dateLabelReadable;

    const toggleQuickLogBtn = document.getElementById("btn-toggle-quick-log");
    const addScheduledForDateBtn = document.getElementById("btn-add-scheduled-for-date");
    const quickLogDrawerEl = document.getElementById("quick-log-drawer");
    if (toggleQuickLogBtn) toggleQuickLogBtn.classList.toggle("hidden", !isToday);
    if (addScheduledForDateBtn) addScheduledForDateBtn.classList.toggle("hidden", !isFutureDate);
    if (!isToday && quickLogDrawerEl) quickLogDrawerEl.classList.add("hidden");

    const quickLogDateLabel = document.getElementById("quick-log-date-label");
    if (quickLogDateLabel) {
      quickLogDateLabel.textContent = isToday ? "Today" : selectedDateStr;
    }

    const dayLogs = state.logs.filter((l) => l.date === selectedDateStr);
    const completedScheduledForDate = (Array.isArray(state.scheduledTasks) ? state.scheduledTasks : [])
      .filter((t) => shouldShowTaskOnCalendar(t, selectedDateStr) && isScheduledTaskDoneOnCalendarDate(t, selectedDateStr))
      .map((t) => {
        const doneInDate =
          (t.completedAtByDate &&
            (t.completedAtByDate[selectedDateStr] ||
              (t.type === "once" ? Object.values(t.completedAtByDate).find(Boolean) : ""))) ||
          (t.type === "once" && t.completedDates
            ? Object.keys(t.completedDates).find((d) => t.completedDates[d])
            : "") ||
          selectedDateStr;
        return { task: t, doneInDate };
      });
    const dayRerolls = Number(state.rerollsByDate[selectedDateStr]) || 0;
    const { hasGoldStar, hasSilverStar, hasBronzeStar } = getStarStatusForDate(
      state,
      selectedDateStr,
      dayLogs.length > 0
    );

    // Completed badge: green when > 0, neutral when 0
    const totalCompletedCount = dayLogs.length + completedScheduledForDate.length;
    const countBadgeEl = document.getElementById("inspector-count-badge");
    countBadgeEl.textContent =
      totalCompletedCount > 0 ? `✓ ${totalCompletedCount} completed` : "0 completed";
    countBadgeEl.classList.toggle("badge-success", totalCompletedCount > 0);

    // Re-roll badge: shown with amber highlight when > 0, hidden when 0
    const rerollBadgeEl = document.getElementById("inspector-reroll-badge");
    if (rerollBadgeEl) {
      rerollBadgeEl.textContent = `🎲 ${dayRerolls}`;
      rerollBadgeEl.classList.toggle("badge-reroll", dayRerolls > 0);
      rerollBadgeEl.classList.toggle("hidden", dayRerolls === 0);
    }

    // Star badge (Gold if Daily + Scheduled + Activity, Silver if Daily + Scheduled, Bronze if only Daily)
    const starBadgeEl = document.getElementById("inspector-star-badge");
    if (starBadgeEl) {
      starBadgeEl.classList.toggle("hidden", !hasGoldStar && !hasSilverStar && !hasBronzeStar);
      starBadgeEl.classList.toggle("badge-star", hasGoldStar);
      starBadgeEl.classList.toggle("badge-star-silver", hasSilverStar);
      starBadgeEl.classList.toggle("badge-star-bronze", hasBronzeStar);
      if (hasGoldStar) {
        starBadgeEl.textContent = "★ Gold Star";
        starBadgeEl.title = "All Daily Tasks, Scheduled Tasks + at least 1 Activity were completed on this date!";
      } else if (hasSilverStar) {
        starBadgeEl.textContent = "★ Silver Star";
        starBadgeEl.title = "All Daily Tasks & Scheduled Tasks were completed on this date (no activities logged).";
      } else if (hasBronzeStar) {
        starBadgeEl.textContent = "★ Bronze Star";
        starBadgeEl.title = "All Daily Tasks were completed, but To-Do & Schedule tasks for this date were incomplete.";
      }
    }

    // Freeze badge if a Streak Freeze was automatically consumed on this date
    const { frozenDates, travelDates } = computeStreakAndFreezes();
    const isFrozen = frozenDates.has(selectedDateStr);
    const freezeBadgeEl = document.getElementById("inspector-freeze-badge");
    if (freezeBadgeEl) {
      freezeBadgeEl.classList.toggle("hidden", !isFrozen);
    }

    // Travel Mode badge if Travel Mode was active on this date
    const isTravelDay = travelDates.has(selectedDateStr);
    const travelBadgeEl = document.getElementById("inspector-travel-badge");
    if (travelBadgeEl) {
      travelBadgeEl.classList.toggle("hidden", !isTravelDay);
    }

    // Yesterday Catch-Up badge if Daily Tasks were marked done via next-day catch-up
    const isCatchUp = isCatchUpDate(state, selectedDateStr);
    const catchUpBadgeEl = document.getElementById("inspector-catchup-badge");
    if (catchUpBadgeEl) {
      catchUpBadgeEl.classList.toggle("hidden", !isCatchUp);
    }

    // Daily Note / Highlight input for the selected date
    if (!state.dailyNotesByDate || typeof state.dailyNotesByDate !== "object") {
      state.dailyNotesByDate = {};
    }
    const currentNote = state.dailyNotesByDate[selectedDateStr] || "";
    const noteInputEl = document.getElementById("input-daily-note");
    const clearNoteBtnEl = document.getElementById("btn-clear-daily-note");
    if (noteInputEl && document.activeElement !== noteInputEl) {
      noteInputEl.value = currentNote;
    }
    if (clearNoteBtnEl) {
      clearNoteBtnEl.classList.toggle("hidden", !currentNote);
    }

    const listEl = document.getElementById("day-log-list");
    listEl.innerHTML = "";

    if (dayLogs.length === 0 && completedScheduledForDate.length === 0) {
      listEl.innerHTML = isFutureDate
        ? `<li class="empty-state">No completed activities or tasks for this future date yet. Click <strong>+ Schedule Task</strong> above to add one!</li>`
        : isToday
          ? `<li class="empty-state">No completed activities logged on this date yet. Click <strong>+ Log Activity</strong> above to add one!</li>`
          : `<li class="empty-state">No completed activities logged on this date.</li>`;
    } else {
      completedScheduledForDate.forEach(({ task, doneInDate }) => {
        const li = document.createElement("li");
        li.className = "day-log-item is-scheduled-log";
        const doneInNoteHtml =
          doneInDate && doneInDate !== selectedDateStr
            ? ` <span class="day-log-done-in-note">done in ${escapeHtml(doneInDate)}</span>`
            : "";

        const scheduleMetaLabel =
          task.type === "repeat" ? formatScheduledTaskMeta(task, todayStr).label : "Scheduled";

        li.innerHTML = `
          <div class="day-log-left">
            <span class="color-dot" style="background-color: var(--success)"></span>
            <div>
              <div><strong>${escapeHtml(task.title)}</strong>${doneInNoteHtml}</div>
              <div class="day-log-meta">To-Do &amp; Schedule • ${escapeHtml(scheduleMetaLabel)}</div>
            </div>
          </div>
          <button type="button" class="btn-icon danger" title="Unmark scheduled task">${ICON_TRASH_SVG}</button>
        `;

        li.querySelector("button").addEventListener("click", () => {
          if (task.type === "once") {
            const prevDates = Object.keys(task.completedDates || {});
            recordDeletedIds(...prevDates.map((d) => `sched_done_${task.id}_${d}`));
            task.completedDates = {};
            task.completedAtByDate = {};
          } else {
            recordDeletedIds(`sched_done_${task.id}_${selectedDateStr}`);
            if (task.completedDates) delete task.completedDates[selectedDateStr];
            if (task.completedAtByDate) delete task.completedAtByDate[selectedDateStr];
          }
          evaluateTodayDailyStar(false);
          saveState();
          renderAll();
        });

        listEl.appendChild(li);
      });

      dayLogs.forEach((log) => {
        const li = document.createElement("li");
        li.className = "day-log-item";
        const timeLabel = log.timestamp
          ? new Date(log.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
          : "";

        li.innerHTML = `
          <div class="day-log-left">
            <span class="color-dot" style="background-color: ${getListColor(log.listId, log.color || PALETTE[0])}"></span>
            <div>
              <div><strong>${escapeHtml(log.itemTitle)}</strong></div>
              <div class="day-log-meta">${escapeHtml(log.listName || "Custom")} ${timeLabel ? `• ${timeLabel}` : ""}</div>
            </div>
          </div>
          <button type="button" class="btn-icon danger" title="Remove log entry">${ICON_TRASH_SVG}</button>
        `;

        li.querySelector("button").addEventListener("click", () => {
          const currentState = getState();
          const logSnapshot = { ...log };
          recordDeletedIds(log.id);
          currentState.logs = currentState.logs.filter((l) => l.id !== log.id);

          let unmarkedDailyTaskId = null;
          let recheckedItemId = null;
          if (log.date === todayStr) {
            const hasRemainingTodayLog = currentState.logs.some(
              (l) => l.date === todayStr && l.itemId === log.itemId
            );
            if (!hasRemainingTodayLog) {
              const linkedDailyTask = findDailyTaskForActivity({ id: log.itemId }, currentState);
              if (linkedDailyTask && linkedDailyTask.doneToday) {
                linkedDailyTask.doneToday = false;
                unmarkedDailyTaskId = linkedDailyTask.id;
              }
              currentState.lists.forEach((l) => {
                (l.items || []).forEach((it) => {
                  if (it.id === log.itemId && !it.checked) {
                    it.checked = true;
                    recheckedItemId = it.id;
                  }
                });
              });
            }
            evaluateTodayDailyStar(false);
          }

          saveState();
          renderAll();
          showToast(`Removed "${log.itemTitle}" from ${log.date}`, {
            actionLabel: "Undo",
            onAction: () => {
              const liveState = getState();
              clearDeletedIds(logSnapshot.id);
              if (!liveState.logs.some((l) => l.id === logSnapshot.id)) {
                liveState.logs.push(logSnapshot);
              }
              if (unmarkedDailyTaskId) {
                const taskToRestore = liveState.dailyTasks.find((t) => t.id === unmarkedDailyTaskId);
                if (taskToRestore) taskToRestore.doneToday = true;
              }
              if (recheckedItemId && logSnapshot.date === getLogicalTodayStr()) {
                liveState.lists.forEach((l) => {
                  (l.items || []).forEach((it) => {
                    if (it.id === recheckedItemId) it.checked = false;
                  });
                });
              }
              if (logSnapshot.date === getLogicalTodayStr()) {
                evaluateTodayDailyStar(false);
              }
              saveState();
              renderAll();
            }
          });
        });

        listEl.appendChild(li);
      });
    }

    // Render Quick-Log Drawer Filter Tabs & One-Click Activity Chips
    const filterTabsEl = document.getElementById("quick-log-filter-tabs");
    const chipsEl = document.getElementById("quick-log-chips");
    filterTabsEl.innerHTML = "";
    chipsEl.innerHTML = "";

    if (
      quickLogFilterListId !== "ALL" &&
      !state.lists.some((l) => l.id === quickLogFilterListId)
    ) {
      quickLogFilterListId = "ALL";
    }

    const allBtn = document.createElement("button");
    allBtn.type = "button";
    allBtn.className = `quick-log-filter-btn ${quickLogFilterListId === "ALL" ? "active" : ""}`;
    allBtn.textContent = "All Lists";
    allBtn.addEventListener("click", () => {
      quickLogFilterListId = "ALL";
      renderDayInspector();
    });
    filterTabsEl.appendChild(allBtn);

    state.lists.forEach((list) => {
      const tabBtn = document.createElement("button");
      tabBtn.type = "button";
      tabBtn.className = `quick-log-filter-btn ${quickLogFilterListId === list.id ? "active" : ""}`;
      tabBtn.textContent = list.name;
      tabBtn.addEventListener("click", () => {
        quickLogFilterListId = list.id;
        renderDayInspector();
      });
      filterTabsEl.appendChild(tabBtn);
    });

    const targetLists =
      quickLogFilterListId === "ALL"
        ? state.lists
        : state.lists.filter((l) => l.id === quickLogFilterListId);

    let chipCount = 0;
    targetLists.forEach((list) => {
      const listColor = sanitizeHexColor(list.color, PALETTE[0]);
      list.items.forEach((item) => {
        chipCount++;
        const chip = document.createElement("button");
        chip.type = "button";
        chip.className = "quick-log-chip";
        chip.title = `Log "${item.title}" (${list.name}) to ${selectedDateStr}`;
        chip.innerHTML = `
          <span class="color-dot" style="background-color: ${listColor}"></span>
          <span>${escapeHtml(item.title)}</span>
          <span class="quick-log-chip-plus">+</span>
        `;
        chip.addEventListener("click", () => {
          if (selectedDateStr !== getLogicalTodayStr()) return;
          logActivityCompletion(item, list, selectedDateStr, chip);
        });
        chipsEl.appendChild(chip);
      });
    });

    if (chipCount === 0) {
      chipsEl.innerHTML = `<span class="text-muted small">No activities in this list.</span>`;
    }
  }

  function bindCalendarEvents() {
    // Delegated Calendar Hover Tooltips
    const calGridEl = document.getElementById("calendar-grid");
    if (calGridEl) {
      let activeTooltipEl = null;
      calGridEl.addEventListener("mouseover", (e) => {
        const target = e.target.closest("[data-has-tooltip]");
        if (target === activeTooltipEl) return;
        activeTooltipEl = target;
        if (target && target._tooltipHtml) {
          showCalendarTooltip(target._tooltipHtml, e);
        } else {
          hideCalendarTooltip();
        }
      });
      calGridEl.addEventListener("mousemove", (e) => {
        if (activeTooltipEl) {
          positionCalendarTooltip(e);
        }
      });
      calGridEl.addEventListener("mouseout", (e) => {
        if (!activeTooltipEl) return;
        const related = e.relatedTarget;
        if (!related || !activeTooltipEl.contains(related)) {
          activeTooltipEl = null;
          hideCalendarTooltip();
        }
      });
    }

    // Calendar Day Popover (complete/unmark scheduled tasks & edit/delete notes directly from calendar)
    const calDayPopoverEl = document.getElementById("cal-day-popover");
    if (calDayPopoverEl) {
      calDayPopoverEl.addEventListener("click", (e) => {
        if (e.target.closest(".cal-popover-close-btn")) {
          closeCalendarDayPopover();
          return;
        }
        e._keepCalendarPopover = true;

        if (e.target.closest(".cal-popover-edit-note-btn")) {
          const dateStr = calDayPopoverEl.dataset.dateStr;
          if (!dateStr) return;
          const state = getState();
          const currentNote = (state.dailyNotesByDate && state.dailyNotesByDate[dateStr]) || "";
          openInputModal({
            title: "Edit Note",
            label: `Note for ${dateStr}`,
            initialValue: currentNote,
            placeholder: "Add a daily highlight or note...",
            maxLength: 120,
            onSave: (newNote) => {
              const liveState = getState();
              if (!liveState.dailyNotesByDate || typeof liveState.dailyNotesByDate !== "object") {
                liveState.dailyNotesByDate = {};
              }
              liveState.dailyNotesByDate[dateStr] = newNote;
              clearDeletedIds(`note_${dateStr}`);
              saveState();
              renderCalendar();
              renderDayInspector();
              openCalendarDayPopover(dateStr);
              showToast(`📝 Updated note for ${dateStr}`);
            }
          });
          return;
        }

        if (e.target.closest(".cal-popover-delete-note-btn")) {
          const dateStr = calDayPopoverEl.dataset.dateStr;
          if (!dateStr) return;
          openConfirmModal(
            "Delete Note",
            `Are you sure you want to delete the note for ${dateStr}?`,
            () => {
              const liveState = getState();
              if (liveState.dailyNotesByDate && liveState.dailyNotesByDate[dateStr]) {
                delete liveState.dailyNotesByDate[dateStr];
                recordDeletedIds(`note_${dateStr}`);
                saveState();
                renderCalendar();
                renderDayInspector();
                openCalendarDayPopover(dateStr);
                showToast(`Deleted note for ${dateStr}`);
              }
            }
          );
          return;
        }

        const toggleBtn = e.target.closest(".cal-popover-toggle-btn");
        if (!toggleBtn) return;
        const itemEl = toggleBtn.closest(".cal-popover-item");
        const dateStr = calDayPopoverEl.dataset.dateStr;
        if (!itemEl || !dateStr) return;

        const state = getState();
        const tasks = Array.isArray(state.scheduledTasks) ? state.scheduledTasks : [];
        const task = tasks.find((t) => t.id === itemEl.dataset.schedId);
        if (!task) return;

        const prevStats = getStatsSnapshot();
        const currentToday = getLogicalTodayStr();
        const wasPerfectBefore =
          dateStr === currentToday &&
          typeof isTodayPerfectWeekSunday === "function" &&
          isTodayPerfectWeekSunday();
        if (!task.completedDates || typeof task.completedDates !== "object") {
          task.completedDates = {};
        }
        if (!task.completedAtByDate || typeof task.completedAtByDate !== "object") {
          task.completedAtByDate = {};
        }
        const currentlyDone = isScheduledTaskDoneOnCalendarDate(task, dateStr);
        let markedDoneNow = false;
        if (currentlyDone) {
          if (task.type === "once") {
            const prevDates = Object.keys(task.completedDates || {});
            recordDeletedIds(...prevDates.map((d) => `sched_done_${task.id}_${d}`));
            task.completedDates = {};
            task.completedAtByDate = {};
          } else {
            recordDeletedIds(`sched_done_${task.id}_${dateStr}`);
            delete task.completedDates[dateStr];
            delete task.completedAtByDate[dateStr];
          }
        } else {
          clearDeletedIds(`sched_done_${task.id}_${dateStr}`);
          task.completedDates[dateStr] = true;
          task.completedAtByDate[dateStr] = currentToday;
          markedDoneNow = true;
          spawnConfettiBurst(toggleBtn, "#eab308");
        }

        evaluateTodayDailyStar(false);
        saveState();
        if (markedDoneNow) {
          trackAnalyticsEvent("todo_completed", {
            is_scheduled_ahead: dateStr > getLogicalTodayStr()
          });
        }
        renderAll();
        animateStatBumps(prevStats);
        if (dateStr === currentToday && markedDoneNow && typeof announcePerfectWeekIfEarned === "function") {
          announcePerfectWeekIfEarned(wasPerfectBefore, toggleBtn);
        }
        openCalendarDayPopover(dateStr);
      });
    }
  }

  return {
    showCalendarTooltip,
    positionCalendarTooltip,
    hideCalendarTooltip,
    openCalendarDayPopover,
    closeCalendarDayPopover,
    getOpenCalendarPopoverDate,
    renderCalendar,
    renderDayInspector,
    bindCalendarEvents
  };
}
