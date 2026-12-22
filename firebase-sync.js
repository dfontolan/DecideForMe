/**
 * DecideForMe — Firebase Authentication & Cloud Firestore Sync
 */
import { initializeApp } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-app.js";
import {
  getAuth,
  initializeAuth,
  indexedDBLocalPersistence,
  browserLocalPersistence,
  browserPopupRedirectResolver,
  GoogleAuthProvider,
  EmailAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  reauthenticateWithPopup,
  reauthenticateWithCredential,
  deleteUser,
  signOut as firebaseSignOut
} from "https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js";
import {
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  doc,
  getDoc,
  setDoc,
  deleteDoc,
  increment,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/11.6.0/firebase-firestore.js";
import {
  getAnalytics,
  isSupported as isAnalyticsSupported,
  logEvent,
  setUserProperties,
  setUserId
} from "https://www.gstatic.com/firebasejs/11.6.0/firebase-analytics.js";
import {
  initSocial,
  onAuthUserChanged,
  cleanupSocialAccountData
} from "./firebase-social.js";

const firebaseConfig = {
  projectId: "decideforme-55674",
  appId: "1:1042936516436:web:c516f128335377314f82c1",
  storageBucket: "decideforme-55674.firebasestorage.app",
  apiKey: "AIzaSyAgPplLXWk7aYVPedG2WLpGtQcDa0ksiXQ",
  authDomain: "decideforme-55674.firebaseapp.com",
  messagingSenderId: "1042936516436",
  measurementId: "G-CM5VFFWF7S"
};

const FIREBASE_AUTH_STORAGE_KEY = `firebase:authUser:${firebaseConfig.apiKey}:[DEFAULT]`;

/**
 * Migrate any existing Firebase Auth session from IndexedDB to localStorage
 * before initializing Auth with browserLocalPersistence as primary storage.
 * Prevents one-time sign-out on upgrade and avoids IndexedDB cold-start flakiness in PWAs.
 */
async function migrateAuthPersistenceToLocalStorage() {
  try {
    if (typeof localStorage === "undefined" || localStorage.getItem(FIREBASE_AUTH_STORAGE_KEY)) {
      return;
    }
    if (typeof indexedDB === "undefined") return;

    await Promise.race([
      new Promise((resolve) => {
        try {
          const openReq = indexedDB.open("firebaseLocalStorageDb");
          openReq.onerror = () => resolve();
          openReq.onblocked = () => resolve();
          openReq.onsuccess = () => {
            const idb = openReq.result;
            try {
              if (!idb.objectStoreNames.contains("firebaseLocalStorage")) {
                idb.close();
                resolve();
                return;
              }
              const tx = idb.transaction("firebaseLocalStorage", "readonly");
              const store = tx.objectStore("firebaseLocalStorage");
              const getReq = store.get(FIREBASE_AUTH_STORAGE_KEY);
              getReq.onsuccess = () => {
                const record = getReq.result;
                if (record && record.value && typeof record.value === "object" && record.value.uid) {
                  try {
                    localStorage.setItem(FIREBASE_AUTH_STORAGE_KEY, JSON.stringify(record.value));
                  } catch {
                    // Ignore storage quota errors
                  }
                }
                idb.close();
                resolve();
              };
              getReq.onerror = () => {
                idb.close();
                resolve();
              };
            } catch {
              idb.close();
              resolve();
            }
          };
        } catch {
          resolve();
        }
      }),
      new Promise((resolve) => setTimeout(resolve, 1000))
    ]);
  } catch {
    // Ignore migration errors
  }
}

const app = initializeApp(firebaseConfig);
await migrateAuthPersistenceToLocalStorage();
let auth;
try {
  auth = initializeAuth(app, {
    persistence: [browserLocalPersistence, indexedDBLocalPersistence],
    popupRedirectResolver: browserPopupRedirectResolver
  });
} catch {
  auth = getAuth(app);
}
const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: "select_account" });

let analytics = null;
isAnalyticsSupported()
  .then((supported) => {
    if (supported) {
      analytics = getAnalytics(app);
      syncAnalyticsUser(currentUser);
    }
  })
  .catch(() => {});

let db;
try {
  db = initializeFirestore(app, {
    localCache: persistentLocalCache({
      tabManager: persistentMultipleTabManager()
    })
  });
} catch (err) {
  db = getFirestore(app);
}
initSocial({ firestore: db });

const USER_SYNC_COOLDOWN_MS = 5 * 60 * 1000;

let currentUser = null;
let lastUserSyncAt = 0;
let activeUserRefreshPromise = null;
let saveTimer = null;
let pendingState = null;
let activeFlushPromise = null;
let lastSyncedJson = "";
let pendingPreSignInLocalState = null;
let isExplicitSignOut = false;
let attachGeneration = 0;
let initialAuthResolved = false;

const AUTH_OWNER_KEY = "decideForMe_authOwner_v1";

