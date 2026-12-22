/**
 * DecideForMe — Themes, Prompts, Quips, Copy & Friend Nudge Presets
 */

import { normalizeTheme } from "./defaults.js";
import { getLogicalTodayDate, getLogicalTodayStr } from "./logic.js";

export const ASTROLOGY_DAY_PROMPTS = [
  // 0: Sunday (Sun)
  [
    "What is the Sun calling me to do?",
    "What does the Sun call for?",
    "What would the Sun have me pursue?"
  ],
  // 1: Monday (Moon)
  [
    "What is the Moon guiding me to do?",
    "What does the Moon ask?",
    "What would the Moon have me tend to?"
  ],
  // 2: Tuesday (Mars)
  [
    "What is Mars daring me to do?",
    "What does Mars demand?",
    "What would Mars have me tackle?"
  ],
  // 3: Wednesday (Mercury)
  [
    "What is Mercury nudging me to do?",
    "What does Mercury propose?",
    "What would Mercury have me explore?"
  ],
  // 4: Thursday (Jupiter)
  [
    "What is Jupiter inviting me to do?",
    "What does Jupiter encourage?",
    "What would Jupiter have me embrace?"
  ],
  // 5: Friday (Venus)
  [
    "What is Venus tempting me to do?",
    "What does Venus wish for?",
    "What would Venus have me indulge in?"
  ],
  // 6: Saturday (Saturn)
  [
    "What is Saturn expecting me to do?",
    "What does Saturn assign?",
    "What would Saturn have me complete?"
  ]
];

export const TAROT_HERO_PROMPTS = [
  "What card does fate turn over next?",
  "The deck is shuffled. What will you draw?",
  "Which Arcana guides your next move?",
  "Cut the deck and see what awaits.",
  "What omen lies face-down on the table?",
  "The Major Arcana are watching. Draw a card.",
  "What destiny sits at the top of the deck?",
  "Pull a card from the spread of today.",
  "What does the next card reveal?",
  "A card waits to be turned. What is it?"
];

export const ASTROLOGY_QUIPS = [
  "Mercury is in microwave, so you must do this.",
  "Venus demands it. Do not argue with a planet.",
  "Saturn looked at your to-do list and sighed. Proceed.",
  "Your aura is 73% chaotic today — this will balance your vibes.",
  "Moon in Sagittarius says: no excuses, bestie.",
  "Jupiter aligned with your snack drawer. Destiny calls.",
  "The cosmos checked your birth chart and said 'just do the thing.'",
  "A mysterious comet whispered that this is your main-character arc."
];

export const TAROT_QUIPS = [
  "The Fool says: leap first, overthink never.",
  "The Magician reminds you: you already have the tools. Now start.",
  "The Hermit approves of this quiet quest.",
  "The Chariot demands momentum — no stalling.",
  "Wheel of Fortune spun in your favor. Take the hint.",
  "Strength isn't brute force — it's finally doing this task.",
  "The Tower wouldn't collapse if you just knocked this out.",
  "The Star says: good vibes ahead once this is logged.",
  "Justice has weighed your excuses and found them lacking.",
  "The World awaits on the other side of completing this."
];

export const WIN95_HERO_PROMPTS = [
  "DecideForMe.exe is ready. Run an activity?",
  "No illegal operations detected. What's next?",
  "Select a task to execute in your free time:",
  "C:\\Users\\You> What should we run next?",
  "Task Manager recommends doing something fun.",
  "Click 'Run Decide.exe' to roll the dice."
];

export const WIN95_QUIPS = [
  "DecideForMe.exe has performed a valid operation.",
  "It is now safe to complete this activity.",
  "Clippy says: Looks like you're trying to be productive!",
  "0 errors, 0 warnings. Proceed with this task.",
  "Plug and Play detected: high-priority fun ahead.",
  "Saved to C:\\HABITS\\TODAY.LOG — go knock it out!",
  "System resources are 98% ready for this activity.",
  "Press OK to acknowledge your fate."
];

export const SATC_HERO_PROMPTS = [
  "I couldn't help but wonder... what should we do next?",
  "The city is waiting. What's on the agenda?",
  "What's the next chapter in today's column?",
  "Shoes on, schedule open — what should we do?",
  "Before the evening starts: what's the move?"
];

