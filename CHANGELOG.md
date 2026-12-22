# Changelog

All notable changes to **DecideForMe** will be documented in this file.

## [Unreleased]

### Added
- 

### Changed
- 

### Fixed
- 

## [1.4.0.95] - 2026-12-22

### Added
- **Travel Mode**: Added a Travel Mode toggle in the Data menu with an active clickable `✈️` indicator on the Streak pill. While active, Gold Stars do not increment the streak, missed days do not break the streak or consume Streak Freezes (freeze progress resets to `0/3d`), and turning Travel Mode off prompts whether to end today or tomorrow. Travel days display an airplane (`✈️`) alongside any earned star in Monthly/Weekly calendar views and the Selected Date Log.

## [1.4.0.94] - 2026-12-22

### Changed
- **Version Format**: Updated version display from `1.4 (build X)` to `1.4.0.X` (and `v1.4.0.X` on the About badge).

## [1.4 (build 93)] - 2026-11-28

### Fixed
- **Sync, Account & Social Reliability**: Prevented cross-account local state bleed after session expiry, prevented offline sign-out from wiping unsynced edits, preserved failed initial cloud writes for `online` retry, fixed false "Session expired" banner and in-flight flush races on account deletion, fixed timezone-ahead friend star/streak display, cleared stale `dailyStatus` stars on overwrite, revalidated cached social nicknames in the background, and handled friend-action errors cleanly.
- **Core App Logic**: Fixed missing spread operator in `recordDeletedIds()` multi-log tombstones, clamped date bounds in `computeStreakAndFreezes()`, preserved custom lists on `templateVersion` mismatch, fixed the Bronze Star upgrade toast condition, deferred `rerollsByDate` increments until rolls complete, grouped All-Time Breakdown by activity ID, fixed duplicate update-check reloads, and cleared all transient UI timers/edit flags on scope switches.
- **Firestore Rules & Guest Cleanup**: Hardened `firestore.rules` (fixed `dailyStatus` read rules via `isAcceptedFriend()`, closed `friendships` existence oracle, protected `names`/`createdAt` on updates, validated `YYYY-MM-DD` dates, and gated `user*` `/stats` writes behind `isNonGuest()`), and fixed `scripts/cleanup-guests.mjs` so encrypted guest docs are never falsely treated as untouched templates.
- **Accessibility, Modals & Themes**: Added global `Escape` dismissal, modal focus restoration, desktop modal scrolling, backdrop-click consistency, skip-to-content link, `:focus-visible` rings, hidden collapsed-card tab order, fixed WCAG AA contrast tokens across themes (`dark`, `astrology`, `tarot`, `satc`, `win95`), fixed broken `win95` CSS selectors, and expanded `prefers-reduced-motion` coverage.

### Changed
- **Service Worker & UI Performance**: Wrapped SW stale-while-revalidate background fetches in `event.waitUntil()`, added offline fallback responses and versioned Firebase SDK module caching, and skipped streak/social/cloud recalculation on local UI-only state saves (`collapsedCards`, `activeListId`, `calendarView`).

## [1.4 (build 92)] - 2026-11-28

### Fixed
- **Modal Z-Index & Theme Contrast**: Raised modals (`z-index: 400`/`420`) and toasts (`450`) above fixed header/nav chrome on `dark` and `win95` themes, replaced undefined CSS tokens in Friends and Auth modals, and improved WCAG AA contrast on `.btn-primary`, `.btn-success`, and Friends star pills across themes.
- **Mobile Spacing & Tablet Layout**: Prevented top-right fixed pills from overlapping the session-expired banner, increased mobile touch targets and modal safe-area insets, and added a 2-column tablet breakpoint (`<= 1140px`).
- **Offline Sync & Date-Map Merging**: Preserved failed `flushSave()` payloads with automatic `online` retry and merge-on-focus so offline edits aren't overwritten, added `deletedIds` tombstones for daily notes/stars and `Math.max` merging for `rerollsByDate`, and made roll timers cancellable on scope/cloud changes.
- **Color Validation & Minor Bugs**: Enforced strict `#RRGGBB` hex color sanitization before `innerHTML` rendering, escaped single quotes in `escapeHtml()`, completed `satc` theme labels/prompt randomization, pruned `heroListIds` on list deletion, and fixed Bronze Star analytics reporting.

### Changed
- **Performance & Deduplication**: Memoized `computeStreakAndFreezes()` per state version, guarded no-op `applyTheme()` calls, reduced redundant cloud JSON serialization, delegated calendar tooltips and list/hero switcher events, deduplicated header/footer Theme & Data menus into a single responsive DOM instance, and removed dead CSS/JS.

