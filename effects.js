/**
 * DecideForMe — Visual Effects, Confetti, Celebrations & Stat Pill Bumps
 */

import { PALETTE, PROCRASTINATION_LIST_COLOR } from "./defaults.js";

let winnerAuraTimer = null;
let lotteryJackpotTimer = null;

export function prefersReducedMotion() {
  return Boolean(
    window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/**
 * Pulses the Hero Decision Card with the chosen list's color when a winner is locked in.
 */
export function triggerWinnerAura(listColor) {
  if (prefersReducedMotion()) return;
  const cardEl = document.getElementById("decision-card");
  if (!cardEl) return;

  if (winnerAuraTimer) {
    clearTimeout(winnerAuraTimer);
    winnerAuraTimer = null;
  }

  if (listColor) {
    cardEl.style.setProperty("--hero-list-color", listColor);
  }
  cardEl.classList.remove("winner-aura-pulse");
  void cardEl.offsetWidth;
  cardEl.classList.add("winner-aura-pulse");

  winnerAuraTimer = setTimeout(() => {
    cardEl.classList.remove("winner-aura-pulse");
    winnerAuraTimer = null;
  }, 1650);
}

/**
 * Spawns a lightweight DOM confetti / particle burst from the given trigger element.
 */
export function spawnConfettiBurst(originEl, listColor, theme = "dark") {
  if (prefersReducedMotion()) return;

  const targetEl =
    originEl ||
    document.getElementById("btn-complete-chosen") ||
    document.getElementById("decision-card");
  let cx = window.innerWidth / 2;
  let cy = window.innerHeight / 3;
  if (targetEl && typeof targetEl.getBoundingClientRect === "function") {
    const rect = targetEl.getBoundingClientRect();
    if (rect.width > 0 || rect.height > 0) {
      cx = rect.left + rect.width / 2;
      cy = rect.top + rect.height / 2;
    }
  }

  const astro = theme === "astrology";
  const tarot = theme === "tarot";
  const win95 = theme === "win95";
  const christmas = theme === "christmas";
  const colors = astro
    ? [
        "#f5c451", // Celestial gold
        "#c084fc", // Nebula violet
        "#e879f9", // Astral magenta
        "#67e8f9", // Starlight cyan
        "#fde047", // Sunburst yellow
        listColor || PALETTE[0]
      ]
    : tarot
      ? [
          "#d4a24c", // Antique tarot gold
          "#e11d48", // Velvet crimson
          "#f9f1e6", // Parchment ivory
          "#b8862d", // Burnished bronze
          "#1a8f6a", // Deep emerald
          listColor || PALETTE[0]
        ]
      : win95
        ? [
            "#000080", // Win95 Navy
            "#008080", // Win95 Teal
            "#ff0000", // VGA Red
            "#ffff00", // VGA Yellow
            "#00ff00", // VGA Lime
            listColor || PALETTE[0]
          ]
        : christmas
          ? [
              "#b91c2b", // Candy-cane crimson
              "#166534", // Holly green
              "#dc2626", // Bright berry red
              "#d99b1c", // Vintage brass gold
              "#fdf6ea", // Peppermint cream
              listColor || PALETTE[0]
            ]
          : [
              listColor || PALETTE[0],
              "#10b981", // --success
              "#eab308", // --star-gold
              "#6366f1", // --accent-primary
              "#38bdf8", // --freeze-cyan
              "#f43f5e"
            ];

  const layer = document.createElement("div");
  layer.className = "confetti-burst-layer";
  layer.setAttribute("aria-hidden", "true");

  const particleCount = 24;
  for (let i = 0; i < particleCount; i++) {
    const piece = document.createElement("span");
    piece.className = "confetti-piece";

    const angle = (Math.PI * 2 * i) / particleCount + (Math.random() - 0.5) * 0.35;
    const distance = 48 + Math.random() * 78;
    const dx = Math.round(Math.cos(angle) * distance);
    const dy = Math.round(Math.sin(angle) * distance - 18);
    const rot = Math.round((Math.random() - 0.5) * 520);
    const isCircle = i % 3 === 0;
    const isStarGlyph = (astro || tarot || christmas) && i % 2 === 0;
    const w = isCircle ? 7 : 6 + Math.round(Math.random() * 5);
    const h = isCircle ? 7 : 4 + Math.round(Math.random() * 4);
    const dur = 1050 + Math.round(Math.random() * 400);
    const delay = Math.round(Math.random() * 90);
    const color = colors[i % colors.length];

    if (isStarGlyph) {
      piece.classList.add("is-star-glyph");
      if (tarot) {
        const tarotGlyphs = ["♦", "♠", "✦"];
        piece.textContent = tarotGlyphs[(i / 2) % tarotGlyphs.length];
      } else if (christmas) {
        const christmasGlyphs = ["❄", "✦", "★"];
        piece.textContent = christmasGlyphs[(i / 2) % christmasGlyphs.length];
      } else {
        piece.textContent = i % 4 === 0 ? "✦" : "★";
      }
      piece.style.setProperty("--glyph-size", `${11 + (i % 5)}px`);
    }

    piece.style.setProperty("--x", `${cx}px`);
    piece.style.setProperty("--y", `${cy}px`);
    piece.style.setProperty("--dx", `${dx}px`);
    piece.style.setProperty("--dy", `${dy}px`);
    piece.style.setProperty("--rot", `${rot}deg`);
    piece.style.setProperty("--w", `${w}px`);
    piece.style.setProperty("--h", `${h}px`);
    piece.style.setProperty("--r", isCircle ? "50%" : "2px");
    piece.style.setProperty("--c", color);
    piece.style.setProperty("--dur", `${dur}ms`);
    piece.style.setProperty("--delay", `${delay}ms`);

    layer.appendChild(piece);
  }

  document.body.appendChild(layer);
  setTimeout(() => {
    layer.remove();
  }, 1600);
}

export function triggerBigProcrastinationCelebration(originEl) {
  if (prefersReducedMotion()) return;

  const procrastCard = document.getElementById("procrastination-card");
  const decisionCard = document.getElementById("decision-card");
  [procrastCard, decisionCard].forEach((el) => {
    if (!el) return;
    el.classList.remove("is-big-celebration");
    void el.offsetWidth;
    el.classList.add("is-big-celebration");
    setTimeout(() => el.classList.remove("is-big-celebration"), 1250);
  });

  // Multi-wave high-count confetti bursts across origin & center screen
  const waveOffsets = [
    { delay: 0, count: 52, spread: 190, el: originEl },
    { delay: 160, count: 44, spread: 230, el: procrastCard || originEl },
    { delay: 320, count: 40, spread: 210, el: decisionCard || originEl }
  ];

  const colors = [
    PROCRASTINATION_LIST_COLOR,
    "#eab308",
    "#10b981",
    "#6366f1",
    "#ec4899",
    "#38bdf8"
  ];

  waveOffsets.forEach(({ delay, count, spread, el }) => {
    setTimeout(() => {
      let cx = window.innerWidth / 2;
      let cy = window.innerHeight / 2.4;
      if (el && typeof el.getBoundingClientRect === "function") {
        const rect = el.getBoundingClientRect();
        if (rect.width > 0 || rect.height > 0) {
          cx = rect.left + rect.width / 2;
          cy = rect.top + rect.height / 2;
        }
      }

      const layer = document.createElement("div");
      layer.className = "confetti-burst-layer";
      layer.setAttribute("aria-hidden", "true");

      for (let i = 0; i < count; i++) {
        const piece = document.createElement("span");
        piece.className = "confetti-piece";
        const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.45;
        const distance = 70 + Math.random() * spread;
        const dx = Math.round(Math.cos(angle) * distance);
        const dy = Math.round(Math.sin(angle) * distance - 30);
        const rot = Math.round((Math.random() - 0.5) * 760);
        const isCircle = i % 3 === 0;
        const w = isCircle ? 9 : 8 + Math.round(Math.random() * 6);
        const h = isCircle ? 9 : 5 + Math.round(Math.random() * 5);
        const dur = 1250 + Math.round(Math.random() * 500);
        const pDelay = Math.round(Math.random() * 100);

        piece.style.setProperty("--x", `${cx}px`);
        piece.style.setProperty("--y", `${cy}px`);
        piece.style.setProperty("--dx", `${dx}px`);
        piece.style.setProperty("--dy", `${dy}px`);
        piece.style.setProperty("--rot", `${rot}deg`);
        piece.style.setProperty("--w", `${w}px`);
        piece.style.setProperty("--h", `${h}px`);
        piece.style.setProperty("--r", isCircle ? "50%" : "2px");
        piece.style.setProperty("--c", colors[i % colors.length]);
        piece.style.setProperty("--dur", `${dur}ms`);
        piece.style.setProperty("--delay", `${pDelay}ms`);
        layer.appendChild(piece);
      }

      document.body.appendChild(layer);
      setTimeout(() => layer.remove(), 1900);
    }, delay);
  });
}

/**
 * Big lottery-style celebration when the hidden 1% procrastination draw hits.
 */
export function triggerLotteryJackpotCelebration(theme = "dark") {
  if (prefersReducedMotion()) return;

  const decisionCard = document.getElementById("decision-card");
  if (decisionCard) {
    if (lotteryJackpotTimer) {
      clearTimeout(lotteryJackpotTimer);
      lotteryJackpotTimer = null;
    }
    decisionCard.classList.remove("is-lottery-jackpot");
    void decisionCard.offsetWidth;
    decisionCard.classList.add("is-lottery-jackpot");
    lotteryJackpotTimer = setTimeout(() => {
      decisionCard.classList.remove("is-lottery-jackpot");
      lotteryJackpotTimer = null;
    }, 2600);
  }

  const astro = theme === "astrology";
  const tarot = theme === "tarot";
  const win95 = theme === "win95";
  const christmas = theme === "christmas";

  const colors = astro
    ? ["#f5c451", "#c084fc", "#e879f9", "#67e8f9", "#fde047", PROCRASTINATION_LIST_COLOR]
    : tarot
      ? ["#d4a24c", "#e11d48", "#f9f1e6", "#b8862d", "#fde047", PROCRASTINATION_LIST_COLOR]
      : win95
        ? ["#ffff00", "#00ff00", "#ff0000", "#000080", "#008080", PROCRASTINATION_LIST_COLOR]
        : christmas
          ? ["#b91c2b", "#166534", "#d99b1c", "#dc2626", "#fdf6ea", PROCRASTINATION_LIST_COLOR]
          : ["#f5c451", "#fde047", PROCRASTINATION_LIST_COLOR, "#ec4899", "#10b981", "#38bdf8"];

  const glyphs = astro
    ? ["🔮", "✨", "★", "✦", "🌠"]
    : tarot
      ? ["🃏", "✦", "♦", "♠", "✨"]
      : win95
        ? ["🎰", "💾", "★", "🏆", "✨"]
        : christmas
          ? ["🎄", "🎁", "❄", "★", "✨"]
          : ["🎰", "🪙", "✨", "★", "🎉"];

  const waves = [
    { delay: 0, count: 64, spread: 240, xRatio: 0.5, yRatio: 0.35, useCard: true },
    { delay: 140, count: 48, spread: 260, xRatio: 0.25, yRatio: 0.38, useCard: false },
    { delay: 280, count: 48, spread: 260, xRatio: 0.75, yRatio: 0.38, useCard: false },
    { delay: 460, count: 56, spread: 300, xRatio: 0.5, yRatio: 0.32, useCard: true }
  ];

  waves.forEach(({ delay, count, spread, xRatio, yRatio, useCard }) => {
    setTimeout(() => {
      let cx = window.innerWidth * xRatio;
      let cy = window.innerHeight * yRatio;
      if (useCard && decisionCard && typeof decisionCard.getBoundingClientRect === "function") {
        const rect = decisionCard.getBoundingClientRect();
        if (rect.width > 0 || rect.height > 0) {
          cx = rect.left + rect.width / 2;
          cy = rect.top + rect.height / 2;
        }
      }

      const layer = document.createElement("div");
      layer.className = "confetti-burst-layer";
      layer.setAttribute("aria-hidden", "true");

      for (let i = 0; i < count; i++) {
        const piece = document.createElement("span");
        piece.className = "confetti-piece";
        const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.4;
        const distance = 85 + Math.random() * spread;
        const dx = Math.round(Math.cos(angle) * distance);
        const dy = Math.round(Math.sin(angle) * distance - 40);
        const rot = Math.round((Math.random() - 0.5) * 900);
        const isCircle = i % 4 === 0;
        const isGlyph = i % 3 === 0;
        const w = isCircle ? 9 : 8 + Math.round(Math.random() * 7);
        const h = isCircle ? 9 : 5 + Math.round(Math.random() * 6);
        const dur = 1450 + Math.round(Math.random() * 600);
        const pDelay = Math.round(Math.random() * 120);

        if (isGlyph) {
          piece.classList.add("is-star-glyph");
          piece.textContent = glyphs[(i / 3) % glyphs.length];
          piece.style.setProperty("--glyph-size", `${13 + (i % 6)}px`);
        }

        piece.style.setProperty("--x", `${cx}px`);
        piece.style.setProperty("--y", `${cy}px`);
        piece.style.setProperty("--dx", `${dx}px`);
        piece.style.setProperty("--dy", `${dy}px`);
        piece.style.setProperty("--rot", `${rot}deg`);
        piece.style.setProperty("--w", `${w}px`);
        piece.style.setProperty("--h", `${h}px`);
        piece.style.setProperty("--r", isCircle ? "50%" : "2px");
        piece.style.setProperty("--c", colors[i % colors.length]);
        piece.style.setProperty("--dur", `${dur}ms`);
        piece.style.setProperty("--delay", `${pDelay}ms`);
        layer.appendChild(piece);
      }

      document.body.appendChild(layer);
      setTimeout(() => layer.remove(), 2200);
    }, delay);
  });
}

/**
 * Golden multi-wave celebration when completing a Perfect Week on Sunday.
 */
export function triggerPerfectWeekCelebration(originEl = null) {
  if (prefersReducedMotion()) return;

  const calendarCard = document.querySelector(".calendar-card");
  const starPill = document.getElementById("stat-pill-daily-star");
  const waveConfigs = [
    { delay: 0, count: 44, spread: 165, el: originEl || starPill },
    { delay: 170, count: 38, spread: 210, el: calendarCard || originEl }
  ];
  const goldColors = [
    "#eab308", // Rich gold
    "#f59e0b", // Warm amber
    "#fde047", // Bright sun gold
    "#fef08a", // Pale champagne
    "#d97706", // Burnished gold
    "#fbbf24"  // Trophy gold
  ];
  const glyphs = ["★", "✦", "★"];

  waveConfigs.forEach(({ delay, count, spread, el }) => {
    setTimeout(() => {
      let cx = window.innerWidth / 2;
      let cy = window.innerHeight / 2.6;
      if (el && typeof el.getBoundingClientRect === "function") {
        const rect = el.getBoundingClientRect();
        if (rect.width > 0 || rect.height > 0) {
          cx = rect.left + rect.width / 2;
          cy = rect.top + rect.height / 2;
        }
      }

      const layer = document.createElement("div");
      layer.className = "confetti-burst-layer";
      layer.setAttribute("aria-hidden", "true");

      for (let i = 0; i < count; i++) {
        const piece = document.createElement("span");
        piece.className = "confetti-piece";
        const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.4;
        const distance = 65 + Math.random() * spread;
        const dx = Math.round(Math.cos(angle) * distance);
        const dy = Math.round(Math.sin(angle) * distance - 28);
        const rot = Math.round((Math.random() - 0.5) * 680);
        const isCircle = i % 3 === 0;
        const isStarGlyph = i % 2 === 0;
        const w = isCircle ? 8 : 7 + Math.round(Math.random() * 5);
        const h = isCircle ? 8 : 4 + Math.round(Math.random() * 5);
        const dur = 1250 + Math.round(Math.random() * 480);
        const pDelay = Math.round(Math.random() * 90);

        if (isStarGlyph) {
          piece.classList.add("is-star-glyph");
          piece.textContent = glyphs[(i / 2) % glyphs.length];
          piece.style.setProperty("--glyph-size", `${12 + (i % 5)}px`);
        }

        piece.style.setProperty("--x", `${cx}px`);
        piece.style.setProperty("--y", `${cy}px`);
        piece.style.setProperty("--dx", `${dx}px`);
        piece.style.setProperty("--dy", `${dy}px`);
        piece.style.setProperty("--rot", `${rot}deg`);
        piece.style.setProperty("--w", `${w}px`);
        piece.style.setProperty("--h", `${h}px`);
        piece.style.setProperty("--r", isCircle ? "50%" : "2px");
        piece.style.setProperty("--c", goldColors[i % goldColors.length]);
        piece.style.setProperty("--dur", `${dur}ms`);
        piece.style.setProperty("--delay", `${pDelay}ms`);
        layer.appendChild(piece);
      }

      document.body.appendChild(layer);
      setTimeout(() => layer.remove(), 1950);
    }, delay);
  });
}

export function triggerStatPillBump(valueElId, bumpClass) {
  if (prefersReducedMotion()) return;
  const el = document.getElementById(valueElId);
  if (!el) return;
  const pillEl = el.closest(".stat-pill") || el;
  pillEl.classList.remove("stat-bump-success", "stat-bump-streak", "stat-bump-freeze");
  void pillEl.offsetWidth;
  pillEl.classList.add(bumpClass);
  setTimeout(() => {
    pillEl.classList.remove(bumpClass);
  }, 1300);
}

export function animateStatBumps(prevStats, nextStats) {
  if (!prevStats || !nextStats || prefersReducedMotion()) return;

  if (nextStats.currentStreak > prevStats.currentStreak) {
    triggerStatPillBump("stat-current-streak", "stat-bump-streak");
  }
  if (nextStats.availableFreezes > prevStats.availableFreezes) {
    triggerStatPillBump("stat-pill-freezes", "stat-bump-freeze");
  }
  if (nextStats.weekCount > prevStats.weekCount) {
    triggerStatPillBump("stat-week-count", "stat-bump-success");
  }
  if (nextStats.monthCount > prevStats.monthCount) {
    triggerStatPillBump("stat-month-count", "stat-bump-success");
  }
}