export const SATC_QUIPS = [
  "I couldn't help but wonder... was I avoiding this, or was this avoiding me?",
  "Carrie spent $40,000 on shoes instead of a down payment. You can handle this.",
  "Miranda just sighed, checked her watch, and said 'obviously do this one.'",
  "Charlotte has already color-coded, monogrammed, and thanked you for doing this.",
  "Samantha says: 'Honey, life's too short to stare at a to-do list. Do it and get a drink.'",
  "If Stanford can survive Carrie's monologues, you can survive this.",
  "No, you don't need three brunches to dissect this choice. Just go.",
  "Big finally committed to something—and it's you doing this right now."
];

export const CHRISTMAS_HERO_PROMPTS = [
  "What's waiting under the tree next?",
  "Check your list twice. What should we do?",
  "Hot cocoa's ready—what's on the card today?",
  "Ready to unwrap your next activity?",
  "Which gift tag has your name on it?",
  "Sleigh bells say it's time to pick something fun."
];

export const CHRISTMAS_QUIPS = [
  "Santa checked the list twice—this one's marked Nice.",
  "Hot cocoa tastes way better after you knock this out.",
  "Minty, merry, and officially next on your list.",
  "Even the elves paused wrapping to cheer you on.",
  "Wrapped with a peppermint bow—no peeking, just go!",
  "Dasher, Dancer, and Prancer all voted for this one.",
  "A little holly-jolly momentum goes a long way.",
  "Mrs. Claus approves. Put the cookies down and start!"
];

export const DARK_PROCRASTINATION_JACKPOT_QUIPS = [
  "🎰 JACKPOT! You beat 99-to-1 odds! Congratulations on your incredible luck—your grand prize is doing the thing you've been avoiding.",
  "🎉 1% LOTTERY WINNER! Out of all the fun things you could've rolled, you hit the rarest ticket in the house. Time to tackle what you didn't want to do!",
  "🏆 Against 100-to-1 odds, you won the grand prize! Lucky you—now go knock out the task you've been putting off.",
  "🎲 1% Critical Hit! Congratulations, lucky roller—fate says your reward is finally doing the thing you've been dodging."
];

export const ASTROLOGY_PROCRASTINATION_JACKPOT_QUIPS = [
  "🔮 1% COSMIC JACKPOT! A once-in-a-century planetary alignment just chose you—congratulations on your absurdly lucky stars! Now you must face the task you banished to the Void.",
  "✨ THE STARS HIT THE LOTTERY FOR YOU! 1% cosmic odds, and somehow you pulled it. How lucky! The universe insists you finally do what you've been avoiding.",
  "🌠 1% ASTRAL MIRACLE! Saturn and Jupiter both gasped at your luck. Congrats—your celestial prize is doing the one thing you really didn't want to do!",
  "🌙 FORTUNE'S FAVORITE (1% ODDS)! Congratulations on this rare celestial blessing. Now channel that lucky energy into conquering the Void!"
];

export const TAROT_PROCRASTINATION_JACKPOT_QUIPS = [
  "🃏 1% ARCANA JACKPOT! The Wheel of Fortune spun a 1-in-100 miracle just for you—how lucky! Now turn over that reversed card and do what you've been avoiding.",
  "🕯️ FATE'S RAREST DRAW (1% ODDS)! Congratulations, fortunate soul—you beat the whole deck! Your destiny is to finally face the task you didn't want to pull.",
  "✦ THE DECK HAS SPOKEN (1% CHANCE)! What astonishing luck! The Major Arcana congratulate you—and demand you complete the shadow task you've been dodging.",
  "🌑 1% LUCKY OMEN! Out of every card on the table, you drew the rarest twist of fate. Congrats—time to conquer the task you kept face-down!"
];

export const WIN95_PROCRASTINATION_JACKPOT_QUIPS = [
  "🎰 C:\\LUCK\\JACKPOT.EXE! You just hit a 1% system lottery! Congratulations, User #1,000,000—your prize is emptying this task from the Recycle Bin!",
  "🖥️ 1% RARE SYSTEM EVENT! What unbelievable luck! DecideForMe.exe congratulates you—now please execute the task you've been minimizing all day.",
  "💾 CONGRATULATIONS! YOU WON THE 1% LOTTERY! No, this isn't a pop-up ad—you really rolled the Recycle Bin. Time to do what you didn't want to do!",
  "🏆 0x000001% CRITICAL LUCKY OPERATION! Clippy is throwing confetti! Your reward for beating 99-to-1 odds is doing the task you've been putting off."
];