function getExpectedAuthOwner() {
  try {
    const raw = localStorage.getItem(AUTH_OWNER_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" && parsed.uid ? parsed : null;
  } catch {
    return null;
  }
}

function setExpectedAuthOwner(user) {
  try {
    if (!user || user.isAnonymous) return;
    localStorage.setItem(
      AUTH_OWNER_KEY,
      JSON.stringify({ uid: user.uid, accountType: getAccountType(user) })
    );
  } catch {
    // Ignore storage errors
  }
}

function clearExpectedAuthOwner() {
  try {
    localStorage.removeItem(AUTH_OWNER_KEY);
  } catch {
    // Ignore storage errors
  }
}

let sessionBannerBound = false;
let sessionBannerAccountType = null;
const SESSION_EXPIRED_GRACE_MS = 2000;
let sessionExpiredTimer = null;

function clearSessionExpiredTimer() {
  if (sessionExpiredTimer) {
    clearTimeout(sessionExpiredTimer);
    sessionExpiredTimer = null;
  }
}

function bindSessionExpiredBanner() {
  if (sessionBannerBound) return;
  const banner = document.getElementById("session-expired-banner");
  const signInBtn = document.getElementById("btn-session-banner-signin");
  const closeBtn = document.getElementById("btn-session-banner-close");
  if (!banner) return;
  sessionBannerBound = true;

  signInBtn?.addEventListener("click", () => {
    if (sessionBannerAccountType === "google") {
      signInWithGoogle();
    } else {
      window.DecideForMeApp?.openUsernameAuthModal?.();
    }
  });

  closeBtn?.addEventListener("click", () => {
    banner.classList.add("hidden");
  });
}

function showSessionExpiredBanner(accountType) {
  bindSessionExpiredBanner();
  sessionBannerAccountType = accountType || null;
  document.getElementById("session-expired-banner")?.classList.remove("hidden");
}

function hideSessionExpiredBanner() {
  sessionBannerAccountType = null;
  document.getElementById("session-expired-banner")?.classList.add("hidden");
}

const VISIT_STAT_SESSION_KEY = "dfm_visit_stat_counted_v1";

function getLocalStatDateStr(dateObj = new Date()) {
  const year = dateObj.getFullYear();
  const month = String(dateObj.getMonth() + 1).padStart(2, "0");
  const day = String(dateObj.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function incrementDailyStat(fieldName) {
  try {
    const dateStr = getLocalStatDateStr();
    setDoc(
      doc(db, "stats", dateStr),
      {
        [fieldName]: increment(1),
        updatedAt: serverTimestamp()
      },
      { merge: true }
    ).catch(() => {});
  } catch {
    // Ignore stats errors
  }
}

function recordDailyVisitStat(isGuest) {
  try {
    if (typeof sessionStorage !== "undefined") {
      if (sessionStorage.getItem(VISIT_STAT_SESSION_KEY)) return;
      sessionStorage.setItem(VISIT_STAT_SESSION_KEY, "1");
    }
  } catch {
    // Ignore sessionStorage errors
  }
  incrementDailyStat(isGuest ? "guestVisits" : "userVisits");
}

function notifyToast(msg) {
  if (window.DecideForMeApp && typeof window.DecideForMeApp.showToast === "function") {
    window.DecideForMeApp.showToast(msg);
  }
}

function syncAnalyticsUser(user) {
  if (!analytics) return;
  try {
    setUserId(analytics, user && !user.isAnonymous ? user.uid : null);
    setUserProperties(analytics, {
      account_type: getAccountType(user)
    });
  } catch {
    // Ignore analytics errors
  }
}

function trackEvent(eventName, params = {}) {
  const isGuest = !currentUser || currentUser.isAnonymous;
  const STAT_FIELD_BY_EVENT = {
    decide_spin: isGuest ? "guestSpins" : "userSpins",
    activity_completed: isGuest ? "guestCompletions" : "userCompletions",
    daily_completed: isGuest ? "guestCompletions" : "userCompletions",
    todo_completed: isGuest ? "guestCompletions" : "userCompletions",
    procrastination_completed: isGuest ? "guestCompletions" : "userCompletions",
    daily_star_earned: isGuest ? "guestActions" : "userActions",
    todo_added: isGuest ? "guestActions" : "userActions",
    activity_added: isGuest ? "guestActions" : "userActions",
    list_created: isGuest ? "guestActions" : "userActions",
    pwa_installed: isGuest ? "guestActions" : "userActions"
  };
  const statField = STAT_FIELD_BY_EVENT[eventName];
  if (statField) {
    incrementDailyStat(statField);
  }

  if (!analytics) return;
  try {
    logEvent(analytics, eventName, {
      account_type: getAccountType(currentUser),
      ...params
    });
  } catch {
    // Ignore analytics errors
  }
}

function sanitizeForFirestore(obj) {
  return JSON.parse(JSON.stringify(obj));
}

const LOCAL_ONLY_STATE_KEYS = [
  "collapsedCards",
  "activeDecision",
  "activeListId",
  "calendarView"
];

function sanitizeCloudState(obj) {
  if (!obj || typeof obj !== "object") return {};
  const shallow = { ...obj };
  for (const key of LOCAL_ONLY_STATE_KEYS) {
    delete shallow[key];
  }
  return JSON.parse(JSON.stringify(shallow));
}

function serializeCloudState(obj) {
  if (!obj || typeof obj !== "object") return "{}";
  const shallow = { ...obj };
  for (const key of LOCAL_ONLY_STATE_KEYS) {
    delete shallow[key];
  }
  return JSON.stringify(shallow);
}

const CRYPTO_PEPPER = "DecideForMe-Sync-v1-2026";
const CRYPTO_VERSION = 1;
const SW_CACHE_PREFIX = "decide-for-me-pwa-";
const cryptoKeyCache = new Map();

async function getActiveSwCacheVersion() {
  if (typeof caches === "undefined") return null;
  try {
    const keys = await caches.keys();
    const matching = keys.filter((key) => key.startsWith(SW_CACHE_PREFIX));
    if (matching.length === 0) return null;
    if (matching.length === 1) return matching[0];
    matching.sort((a, b) => {
      const numA = parseInt(a.replace(SW_CACHE_PREFIX, "").replace(/\D/g, ""), 10) || 0;
      const numB = parseInt(b.replace(SW_CACHE_PREFIX, "").replace(/\D/g, ""), 10) || 0;
      return numB - numA;
    });
    return matching[0];
  } catch {
    return null;
  }
}

function bytesToBase64(bytes) {
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64ToBytes(b64) {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function getUserCryptoKey(uid) {
  if (cryptoKeyCache.has(uid)) {
    return cryptoKeyCache.get(uid);
  }
  const encoder = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    encoder.encode(`${CRYPTO_PEPPER}:${uid}`),
    "PBKDF2",
    false,
    ["deriveKey"]
  );
  const key = await crypto.subtle.deriveKey(
    {
      name: "PBKDF2",
      salt: encoder.encode(`dfm-salt:${uid}`),
      iterations: 10000,
      hash: "SHA-256"
    },
    keyMaterial,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
  cryptoKeyCache.set(uid, key);
  return key;
}

async function encryptStatePayload(uid, stateOrJson) {
  const key = await getUserCryptoKey(uid);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const jsonStr = typeof stateOrJson === "string" ? stateOrJson : JSON.stringify(stateOrJson);
  const encoded = new TextEncoder().encode(jsonStr);
  const cipherBuffer = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    encoded
  );
  return {
    payload: bytesToBase64(new Uint8Array(cipherBuffer)),
    iv: bytesToBase64(iv),
    v: CRYPTO_VERSION
  };
}

async function decryptCloudData(uid, cloudData) {
  if (!cloudData || typeof cloudData !== "object") return null;
  if (typeof cloudData.payload === "string" && typeof cloudData.iv === "string") {
    const key = await getUserCryptoKey(uid);
    const iv = base64ToBytes(cloudData.iv);
    const cipherBytes = base64ToBytes(cloudData.payload);
    const plainBuffer = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv },
      key,
      cipherBytes
    );
    return JSON.parse(new TextDecoder().decode(plainBuffer));
  }
  if (cloudData.state && typeof cloudData.state === "object") {
    return cloudData.state;
  }
  return null;
}

function setSyncStatus(status, detail = "") {
  const dot = document.getElementById("account-sync-dot");
  const statusEl = document.getElementById("account-sync-status");
  if (dot) {
    dot.dataset.status = status;
  }
  if (statusEl) {
    statusEl.textContent = detail || (
      status === "synced" ? "Cloud synced" :
      status === "syncing" ? "Syncing..." :
      status === "error" ? "Sync paused (offline)" :
      "Connecting..."
    );
  }
}

const INTERNAL_EMAIL_DOMAIN = "users.decideforme.app";

function getAccountType(user) {
  if (!user || user.isAnonymous) return "guest";
  if (user.email && user.email.endsWith(`@${INTERNAL_EMAIL_DOMAIN}`)) {
    return "username";
  }
  return "google";
}

function usernameToInternalEmail(rawUsername) {
  const normalized = String(rawUsername || "").trim().toLowerCase();
  if (!/^[a-z0-9._-]{5,24}$/.test(normalized)) {
    throw new Error("Username must be 5–24 characters (letters, numbers, ., _, -).");
  }
  return {
    username: normalized,
    internalEmail: `${normalized}@${INTERNAL_EMAIL_DOMAIN}`
  };
}

function updateAccountUI(user) {
  const labelEl = document.getElementById("account-btn-label");
  const titleEl = document.getElementById("account-user-title");
  const subtitleEl = document.getElementById("account-user-subtitle");
  const googleBtn = document.getElementById("btn-google-signin");
  const usernameBtn = document.getElementById("btn-username-signin");
  const signOutBtn = document.getElementById("btn-google-signout");
  const deleteAccountBtn = document.getElementById("btn-delete-account");

  const accountType = getAccountType(user);
  const isSignedInAccount = accountType === "google" || accountType === "username";
  if (deleteAccountBtn) {
    deleteAccountBtn.classList.toggle("hidden", !isSignedInAccount);
  }

  if (!user || accountType === "guest") {
    if (labelEl) labelEl.textContent = "Guest";
    if (titleEl) titleEl.textContent = "Guest Mode";
    if (subtitleEl) {
      subtitleEl.textContent = "Local only • Sign in to back up & sync across devices";
    }
    if (googleBtn) googleBtn.classList.remove("hidden");
    if (usernameBtn) usernameBtn.classList.remove("hidden");
    if (signOutBtn) signOutBtn.classList.add("hidden");
    if (!user) {
      setSyncStatus("offline", "Local only");
    }
    return;
  }

  if (accountType === "username") {
    const username = (user.email || "user").split("@")[0];
    if (labelEl) labelEl.textContent = username;
    if (titleEl) titleEl.textContent = username;
    if (subtitleEl) subtitleEl.textContent = "Private account (no email)";
    if (googleBtn) googleBtn.classList.add("hidden");
    if (usernameBtn) usernameBtn.classList.add("hidden");
    if (signOutBtn) signOutBtn.classList.remove("hidden");
  } else {
    const firstName = (user.displayName || user.email || "Account").split(" ")[0];
    if (labelEl) labelEl.textContent = firstName;
    if (titleEl) titleEl.textContent = user.displayName || "Google Account";
    if (subtitleEl) subtitleEl.textContent = user.email || "Synced";
    if (googleBtn) googleBtn.classList.add("hidden");
    if (usernameBtn) usernameBtn.classList.add("hidden");
    if (signOutBtn) signOutBtn.classList.remove("hidden");
  }
}

const DEFAULT_DAILY_TASKS_SIGNATURE = JSON.stringify([
  { id: "daily_1", title: "Make bed", doneToday: false },
  { id: "daily_2", title: "Drink 2L water", doneToday: false },
  { id: "daily_3", title: "Take vitamins", doneToday: false }
]);

const DEFAULT_LISTS_SIGNATURE = JSON.stringify([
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
]);

function isUntouchedDefaultState(s) {
  if (!s || typeof s !== "object") return true;
  const hasLogs = Array.isArray(s.logs) && s.logs.length > 0;
  const hasScheduled = Array.isArray(s.scheduledTasks) && s.scheduledTasks.length > 0;
  const hasProc = Array.isArray(s.procrastinationTasks) && s.procrastinationTasks.length > 0;
  const hasStars = s.dailyStarsByDate && Object.keys(s.dailyStarsByDate).length > 0;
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

const TOMBSTONE_TTL_MS = 60 * 24 * 60 * 60 * 1000;

function mergeDeletedIds(cloudDeleted = {}, localDeleted = {}) {
  const cutoff = Date.now() - TOMBSTONE_TTL_MS;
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

function mergeById(primary = [], secondary = [], deletedIds = {}) {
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

function mergeLists(cloudLists = [], localLists = [], deletedIds = {}) {
  const byId = new Map();
  cloudLists.forEach((l) => {
    if (l && l.id && !deletedIds[l.id]) {
      const items = Array.isArray(l.items)
        ? l.items.filter((i) => i && i.id && !deletedIds[i.id])
        : [];
      byId.set(l.id, { ...l, items });
    }
  });
  localLists.forEach((l) => {
    if (!l || !l.id || deletedIds[l.id]) return;
    const localItems = Array.isArray(l.items)
      ? l.items.filter((i) => i && i.id && !deletedIds[i.id])
      : [];
    if (!byId.has(l.id)) {
      byId.set(l.id, { ...l, items: localItems });
    } else {
      const existing = byId.get(l.id);
      existing.items = mergeById(existing.items, localItems, deletedIds);
    }
  });
  return Array.from(byId.values());
}

function mergeLocalAndCloudState(
  localState,
  cloudState,
  preferLocal = false,
  { allowLocalResetOverride = true } = {}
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

  const deletedIds = mergeDeletedIds(cleanCloud.deletedIds, cleanLocal.deletedIds);
  const primary = preferLocal ? cleanLocal : cleanCloud;
  const secondary = preferLocal ? cleanCloud : cleanLocal;

  const mergedStars = {};
  const rawStars = { ...(secondary.dailyStarsByDate || {}), ...(primary.dailyStarsByDate || {}) };
  for (const [dateKey, val] of Object.entries(rawStars)) {
    if (val && !deletedIds[`star_${dateKey}`]) {
      mergedStars[dateKey] = val;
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

  return {
    ...primary,
    deletedIds,
    resetAt: cloudResetAt,
    lists: mergeLists(primary.lists, secondary.lists, deletedIds),
    dailyTasks: mergeById(primary.dailyTasks, secondary.dailyTasks, deletedIds),
    scheduledTasks: mergeById(primary.scheduledTasks, secondary.scheduledTasks, deletedIds),
    procrastinationTasks: mergeById(
      primary.procrastinationTasks,
      secondary.procrastinationTasks,
      deletedIds
    ),
    logs: mergeById(primary.logs, secondary.logs, deletedIds).sort(
      (a, b) => new Date(a.timestamp || 0) - new Date(b.timestamp || 0)
    ),
    dailyStarsByDate: mergedStars,
    dailyNotesByDate: mergedNotes,
    rerollsByDate: mergedRerolls,
    travelMode: Boolean(primary.travelMode),
    travelDatesByDate: mergedTravelDates
  };
}

async function writeStateToFirestore(user, stateOrJson, forceMetadataUpdate = false) {
  if (!user) return;
  const json = typeof stateOrJson === "string" ? stateOrJson : serializeCloudState(stateOrJson);
  if (json === lastSyncedJson && !forceMetadataUpdate) {
    setSyncStatus("synced");
    return;
  }
  const prevSyncedJson = lastSyncedJson;
  lastSyncedJson = json;
  setSyncStatus("syncing");
  try {
    const [encrypted, swCacheVersion] = await Promise.all([
      encryptStatePayload(user.uid, json),
      getActiveSwCacheVersion()
    ]);
    const docData = {
      ...encrypted,
      accountType: getAccountType(user),
      updatedAt: serverTimestamp()
    };
    if (swCacheVersion) {
      docData.swCacheVersion = swCacheVersion;
    }
    await setDoc(doc(db, "users", user.uid), docData);
    lastUserSyncAt = Date.now();
    setSyncStatus("synced");
  } catch (err) {
    if (lastSyncedJson === json) {
      lastSyncedJson = prevSyncedJson;
    }
    throw err;
  }
}

function scheduleSave(stateObj) {
  if (!currentUser) {
    const expectedOwner = getExpectedAuthOwner();
    if (expectedOwner && expectedOwner.accountType !== "guest") {
      setSyncStatus("offline", "Session expired");
      return;
    }
    setSyncStatus("offline", "Local only");
    return;
  }
  const json = serializeCloudState(stateObj);
  if (json === lastSyncedJson && !pendingState) {
    return;
  }
  pendingState = json;
  setSyncStatus("syncing");
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveTimer = null;
    flushSave();
  }, 3000);
}

function flushSave() {
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  if (activeFlushPromise) {
    return activeFlushPromise;
  }
  if (!currentUser || !pendingState) {
    return Promise.resolve();
  }

  activeFlushPromise = (async () => {
    let inFlight = null;
    try {
      while (currentUser && pendingState) {
        if (saveTimer) {
          clearTimeout(saveTimer);
          saveTimer = null;
        }
        inFlight = pendingState;
        pendingState = null;
        await writeStateToFirestore(currentUser, inFlight);
        inFlight = null;
      }
    } catch (err) {
      if (inFlight && !pendingState) {
        pendingState = inFlight;
      }
      console.warn("Firestore save deferred/failed:", err);
      setSyncStatus("error");
    } finally {
      activeFlushPromise = null;
    }
  })();

  return activeFlushPromise;
}

async function reconcileInitialSnapshot(user, snapshot, preSignInState) {
  const hasPendingLocal = Boolean(saveTimer || pendingState || activeFlushPromise);
  const localLatest = preSignInState || window.DecideForMeApp?.getState();

  if (!snapshot.exists()) {
    if (localLatest) {
      if (saveTimer) {
        clearTimeout(saveTimer);
        saveTimer = null;
      }
      const serializedLocal = serializeCloudState(localLatest);
      try {
        await writeStateToFirestore(user, serializedLocal, true);
        pendingState = null;
      } catch (err) {
        pendingState = serializedLocal;
        throw err;
      }
    } else {
      setSyncStatus("synced");
    }
    return;
  }

  const cloudData = snapshot.data();
  const [cloudState, swCacheVersion] = await Promise.all([
    decryptCloudData(user.uid, cloudData),
    getActiveSwCacheVersion()
  ]);
  const needsEncryptionUpgrade = Boolean(cloudData && !cloudData.payload && cloudData.state);
  const needsSwVersionUpdate = Boolean(
    swCacheVersion && cloudData?.swCacheVersion !== swCacheVersion
  );
  const needsMetadataUpdate =
    cloudData?.accountType !== getAccountType(user) ||
    needsEncryptionUpgrade ||
    needsSwVersionUpdate;

  if (!cloudState) {
    setSyncStatus("synced");
    return;
  }

  const cleanCloud = sanitizeCloudState(cloudState);
  const cleanLocal = localLatest ? sanitizeCloudState(localLatest) : null;
  const merged = mergeLocalAndCloudState(cleanLocal, cleanCloud, hasPendingLocal, {
    allowLocalResetOverride: !preSignInState
  });
  const mergedJson = JSON.stringify(merged);
  const cloudJson = JSON.stringify(cleanCloud);
  const localJson = cleanLocal ? JSON.stringify(cleanLocal) : "";

  lastSyncedJson = cloudJson;
  if (mergedJson !== localJson) {
    window.DecideForMeApp?.applyCloudState(merged);
  }

  if (mergedJson !== cloudJson || needsMetadataUpdate) {
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
    try {
      await writeStateToFirestore(user, mergedJson, needsMetadataUpdate);
      pendingState = null;
    } catch (err) {
      pendingState = mergedJson;
      throw err;
    }
    if (mergedJson !== cloudJson && !hasPendingLocal) {
      notifyToast("Local data merged with your cloud account!");
    }
  } else {
    setSyncStatus("synced");
  }
}

async function attachUserSync(user) {
  const myGen = ++attachGeneration;

  if (!user) {
    setSyncStatus("offline", "Local only");
    return;
  }

  const userRef = doc(db, "users", user.uid);
  const preSignInState = pendingPreSignInLocalState;
  pendingPreSignInLocalState = null;

  setSyncStatus("syncing");

  await user.getIdToken().catch(() => {});
  if (myGen !== attachGeneration || currentUser?.uid !== user.uid) return;

  try {
    const initialSnapshot = await getDoc(userRef);
    if (myGen !== attachGeneration || currentUser?.uid !== user.uid) return;
    lastUserSyncAt = Date.now();
    await reconcileInitialSnapshot(user, initialSnapshot, preSignInState);
  } catch (err) {
    if (myGen !== attachGeneration || currentUser?.uid !== user.uid) return;
    console.warn("Initial Firestore sync error:", err);
    setSyncStatus("error");
  }
}

async function refreshUserFromCloudOnFocus({ force = false } = {}) {
  const user = currentUser;
  if (!user || user.isAnonymous) return;
  if (activeFlushPromise !== null) return;
  if (pendingState !== null || saveTimer !== null) {
    // Retry flushing unsynced local edits first instead of discarding them
    flushSave();
    return;
  }
  if (!force && Date.now() - lastUserSyncAt < USER_SYNC_COOLDOWN_MS) return;
  if (activeUserRefreshPromise) return activeUserRefreshPromise;

  const myGen = attachGeneration;

  activeUserRefreshPromise = (async () => {
    try {
      const snapshot = await getDoc(doc(db, "users", user.uid));
      lastUserSyncAt = Date.now();
      if (myGen !== attachGeneration || currentUser?.uid !== user.uid) return;
      if (saveTimer !== null || pendingState !== null || activeFlushPromise !== null) return;
      if (!snapshot.exists()) return;

      const remoteState = await decryptCloudData(user.uid, snapshot.data());
      if (!remoteState) return;
      const cleanRemote = sanitizeCloudState(remoteState);
      const remoteJson = JSON.stringify(cleanRemote);
      if (remoteJson === lastSyncedJson) return;

      const localLatest = window.DecideForMeApp?.getState();
      const cleanLocal = localLatest ? sanitizeCloudState(localLatest) : null;
      const merged = mergeLocalAndCloudState(cleanLocal, cleanRemote, false);
      const mergedJson = JSON.stringify(merged);

      lastSyncedJson = remoteJson;
      window.DecideForMeApp?.applyCloudState(merged);
      if (mergedJson !== remoteJson) {
        await writeStateToFirestore(user, mergedJson);
      } else {
        setSyncStatus("synced");
      }
    } catch (err) {
      console.warn("Firestore focus refresh error:", err);
    } finally {
      activeUserRefreshPromise = null;
    }
  })();

  return activeUserRefreshPromise;
}

function capturePreSignInGuestState() {
  const expectedOwner = getExpectedAuthOwner();
  const isTrueGuest = !expectedOwner || expectedOwner.accountType === "guest";
  const localSnapshot = (!currentUser || currentUser.isAnonymous) && isTrueGuest
    ? window.DecideForMeApp?.getState()
    : null;
  if (!localSnapshot) return null;
  const sanitized = sanitizeForFirestore(localSnapshot);
  sanitized.resetAt = 0;
  if (isUntouchedDefaultState(sanitized)) return null;
  return sanitized;
}

async function signInWithGoogle() {
  try {
    pendingPreSignInLocalState = capturePreSignInGuestState();

    await signInWithPopup(auth, googleProvider);
    trackEvent("login", { method: "google" });
    notifyToast("Signed in with Google!");
  } catch (err) {
    pendingPreSignInLocalState = null;
    if (err.code === "auth/popup-closed-by-user" || err.code === "auth/cancelled-popup-request") {
      return;
    }
    if (err.code === "auth/unauthorized-domain") {
      notifyToast("Add this domain to Firebase Console → Auth → Authorized domains.");
    } else {
      notifyToast("Google sign-in failed. Please try again.");
    }
    console.error("Google sign-in error:", err);
  }
}

async function signInWithUsername(rawUsername, password, isSignUp) {
  const { username, internalEmail } = usernameToInternalEmail(rawUsername);
  if (!password || password.length < 8) {
    throw new Error(
      isSignUp
        ? "please make me proud, use a better password"
        : "Password must be at least 8 characters."
    );
  }

  pendingPreSignInLocalState = capturePreSignInGuestState();

  try {
    if (isSignUp) {
      await createUserWithEmailAndPassword(auth, internalEmail, password);
      trackEvent("sign_up", { method: "username" });
      notifyToast(`Account "${username}" created!`);
      return;
    }

    await signInWithEmailAndPassword(auth, internalEmail, password);
    trackEvent("login", { method: "username" });
    notifyToast(`Signed in as ${username}!`);
  } catch (err) {
    pendingPreSignInLocalState = null;
    if (err.code === "auth/email-already-in-use") {
      throw new Error("That username is already taken. Try signing in instead.");
    }
    if (
      err.code === "auth/wrong-password" ||
      err.code === "auth/user-not-found" ||
      err.code === "auth/invalid-credential"
    ) {
      throw new Error("Incorrect username or password.");
    }
    if (err.code === "auth/too-many-requests") {
      throw new Error("Too many attempts. Please wait a moment and try again.");
    }
    throw err;
  }
}

async function signOut() {
  try {
    await flushSave();
    if (pendingState) {
      notifyToast("Could not sync your latest changes before signing out. Please reconnect and try again.");
      return;
    }
    isExplicitSignOut = true;
    clearExpectedAuthOwner();
    lastSyncedJson = "";
    lastUserSyncAt = 0;
    await firebaseSignOut(auth);
    window.DecideForMeApp?.resetToDefaultState();
    notifyToast("Signed out. Switched to Local-only Guest mode.");
  } catch (err) {
    isExplicitSignOut = false;
    console.error("Sign out error:", err);
    notifyToast("Could not sign out. Please try again.");
  }
}

function reauthenticateUsernameWithModal(user) {
  return new Promise((resolve) => {
    const modal = document.getElementById("modal-reauth-password");
    const form = document.getElementById("form-reauth-password");
    const input = document.getElementById("input-reauth-password");
    const errorEl = document.getElementById("reauth-password-error");
    const cancelBtn = document.getElementById("btn-reauth-cancel");
    const submitBtn = document.getElementById("btn-reauth-submit");

    if (!modal || !form || !input || !cancelBtn || !submitBtn) {
      resolve(false);
      return;
    }

    input.value = "";
    if (errorEl) {
      errorEl.textContent = "";
      errorEl.classList.add("hidden");
    }
    submitBtn.disabled = false;
    submitBtn.textContent = "Delete Account";
    modal.classList.remove("hidden");
    setTimeout(() => input.focus(), 30);

    const cleanup = () => {
      modal.classList.add("hidden");
      form.removeEventListener("submit", onSubmit);
      cancelBtn.removeEventListener("click", onCancel);
      modal.removeEventListener("click", onBackdrop);
      document.removeEventListener("keydown", onKeydown);
    };

    const onCancel = () => {
      cleanup();
      resolve(false);
    };

    const onBackdrop = (e) => {
      if (e.target === modal) onCancel();
    };

    const onKeydown = (e) => {
      if (e.key === "Escape") onCancel();
    };

    const onSubmit = async (e) => {
      e.preventDefault();
      const password = input.value;
      if (!password) {
        if (errorEl) {
          errorEl.textContent = "Please enter your password.";
          errorEl.classList.remove("hidden");
        }
        return;
      }

      submitBtn.disabled = true;
      submitBtn.textContent = "Verifying...";
      if (errorEl) errorEl.classList.add("hidden");

      try {
        const cred = EmailAuthProvider.credential(user.email, password);
        await reauthenticateWithCredential(user, cred);
        cleanup();
        resolve(true);
      } catch (err) {
        submitBtn.disabled = false;
        submitBtn.textContent = "Delete Account";
        if (errorEl) {
          if (
            err.code === "auth/wrong-password" ||
            err.code === "auth/invalid-credential"
          ) {
            errorEl.textContent = "Incorrect password. Please try again.";
          } else if (err.code === "auth/too-many-requests") {
            errorEl.textContent = "Too many attempts. Please wait a moment and try again.";
          } else {
            errorEl.textContent = err.message || "Could not verify password.";
          }
          errorEl.classList.remove("hidden");
        }
      }
    };

    form.addEventListener("submit", onSubmit);
    cancelBtn.addEventListener("click", onCancel);
    modal.addEventListener("click", onBackdrop);
    document.addEventListener("keydown", onKeydown);
  });
}

async function reauthenticateForDeletion(user) {
  if (getAccountType(user) === "google") {
    await reauthenticateWithPopup(user, googleProvider);
    return true;
  }
  return reauthenticateUsernameWithModal(user);
}

async function deleteAccount() {
  const user = auth.currentUser;
  if (!user || user.isAnonymous) return;

  let deletionStarted = false;

  try {
    const tokenResult = await user.getIdTokenResult(true);
    const issuedAtMs = Date.parse(tokenResult?.issuedAtTime || "");
    const authTimeMs = Date.parse(tokenResult?.authTime || "");
    const serverAuthAgeMs = issuedAtMs - authTimeMs;
    const isRecentLogin =
      Number.isFinite(serverAuthAgeMs) &&
      serverAuthAgeMs >= 0 &&
      serverAuthAgeMs < 2 * 60 * 1000;

    if (!isRecentLogin) {
      const verified = await reauthenticateForDeletion(user);
      if (!verified) {
        notifyToast("Account deletion cancelled.");
        return;
      }
      await user.getIdToken(true);
    }

    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
    pendingState = null;
    if (activeFlushPromise) {
      await activeFlushPromise.catch(() => {});
    }

    deletionStarted = true;
    isExplicitSignOut = true;
    clearExpectedAuthOwner();

    await cleanupSocialAccountData(user.uid);
    await deleteDoc(doc(db, "users", user.uid));

    try {
      await deleteUser(user);
    } catch (authErr) {
      if (authErr.code === "auth/requires-recent-login") {
        const verified = await reauthenticateForDeletion(user);
        if (!verified) {
          isExplicitSignOut = false;
          setExpectedAuthOwner(user);
          notifyToast("Account deletion cancelled.");
          await attachUserSync(user);
          return;
        }
        await cleanupSocialAccountData(user.uid);
        await deleteDoc(doc(db, "users", user.uid));
        await deleteUser(user);
      } else {
        throw authErr;
      }
    }

    lastSyncedJson = "";
    window.DecideForMeApp?.resetToDefaultState();
    notifyToast("Your account and cloud data have been permanently deleted.");
  } catch (err) {
    if (deletionStarted) {
      isExplicitSignOut = false;
      if (auth.currentUser) {
        setExpectedAuthOwner(auth.currentUser);
      }
    }
    if (err.code === "auth/popup-closed-by-user" || err.code === "auth/cancelled-popup-request") {
      notifyToast("Account deletion cancelled.");
      if (deletionStarted && auth.currentUser) {
        await attachUserSync(auth.currentUser);
      }
      return;
    }
    console.error("Delete account error:", err);
    notifyToast("Could not delete account. Please try again.");
    if (deletionStarted && auth.currentUser) {
      await attachUserSync(auth.currentUser);
    }
  }
}

onAuthStateChanged(auth, async (user) => {
  if (user && user.isAnonymous) {
    firebaseSignOut(auth).catch(() => {});
    return;
  }

  if (!user) {
    attachGeneration++;
    currentUser = null;
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
    pendingState = null;
    lastUserSyncAt = 0;

    const expectedOwner = getExpectedAuthOwner();
    if (expectedOwner && expectedOwner.accountType !== "guest" && !isExplicitSignOut) {
      window.DecideForMeApp?.switchStorageScope(`uid_${expectedOwner.uid}`, { resetIfMissing: false });
      setSyncStatus("syncing", "Reconnecting...");
      if (!sessionExpiredTimer) {
        const expectedAccountType = expectedOwner.accountType;
        sessionExpiredTimer = setTimeout(() => {
          sessionExpiredTimer = null;
          if (currentUser || auth.currentUser) return;
          syncAnalyticsUser(null);
          updateAccountUI(null);
          onAuthUserChanged(null).catch(() => {});
          setSyncStatus("offline", "Session expired");
          showSessionExpiredBanner(expectedAccountType);
          if (!initialAuthResolved) {
            initialAuthResolved = true;
            recordDailyVisitStat(false);
          }
        }, SESSION_EXPIRED_GRACE_MS);
      }
      return;
    }

    clearSessionExpiredTimer();
    syncAnalyticsUser(null);
    updateAccountUI(null);
    onAuthUserChanged(null).catch(() => {});
    hideSessionExpiredBanner();

    isExplicitSignOut = false;
    window.DecideForMeApp?.switchStorageScope("guest", { resetIfMissing: false });
    setSyncStatus("offline", "Local only");
    if (!initialAuthResolved) {
      initialAuthResolved = true;
      recordDailyVisitStat(true);
    }
    return;
  }

  clearSessionExpiredTimer();
  isExplicitSignOut = false;
  currentUser = user;
  hideSessionExpiredBanner();
  setExpectedAuthOwner(user);
  window.DecideForMeApp?.switchStorageScope(`uid_${user.uid}`, { resetIfMissing: false });
  if (!initialAuthResolved) {
    initialAuthResolved = true;
    recordDailyVisitStat(false);
  }
  syncAnalyticsUser(user);
  updateAccountUI(user);
  onAuthUserChanged(user).catch(() => {});
  await attachUserSync(user);
});

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") {
    flushSave();
  } else if (document.visibilityState === "visible") {
    refreshUserFromCloudOnFocus();
  }
});
window.addEventListener("focus", () => {
  refreshUserFromCloudOnFocus();
});
window.addEventListener("online", () => {
  if (!currentUser) return;
  if (pendingState) {
    flushSave();
  } else {
    refreshUserFromCloudOnFocus();
  }
});
window.addEventListener("beforeunload", () => {
  flushSave();
});

window.DecideForMeCloud = {
  scheduleSave,
  flushSave,
  refreshFromCloud: refreshUserFromCloudOnFocus,
  trackEvent,
  signInWithGoogle,
  signInWithUsername,
  signOut,
  deleteAccount
};
