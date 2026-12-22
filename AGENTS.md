# Workspace Rules

## Project Stack & Deployment
- Vanilla HTML/CSS/JS PWA with **no build step**, bundler, or test runner; Firebase project ID is `decideforme-55674` (configured in `.firebaserc`).
- `firebase.json` only configures **Auth** and **Firestore** (no Firebase Hosting target). Deploying to Firebase uses `npx firebase-tools deploy --only firestore:rules` (or `firestore:indexes`); frontend static files are published separately to the web host.

## Service Worker & App Versioning
- Whenever any file in `PRECACHE_ASSETS` in `sw.js` (`index.html`, `styles.css`, `app.js`, `firebase-sync.js`, `firebase-social.js`, `manifest.json`, icons) is modified, bump `CACHE_NAME` in `sw.js` (e.g., `decide-for-me-pwa-v61`).
- Whenever you bump `CACHE_NAME` in `sw.js`, also update the app version number in `index.html` to `1.4.0.X`, where `X` is the numeric cache version from `CACHE_NAME`:
  - `<span class="badge about-version-badge">v1.4.0.X</span>` (e.g., `v1.4.0.94`)
  - `<dt>Version</dt><dd>1.4.0.X</dd>` in the About modal (e.g., `1.4.0.94`)
- If a core app file is added or renamed, update both `PRECACHE_ASSETS` in `sw.js` and `coreAssets` in `checkForAppUpdates()` in `app.js`.
- Whenever you bump `CACHE_NAME` in `sw.js` (or make user-facing changes), add a concise summary of the change under the corresponding `1.4.0.X` heading (or `[Unreleased]`) in `CHANGELOG.md` with today's date.

## Firestore Schema, Rules & Sync Boundaries
- `firestore.rules` enforces strict `hasOnlyAllowedFields` checks on `/users/{userId}`. Any new or renamed top-level field written in `firebase-sync.js` must also be updated in `firestore.rules` and deployed, and checked against `scripts/cleanup-guests.mjs` if it affects `accountType` or `updatedAt`.
- `LOCAL_ONLY_STATE_KEYS` in `firebase-sync.js` (`collapsedCards`, `activeDecision`, `activeListId`, `calendarView`) are intentionally excluded from cloud sync.
- Guest mode is intentionally local-only (stored in `localStorage` without anonymous Firebase Auth or `/users/{uid}` Firestore sync); signed-in accounts (`google` / `username`) use a single `getDoc` read on attach and focus refresh without an `onSnapshot` listener.

## Verification
- After editing `.js` files (`app.js`, `firebase-sync.js`, `sw.js`), run `node --check <file>` to verify syntax.