export const SATC_PROCRASTINATION_JACKPOT_QUIPS = [
  "📝 1% POST-IT JACKPOT! 'I'm sorry. I can't. Don't hate me—you rolled the one task you've been avoiding.'",
  "🍸 1% RARE TWIST! You beat 100-to-1 odds—consider this your sign to finally cross off what you've been putting off.",
  "✨ 1% COLUMN PLOT TWIST! Lucky you—today's grand prize is conquering the errand you kept leaving for later."
];

export const CHRISTMAS_PROCRASTINATION_JACKPOT_QUIPS = [
  "🎅 1% CHRISTMAS MIRACLE! You beat 99-to-1 odds—and Santa left the task you've been dodging right inside your stocking!",
  "🪨 1% LUMP-OF-COAL JACKPOT! Lucky you—the North Pole drew your rarest card. Time to cross off the Naughty List!",
  "🎁 1% SECRET SANTA SURPRISE! Out of every gift under the tree, you unwrapped the one you kept pushing to next week.",
  "🎄 1% HOLIDAY LOTTERY! Rudolph's nose just flashed red—your grand prize is finally knocking out the task you've been avoiding!"
];

export const THEME_NUDGE_PRESETS = {
  dark: {
    none: [
      "{name} says: DON'T GIVE UP!! Keep swinging! 💪",
      "{name} yells: KEEP TRYING!! You've got this! 🔥",
      "{name} says: NO QUITTING ALLOWED!! Keep pushing! 🚀",
      "{name} says: YOU CAN DO THIS!! Keep going! ✨",
      "{name} yells: ONE SMALL STEP!! Get on the board! ⚡",
      "{name} says: TODAY'S NOT OVER!! Go grab a win! 💥"
    ],
    bronze: [
      "{name} says: Bronze Star! ★ Don't stop now, keep going! 💪",
      "{name} yells: YOU CAN DO THIS!! Bronze is just warm-up! 🔥",
      "{name} says: Bronze Star! ★ No quitting — keep pushing! 🚀",
      "{name} says: Bronze Star! ★ Keep the engine running! 💥",
      "{name} says: Bronze Star! ★ On the board — keep climbing! ⚡",
      "{name} yells: MOMENTUM UNLOCKED!! Bronze is only round one! 💥"
    ],
    silver: [
      "{name} says: Silver Star! ★ Don't give up now, keep pushing! 💪",
      "{name} yells: SILVER STAR!! ★ YOU CAN DO THIS — keep going! 🔥",
      "{name} says: Silver Star! ★ No coasting — stay locked in! 🚀",
      "{name} says: SILVER STAR?! ★ Keep grinding, don't quit! ⚡",
      "{name} says: Silver Star! ★ So close to gold — finish strong! 🔥",
      "{name} yells: SILVER STAR?! ★ One more push, don't blink! 💥"
    ],
    gold: [
      "{name} says: LET'S FUCKING GO!! GOLD STAR!! ⭐ 🔥",
      "{name} is celebrating your Gold Star! ⭐ YOU DID THAT!! 💪",
      "{name} saw your Gold Star! ⭐ UNSTOPPABLE!! 🏆",
      "{name} says: GOLD STAR BABY!! ⭐ 🚀",
      "{name} says: GOLD STAR?! BEAST MODE!! ★ 💪",
      "{name} says: ABSOLUTE LEGEND!! GOLD STAR!! ⭐ 🏆",
      "{name} yells: GOLD STAR LOCKED IN!! PURE FIRE!! ⭐ 💥"
    ]
  },
  astrology: {
    none: [
      "{name} says: Mercury's in Gatorade, NOT you — DON'T GIVE UP! 🔮",
      "{name} says: Your birth chart says KEEP TRYING!! ✨",
      "{name} yells: Blame the moon if you want, just DON'T QUIT! 🌙",
      "{name} says: The cosmos demands you KEEP PUSHING!! 🚀",
      "{name} says: Your rising sign didn't raise a quitter — GO! ✨",
      "{name} yells: Retrograde who?! Make your own luck today! 🔮"
    ],
    bronze: [
      "{name} says: Bronze Star! ★ Rising sign energy — keep going! 🔮",
      "{name} yells: YOU CAN DO THIS!! Bronze is just the first house! ✨",
      "{name} says: Bronze Star! ★ No cosmic quitting now! 🌙",
      "{name} says: Bronze Star! ★ The stars say keep pushing! 💫",
      "{name} says: Bronze Star! ★ First spark lit — let it orbit! 💫",
      "{name} yells: BRONZE STAR!! ★ The planets are rooting for you! 🌙"
    ],
    silver: [
      "{name} says: Silver Star! ★ Big Leo energy — don't stop now! 🦁",
      "{name} yells: SILVER STAR!! ★ Keep going, universe is watching! 🔮",
      "{name} says: Silver Star! ★ No retrograde excuses — keep pushing! 🚀",
      "{name} says: SILVER STAR?! ★ Stay aligned, don't quit! ⚡",
      "{name} says: Silver Star! ★ Almost a full moon — keep glowing! 🌙",
      "{name} yells: SILVER STAR?! ★ Big celestial momentum right now! ✨"
    ],
    gold: [
      "{name} says: LET'S FUCKING GO!! FULL MOON GOLD STAR!! ⭐ 🔮",
      "{name} saw your Gold Star! ⭐ COSMIC BEAST MODE!! ✨",
      "{name} says: GOLD STAR BABY!! ⭐ WRITTEN IN THE STARS!! 🚀",
      "{name} is celebrating your Gold Star! ⭐ PURE MAIN-CHARACTER ORBIT!! 🏆",
      "{name} says: GOLD STAR!! ★ TOTAL ECLIPSE ENERGY!! ⭐ 🌙",
      "{name} yells: FIVE-STAR NATAL CHART!! GOLD STAR!! ⭐ 💫"
    ]
  },
  tarot: {
    none: [
      "{name} drew The Fool for you: KEEP TRYING anyway!! 🃏",
      "{name} says: Reversed Tower vibes? DON'T GIVE UP!! 💪",
      "{name} yells: Flip the next card — NO QUITTING ALLOWED!! 🔥",
      "{name} says: Fate says KEEP SWINGING!! You've got this! ✨",
      "{name} says: Shuffle and try again — your luck turns NOW! 🃏",
      "{name} yells: The Magician says stop waiting and start! ✨"
    ],
    bronze: [
      "{name} says: Bronze Star! ★ Just card one — keep drawing! 🃏",
      "{name} yells: YOU CAN DO THIS!! Bronze is only the Minor Arcana! 🔥",
      "{name} says: Bronze Star! ★ Don't fold now, keep going! 💪",
      "{name} says: Bronze Star! ★ Keep pulling cards! ✨",
      "{name} says: Bronze Star! ★ The draw is live — keep dealing! 🃏",
      "{name} yells: BRONZE STAR!! ★ Page energy today, King tomorrow! ⚔️"
    ],
    silver: [
      "{name} says: Silver Star! ★ Major Arcana energy — keep pushing! 🃏",
      "{name} yells: SILVER STAR!! ★ YOU CAN DO THIS — don't quit! 🔥",
      "{name} says: Silver Star! ★ The Chariot says keep rolling! 🚀",
      "{name} says: SILVER STAR?! ★ Stay in the deck, keep going! ⚡",
      "{name} says: Silver Star! ★ The Star card is glowing — keep going! ✨",
      "{name} yells: SILVER STAR?! ★ One card from a full spread! 🔥"
    ],
    gold: [
      "{name} says: LET'S FUCKING GO!! THE SUN CARD!! GOLD STAR!! ⭐ 🃏",
      "{name} saw your Gold Star! ⭐ STRAIGHT MAJOR ARCANA BEAST MODE!! 💪",
      "{name} says: GOLD STAR BABY!! ⭐ DESTINY UNLOCKED!! 🏆",
      "{name} is celebrating your Gold Star! ⭐ A FLAWLESS FULL SPREAD!! 🔥",
      "{name} says: GOLD STAR!! ★ THE WORLD CARD ENERGY!! ⭐ 🃏",
      "{name} yells: ALL CARDS UPRIGHT!! LEGENDARY GOLD STAR!! ⭐ ✨"
    ]
  },
  win95: {
    none: [
      "{name} says: TaskManager.exe says DON'T GIVE UP!! 🖥️",
      "{name} yells: Not responding? KEEP TRYING!! 💾",
      "{name} says: Don't Ctrl+Alt+Del your day — KEEP PUSHING! 💪",
      "{name} says: Reboot and KEEP SWINGING!! You've got this! ⚡",
      "{name} says: Press F5 on your day — YOU'VE GOT THIS!! 🖥️",
      "{name} yells: Clippy says: 'Looks like you're due for a win!' 💾"
    ],
    bronze: [
      "{name} says: Bronze Star! ★ Dial-up speed, but keep going! 🖥️",
      "{name} yells: YOU CAN DO THIS!! Bronze is just booting up! 💾",
      "{name} says: Bronze Star! ★ Don't hit Cancel — keep pushing! 🚀",
      "{name} says: Bronze Star! ★ 25% loaded, don't quit now! ⏳",
      "{name} says: Bronze Star! ★ Startup sound played — keep loading! 🔊",
      "{name} yells: BRONZE STAR!! ★ Installing momentum.exe... ⚡"
    ],
    silver: [
      "{name} says: Silver Star! ★ Pentium II energy — keep pushing! 🖥️",
      "{name} yells: SILVER STAR!! ★ YOU CAN DO THIS — no blue screens! 💪",
      "{name} says: Silver Star! ★ Keep defragging, don't quit! ⚡",
      "{name} says: SILVER STAR?! ★ Stay plugged in and keep going! 🔥",
      "{name} says: Silver Star! ★ 75% complete — don't unplug now! 💾",
      "{name} yells: SILVER STAR?! ★ Turbo button ON — finish strong! ⚡"
    ],
    gold: [
      "{name} says: LET'S FUCKING GO!! GOLD STAR.EXE!! ⭐ 🖥️",
      "{name} saw your Gold Star! ⭐ ZERO CRASHES, PURE BEAST MODE!! 💾",
      "{name} says: GOLD STAR BABY!! ⭐ MAX RAM ENERGY!! 🚀",
      "{name} is celebrating your Gold Star! ⭐ ZERO BLUE SCREENS TODAY!! 🏆",
      "{name} says: GOLD STAR!! ★ 100% COMPLETE, NO ERRORS!! ⭐ 🖥️",
      "{name} yells: HIGH SCORE IN PINBALL ENERGY!! GOLD STAR!! ⭐ 🏆"
    ]
  },
  satc: {
    none: [
      "{name} says: Big would ghost, YOU DON'T GIVE UP!! 👠",
      "{name} yells: Put the Cosmo down and KEEP TRYING!! 🍸",
      "{name} says: And just like that... KEEP PUSHING!! ✨",
      "{name} says: Fabulous people DON'T QUIT!! Keep swinging! 💅",
      "{name} says: Text yourself 'I got this' and GO!! 📱",
      "{name} yells: Main characters don't skip the plot — MOVE! 👠"
    ],
    bronze: [
      "{name} says: Bronze Star! ★ Cute shoes, now keep walking! 👠",
      "{name} yells: YOU CAN DO THIS!! Bronze is just brunch! 🥂",
      "{name} says: Bronze Star! ★ Don't stop before the afterparty! 💅",
      "{name} says: Bronze Star! ★ Keep strutting, no quitting! ✨",
      "{name} says: Bronze Star! ★ Coffee in hand, heels on — keep going! ☕",
      "{name} yells: BRONZE STAR!! ★ Season one energy, darling! 💋"
    ],
    silver: [
      "{name} says: Silver Star! ★ Serving main-character grit — keep going! 👠",
      "{name} yells: SILVER STAR!! ★ YOU CAN DO THIS — keep pushing! 🍸",
      "{name} says: Silver Star! ★ Don't settle now, stay locked in! 💅",
      "{name} says: SILVER STAR?! ★ Keep strutting, don't quit! ⚡",
      "{name} says: Silver Star! ★ Almost front-row fabulous — push! 💅",
      "{name} yells: SILVER STAR?! ★ Don't stop before the headline! ✨"
    ],
    gold: [
      "{name} says: LET'S FUCKING GO!! GOLD STAR, DARLING!! ⭐ 👠",
      "{name} saw your Gold Star! ⭐ PURE MANOLO BEAST MODE!! 🍸",
      "{name} says: GOLD STAR BABY!! ⭐ ICONIC!! 🏆",
      "{name} is celebrating your Gold Star! ⭐ STRAIGHT OFF THE RUNWAY!! 💅",
      "{name} says: GOLD STAR!! ★ FRONT PAGE OF VOGUE ENERGY!! ⭐ 💋",
      "{name} yells: GOLD STAR, HONEY!! ★ ROUND OF COSMOS!! ⭐ 🍸"
    ]
  },
  christmas: {
    none: [
      "{name} says: Don't end up on the Naughty List — KEEP GOING!! 🎄",
      "{name} yells: Jingle all the way to ONE small win!! 🔔",
      "{name} says: Hot cocoa can wait — YOU'VE GOT THIS!! ☕",
      "{name} says: Santa believes in you!! Keep swinging! 🎅",
      "{name} yells: Dash, don't stall — unwrap your first win! 🎁",
      "{name} says: Today's not wrapped yet — go make it merry! ✨"
    ],
    bronze: [
      "{name} says: Bronze Star! ★ First ornament on the tree! 🎄",
      "{name} yells: YOU CAN DO THIS!! Bronze is just the bow! 🎀",
      "{name} says: Bronze Star! ★ Keep the sleigh moving! 🛷",
      "{name} says: Bronze Star! ★ Nice List energy — keep going! 📜",
      "{name} says: Bronze Star! ★ Peppermint pace unlocked! 🍬",
      "{name} yells: BRONZE STAR!! ★ The elves are cheering! 🎁"
    ],
    silver: [
      "{name} says: Silver Star! ★ Tinsel-level momentum — keep going! ✨",
      "{name} yells: SILVER STAR!! ★ So close to the tree topper! ⭐",
      "{name} says: Silver Star! ★ Silver bells ringing — don't stop! 🔔",
      "{name} says: SILVER STAR?! ★ Stay cozy, stay locked in! 🎄",
      "{name} says: Silver Star! ★ One more push till Christmas morning! 🎁",
      "{name} yells: SILVER STAR?! ★ Almost top of the Nice List! 📜"
    ],
    gold: [
      "{name} says: LET'S FUCKING GO!! TREE-TOPPER GOLD STAR!! ⭐ 🎄",
      "{name} saw your Gold Star! ⭐ PURE HOLIDAY MAGIC!! 🎅",
      "{name} says: GOLD STAR BABY!! ⭐ BEST GIFT ALL SEASON!! 🎁",
      "{name} is celebrating your Gold Star! ⭐ SLEIGHED IT ALL DAY!! 🔔",
      "{name} says: GOLD STAR!! ★ #1 ON THE NICE LIST!! ⭐ 📜",
      "{name} yells: CHRISTMAS MIRACLE!! GOLD STAR!! ⭐ ✨"
    ]
  }
};