## [1.4 (build 91)] - 2026-11-26

### Changed
- **Selected Date Log Re-roll Pill**: Hidden `#inspector-reroll-badge` (`🎲`) when the selected date has `0` re-rolls, matching the calendar summary pill behavior.

## [1.4 (build 90)] - 2026-11-24

### Changed
- **Merged `socialProfiles` into `friendCodes`**: Consolidated user social profile lookups (`code` and `displayName`) into `friendCodes/{code}` via a self-only `uid` query, removing the redundant `socialProfiles` collection and duplicate writes.

## [1.4 (build 89)] - 2026-11-24

### Fixed
- **Session-Expired Grace Period**: Added a 2-second grace period before showing the "Session expired" banner on unexpected auth drops to avoid flashing logged-out UI during brief auth state flickers.

## [1.4 (build 88)] - 2026-11-24

### Changed
- **Local-Only Guest Mode**: Removed anonymous Firebase Auth and per-guest `/users/{uid}` Firestore sync so guests stay purely local in `localStorage`; updated `firestore.rules` to require a signed-in non-guest account for `/users/{uid}`.

### Added
- **Daily Aggregate Usage Stats**: Added increment-only daily counters in Firestore (`stats/{YYYY-MM-DD}`) differentiating guest vs. signed-in user visits, spins, completions, and actions.

## [1.4 (build 87)] - 2026-11-24

### Fixed
- **Social Module State & Concurrency**: Reset friend-list edit/confirmation state on sign-out, parallelized friendship nickname updates with `Promise.all`, and replaced the UTC `getLogicalToday()` fallback with local date formatting.

## [1.4 (build 86)] - 2026-11-24

### Added
- **Session-Expired Re-Sign-In Banner**: Added a small closable top banner when a user is unexpectedly signed out so they can sign back in with one click while keeping their local data visible.

## [1.4 (build 85)] - 2026-11-24

### Fixed
- **Friends Modal Username Sign-In**: Clicking "Sign in with Username" in the Friends guest prompt now opens the Username & Password sign-in modal instead of throwing an error.
- **Safe Account Deletion Re-Auth**: Re-authenticates before deleting Firestore and social data when `deleteUser` requires a recent login, so cancelling deletion no longer wipes cloud or friend data; also cleans up incoming `nudges`.
- **Unexpected Sign-Out Local Data Preservation**: Keeps the user's cached `uid_<uid>` local data visible when a session expires unexpectedly instead of resetting the view to Guest.
- **Service Worker & Storage Cleanup**: Precaches SW assets with `cache: "no-cache"` on install and prunes old daily `decideForMe_nudgeSent_` keys from `localStorage`.

## [1.4 (build 84)] - 2026-11-24

### Fixed
- **Persistent Sign-In Across App Restarts**: Prioritized `browserLocalPersistence` (`localStorage`) over `indexedDBLocalPersistence` for Firebase Auth (with automatic one-time migration of existing IndexedDB sessions) to prevent PWAs and mobile browsers from unexpectedly signing users out to Guest mode on cold launch.

## [1.4 (build 83)] - 2026-11-23

### Added
- **Weekly View Star Counter Pill**: Displayed the Bronze/Silver/Gold star summary pill in the calendar weekly view to match the monthly view.

### Changed
- **Consistent Calendar Summary Pills**: Unified weekly and monthly calendar summary pill logic so the re-roll (`🎲`) pill is hidden whenever the period total is `0`.

## [1.4 (build 82)] - 2026-11-23

Baseline snapshot of DecideForMe at `v1.4 (build 82)`:

- **Activity Picker & Habit Tracking**: Weighted activity picker, daily tasks, to-do list, and calendar habit logger with 3:00 AM local daily rollover.
- **Streaks, Freezes & Daily Stars**: Consecutive-day streak tracking, automatic Streak Freezes (earned every 3 consecutive active streak days, up to 3 max), and Today's Star progress (`0/3`).
- **Cloud Sync & Accounts**: Guest mode (lazy anonymous sync), Google Sign-In, and Username + Password private accounts (no email required) backed by Firebase Auth and Cloud Firestore.
- **Friends & Social**: 6-digit friend codes, nickname setup, friend requests, viewing friends' daily stars and streaks, and sending cheers/congrats.
- **Offline-First PWA**: Service worker precaching (`sw.js`), theme selector, and install support including iOS Add to Home Screen instructions.