let astrologyHeroPromptIndex = Math.floor(Math.random() * 3);
let tarotHeroPromptIndex = Math.floor(Math.random() * TAROT_HERO_PROMPTS.length);
let win95HeroPromptIndex = Math.floor(Math.random() * WIN95_HERO_PROMPTS.length);
let satcHeroPromptIndex = Math.floor(Math.random() * SATC_HERO_PROMPTS.length);
let christmasHeroPromptIndex = Math.floor(Math.random() * CHRISTMAS_HERO_PROMPTS.length);
let lastAppliedTheme = null;

function getAstrologyHeroTitle() {
  const dayIdx = getLogicalTodayDate().getDay();
  const options = ASTROLOGY_DAY_PROMPTS[dayIdx] || ASTROLOGY_DAY_PROMPTS[0];
  return options[astrologyHeroPromptIndex % options.length];
}

function getTarotHeroTitle() {
  return TAROT_HERO_PROMPTS[tarotHeroPromptIndex % TAROT_HERO_PROMPTS.length];
}

function getWin95HeroTitle() {
  return WIN95_HERO_PROMPTS[win95HeroPromptIndex % WIN95_HERO_PROMPTS.length];
}

function getSatcHeroTitle() {
  return SATC_HERO_PROMPTS[satcHeroPromptIndex % SATC_HERO_PROMPTS.length];
}

function getChristmasHeroTitle() {
  return CHRISTMAS_HERO_PROMPTS[christmasHeroPromptIndex % CHRISTMAS_HERO_PROMPTS.length];
}

export function randomizeThemeHeroPrompt(theme) {
  if (theme === "astrology") {
    astrologyHeroPromptIndex = Math.floor(Math.random() * 3);
  } else if (theme === "tarot") {
    tarotHeroPromptIndex = Math.floor(Math.random() * TAROT_HERO_PROMPTS.length);
  } else if (theme === "win95") {
    win95HeroPromptIndex = Math.floor(Math.random() * WIN95_HERO_PROMPTS.length);
  } else if (theme === "satc") {
    satcHeroPromptIndex = Math.floor(Math.random() * SATC_HERO_PROMPTS.length);
  } else if (theme === "christmas") {
    christmasHeroPromptIndex = Math.floor(Math.random() * CHRISTMAS_HERO_PROMPTS.length);
  }
}

export function pickSeededQuip(decision, quips) {
  if (!decision) return quips[0];
  const seedStr = `${decision.itemId || ""}|${decision.title || ""}|${decision.rerolls || 0}|${getLogicalTodayStr()}`;
  let hash = 0;
  for (let i = 0; i < seedStr.length; i++) {
    hash = (hash * 31 + seedStr.charCodeAt(i)) >>> 0;
  }
  return quips[hash % quips.length];
}

export function getProcrastinationJackpotQuip(theme, decision) {
  if (theme === "astrology") return pickSeededQuip(decision, ASTROLOGY_PROCRASTINATION_JACKPOT_QUIPS);
  if (theme === "tarot") return pickSeededQuip(decision, TAROT_PROCRASTINATION_JACKPOT_QUIPS);
  if (theme === "win95") return pickSeededQuip(decision, WIN95_PROCRASTINATION_JACKPOT_QUIPS);
  if (theme === "satc") return pickSeededQuip(decision, SATC_PROCRASTINATION_JACKPOT_QUIPS);
  if (theme === "christmas") return pickSeededQuip(decision, CHRISTMAS_PROCRASTINATION_JACKPOT_QUIPS);
  return pickSeededQuip(decision, DARK_PROCRASTINATION_JACKPOT_QUIPS);
}

export function getThemeQuip(theme, decision) {
  if (decision && decision.isProcrastinationJackpot) {
    return getProcrastinationJackpotQuip(theme, decision);
  }
  if (theme === "astrology") return pickSeededQuip(decision, ASTROLOGY_QUIPS);
  if (theme === "tarot") return pickSeededQuip(decision, TAROT_QUIPS);
  if (theme === "win95") return pickSeededQuip(decision, WIN95_QUIPS);
  if (theme === "satc") return pickSeededQuip(decision, SATC_QUIPS);
  if (theme === "christmas") return pickSeededQuip(decision, CHRISTMAS_QUIPS);
  return "";
}

export function applyThemeCopy(theme) {
  const astro = theme === "astrology";
  const tarot = theme === "tarot";
  const win95 = theme === "win95";
  const satc = theme === "satc";
  const christmas = theme === "christmas";

  const brandSubtitle = document.querySelector(".brand-subtitle");
  if (brandSubtitle) {
    brandSubtitle.textContent = astro
      ? "The stars have opinions. Let the cosmos decide."
      : tarot
        ? "Shuffle the deck. Let the cards decide."
        : win95
          ? "DecideForMe.exe — Check what you're up for, and click Run."
          : satc
            ? "I couldn't help but wonder... what should we do today?"
            : christmas
              ? "Check your list twice, and unwrap what's next."
              : "Check what you're up for, and roll the dice.";
  }

  const heroIdleTitle = document.getElementById("hero-idle-title");
  if (heroIdleTitle) {
    heroIdleTitle.textContent = astro
      ? getAstrologyHeroTitle()
      : tarot
        ? getTarotHeroTitle()
        : win95
          ? getWin95HeroTitle()
          : satc
            ? getSatcHeroTitle()
            : christmas
              ? getChristmasHeroTitle()
              : "What should we do next?";
  }

  const decideDiceIcon = document.getElementById("decide-dice-icon");
  if (decideDiceIcon) {
    decideDiceIcon.textContent = astro
      ? "🔮"
      : tarot
        ? "🃏"
        : win95
          ? "💾"
          : satc
            ? "🍸"
            : christmas
              ? "🎁"
              : "🎲";
  }

  const decideLabel = document.getElementById("btn-decide-label");
  if (decideLabel) {
    decideLabel.textContent = astro
      ? "Consult the Stars!"
      : tarot
        ? "Draw a Card!"
        : win95
          ? "Run Decide.exe"
          : satc
            ? "Pick My Next Move!"
            : christmas
              ? "Unwrap Next Activity!"
              : "Decide For Me!";
  }

  const rollingDiceIcon = document.getElementById("rolling-dice-icon");
  if (rollingDiceIcon) {
    rollingDiceIcon.textContent = astro
      ? "🔮"
      : tarot
        ? "🃏"
        : win95
          ? "⌛"
          : satc
            ? "🍸"
            : christmas
              ? "🎄"
              : "🎲";
  }

  const rollingLabelText = document.getElementById("rolling-label-text");
  if (rollingLabelText) {
    rollingLabelText.textContent = astro
      ? "Aligning your chakras & blaming Mercury..."
      : tarot
        ? "Shuffling the Major Arcana..."
        : win95
          ? "Searching C:\\ACTIVITIES\\POOL..."
          : satc
            ? "Checking the city's agenda..."
            : christmas
              ? "Checking Santa's list twice..."
              : "Rolling your checked pool...";
  }

  const rerollLabel = document.getElementById("btn-reroll-label");
  if (rerollLabel) {
    rerollLabel.textContent = astro
      ? "🌙 Defy Fate (Re-roll)"
      : tarot
        ? "🃏 Draw Another (Re-roll)"
        : win95
          ? "🎲 Retry (Re-roll)"
          : satc
            ? "🍸 Re-roll"
            : christmas
              ? "🎄 Shake the Snow Globe (Re-roll)"
              : "🎲 Re-roll";
  }

  const sectionLabels = [
    ["section-label-activity-lists", "✨ Sacred Scrolls", "🃏 The Deck", "📁 Activity Lists", "👠 Activity Lists", "🎁 Activity Lists", "Activity Lists"],
    ["section-label-daily-tasks", "🕯️ Daily Rituals", "🕯️ Daily Spread", "📋 Daily Checklist", "🍸 Daily Checklist", "🕯️ Advent Checklist", "Daily Checklist"],
    ["section-label-scheduled-tasks", "📜 To-Do & Schedule", "📜 To-Do & Schedule", "🗓️ To-Do & Schedule", "📅 To-Do & Schedule", "📜 Nice List & Schedule", "To-Do & Schedule"],
    ["section-label-procrastination", "🕳️ The Void (Procrastination)", "🌑 Reversed Cards (Procrastination)", "🗑️ Recycle Bin (Procrastination)", "💅 Procrastination List", "🪨 Naughty List (Procrastination)", "Procrastination List"]
  ];
  sectionLabels.forEach(([id, astroText, tarotText, win95Text, satcText, christmasText, darkText]) => {
    const el = document.getElementById(id);
    if (el) {
      el.textContent = astro
        ? astroText
        : tarot
          ? tarotText
          : win95
            ? win95Text
            : satc
              ? satcText
              : christmas
                ? christmasText
                : darkText;
    }
  });
}

export function applyTheme(theme, force = false) {
  const normalized = normalizeTheme(theme);
  if (!force && lastAppliedTheme === normalized) {
    return normalized;
  }
  lastAppliedTheme = normalized;
  document.documentElement.setAttribute("data-theme", normalized);
  const currentThemeMeta =
    normalized === "astrology"
      ? { icon: "🔮", label: "Astrology Theme", metaColor: "#0c071b" }
      : normalized === "tarot"
        ? { icon: "🃏", label: "Tarot Theme", metaColor: "#12090d" }
        : normalized === "win95"
          ? { icon: "🖥️", label: "Windows 95", metaColor: "#008080" }
          : normalized === "satc"
            ? { icon: "👠", label: "Sex and the City", metaColor: "#fbf7f4" }
            : normalized === "christmas"
              ? { icon: "🎄", label: "Christmas Theme", metaColor: "#143d2c" }
              : { icon: "🌙", label: "Dark Theme", metaColor: "#0f1117" };
  const icon = document.getElementById("theme-icon");
  if (icon) {
    icon.textContent = currentThemeMeta.icon;
  }
  const label = document.getElementById("theme-label");
  if (label) {
    label.textContent = currentThemeMeta.label;
  }
  document.querySelectorAll(".theme-option").forEach((opt) => {
    const isActive = opt.dataset.themeValue === normalized;
    opt.classList.toggle("is-active", isActive);
    opt.setAttribute("aria-checked", isActive ? "true" : "false");
  });
  const metaThemeColor = document.getElementById("meta-theme-color");
  if (metaThemeColor) {
    metaThemeColor.setAttribute("content", currentThemeMeta.metaColor);
  }
  applyThemeCopy(normalized);
  return normalized;
}
