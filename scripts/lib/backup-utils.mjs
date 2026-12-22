/**
 * DecideForMe — Shared Firestore Backup, Crypto & Rollback Utilities
 *
 * Pure helpers (no Firebase Admin initialization) so they can be unit-tested
 * directly with `node --test`.
 */

import {
  webcrypto,
  randomBytes,
  scryptSync,
  createCipheriv,
  createDecipheriv
} from "node:crypto";
import { gzipSync, gunzipSync } from "node:zlib";

// Must match firebase-sync.js exactly so restored docs decrypt seamlessly in the PWA
export const CRYPTO_PEPPER = "DecideForMe-Sync-v1-2026";
export const CRYPTO_VERSION = 1;
export const INTERNAL_EMAIL_DOMAIN = "users.decideforme.app";
export const BACKUP_SCHEMA_VERSION = 1;
export const ENCRYPTED_ARCHIVE_FORMAT = "dfm-backup-enc-v1";

export const BACKUP_COLLECTIONS = [
  "users",
  "dailyStatus",
  "friendCodes",
  "friendships",
  "nudges",
  "stats"
];

const subtle = webcrypto.subtle;

/**
 * Recursively converts Firestore values (including Timestamp / Date) into
 * JSON-safe plain objects while preserving Timestamp precision.
 */
export function serializeFirestoreValue(value) {
  if (value === null || value === undefined) return value;
  if (
    typeof value === "object" &&
    typeof value.seconds === "number" &&
    typeof value.nanoseconds === "number" &&
    typeof value.toMillis === "function"
  ) {
    return {
      __firestoreTimestamp: true,
      seconds: value.seconds,
      nanoseconds: value.nanoseconds
    };
  }
  if (value instanceof Date) {
    return {
      __firestoreDate: true,
      iso: value.toISOString()
    };
  }
  if (Array.isArray(value)) {
    return value.map((item) => serializeFirestoreValue(item));
  }
  if (typeof value === "object") {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (v !== undefined) {
        out[k] = serializeFirestoreValue(v);
      }
    }
    return out;
  }
  return value;
}

/**
 * Recursively reconstructs Firestore Timestamp / Date values from a serialized backup.
 * Pass `TimestampClass` (from `firebase-admin/firestore`) or a compatible constructor
 * with `(seconds, nanoseconds)`.
 */
export function deserializeFirestoreValue(value, TimestampClass = null) {
  if (value === null || value === undefined) return value;
  if (Array.isArray(value)) {
    return value.map((item) => deserializeFirestoreValue(item, TimestampClass));
  }
  if (typeof value === "object") {
    if (
      value.__firestoreTimestamp === true &&
      typeof value.seconds === "number" &&
      typeof value.nanoseconds === "number"
    ) {
      if (TimestampClass) {
        return new TimestampClass(value.seconds, value.nanoseconds);
      }
      return new Date(value.seconds * 1000 + Math.floor(value.nanoseconds / 1e6));
    }
    if (value.__firestoreDate === true && typeof value.iso === "string") {
      return new Date(value.iso);
    }
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = deserializeFirestoreValue(v, TimestampClass);
    }
    return out;
  }
  return value;
}

/**
 * Derives the per-user AES-256-GCM CryptoKey matching firebase-sync.js.
 */
async function deriveUserCryptoKey(uid) {
  const encoder = new TextEncoder();
  const keyMaterial = await subtle.importKey(
    "raw",
    encoder.encode(`${CRYPTO_PEPPER}:${uid}`),
    "PBKDF2",
    false,
    ["deriveKey"]
  );
  return subtle.deriveKey(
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
}

/**
 * Decrypts a `users/{uid}` Firestore document (supports both v1 encrypted format
 * and legacy plaintext `state` format).
 */
export async function decryptUserDoc(uid, docData) {
  if (!docData || typeof docData !== "object") return null;
  if (typeof docData.payload === "string" && typeof docData.iv === "string") {
    const key = await deriveUserCryptoKey(uid);
    const iv = Buffer.from(docData.iv, "base64");
    const cipherBytes = Buffer.from(docData.payload, "base64");
    const plainBuffer = await subtle.decrypt(
      { name: "AES-GCM", iv },
      key,
      cipherBytes
    );
    return JSON.parse(new TextDecoder().decode(plainBuffer));
  }
  if (docData.state && typeof docData.state === "object") {
    return JSON.parse(JSON.stringify(docData.state));
  }
  return null;
}

/**
 * Encrypts a user app state object into `{ payload, iv, v: 1 }` matching firebase-sync.js.
 */
export async function encryptUserDoc(uid, stateObj) {
  const key = await deriveUserCryptoKey(uid);
  const iv = randomBytes(12);
  const jsonStr = typeof stateObj === "string" ? stateObj : JSON.stringify(stateObj);
  const encoded = new TextEncoder().encode(jsonStr);
  const cipherBuffer = await subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    encoded
  );
  return {
    payload: Buffer.from(cipherBuffer).toString("base64"),
    iv: iv.toString("base64"),
    v: CRYPTO_VERSION
  };
}

/**
 * Compresses (gzip) and optionally encrypts (AES-256-GCM + scrypt) a backup object.
 */
export function encodeBackupArchive(backupObj, passphrase = "") {
  const jsonBuf = Buffer.from(JSON.stringify(backupObj), "utf8");
  const gzBuf = gzipSync(jsonBuf, { level: 9 });

  if (!passphrase) {
    return { buffer: gzBuf, encrypted: false };
  }

  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const key = scryptSync(passphrase, salt, 32);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([cipher.update(gzBuf), cipher.final()]);
  const tag = cipher.getAuthTag();

  const envelope = {
    format: ENCRYPTED_ARCHIVE_FORMAT,
    kdf: "scrypt",
    salt: salt.toString("base64"),
    iv: iv.toString("base64"),
    tag: tag.toString("base64"),
    data: ciphertext.toString("base64")
  };

  return {
    buffer: Buffer.from(JSON.stringify(envelope), "utf8"),
    encrypted: true
  };
}

/**
 * Decodes a backup archive buffer (supports encrypted `.json.gz.enc`,
 * plain gzipped `.json.gz`, and raw `.json`).
 */
export function decodeBackupArchive(fileBuf, passphrase = "") {
  if (!Buffer.isBuffer(fileBuf) || fileBuf.length === 0) {
    throw new Error("Backup file is empty.");
  }

  // Check gzip magic header (1f 8b)
  if (fileBuf.length >= 2 && fileBuf[0] === 0x1f && fileBuf[1] === 0x8b) {
    const jsonStr = gunzipSync(fileBuf).toString("utf8");
    return JSON.parse(jsonStr);
  }

  const text = fileBuf.toString("utf8");
  const parsed = JSON.parse(text);

  if (parsed && parsed.format === ENCRYPTED_ARCHIVE_FORMAT) {
    if (!passphrase) {
      throw new Error(
        "Backup is encrypted. Set BACKUP_ENCRYPTION_KEY or pass --key <passphrase>."
      );
    }
    const salt = Buffer.from(parsed.salt, "base64");
    const iv = Buffer.from(parsed.iv, "base64");
    const tag = Buffer.from(parsed.tag, "base64");
    const ciphertext = Buffer.from(parsed.data, "base64");
    const key = scryptSync(passphrase, salt, 32);
    const decipher = createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAuthTag(tag);
    let gzBuf;
    try {
      gzBuf = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    } catch {
      throw new Error("Failed to decrypt backup archive (wrong BACKUP_ENCRYPTION_KEY or corrupted file).");
    }
    return JSON.parse(gunzipSync(gzBuf).toString("utf8"));
  }

  return parsed;
}

/**
 * Resolves a user identifier (UID, 6-digit friend code, email, or username)
 * against a backup snapshot's `collections` and `authDirectory`.
 */
export function resolveUserInBackup(backup, query) {
  const q = String(query || "").trim();
  if (!q) return null;

  const users = backup?.collections?.users || {};
  const friendCodes = backup?.collections?.friendCodes || {};
  const authDir = backup?.authDirectory || {};

  // 1. Exact UID match
  if (users[q] || authDir[q]) {
    return { uid: q, matchedBy: "uid", auth: authDir[q] || null };
  }

  // 2. 6-digit friend code match
  if (/^[0-9]{6}$/.test(q) && friendCodes[q]?.uid) {
    const uid = friendCodes[q].uid;
    return {
      uid,
      matchedBy: "friendCode",
      friendCode: q,
      displayName: friendCodes[q].displayName || null,
      auth: authDir[uid] || null
    };
  }

  // 3. Email or username match (case-insensitive)
  const lower = q.toLowerCase();
  const internalEmail = lower.includes("@") ? lower : `${lower}@${INTERNAL_EMAIL_DOMAIN}`;
  for (const [uid, info] of Object.entries(authDir)) {
    const email = String(info?.email || "").toLowerCase();
    if (email && (email === lower || email === internalEmail)) {
      return {
        uid,
        matchedBy: email === lower ? "email" : "username",
        auth: info
      };
    }
  }

  // 4. Display name fallback in friendCodes (case-insensitive exact match)
  for (const [code, fc] of Object.entries(friendCodes)) {
    if (String(fc?.displayName || "").trim().toLowerCase() === lower && fc?.uid) {
      return {
        uid: fc.uid,
        matchedBy: "friendDisplayName",
        friendCode: code,
        displayName: fc.displayName,
        auth: authDir[fc.uid] || null
      };
    }
  }

  return null;
}

/**
 * Full single-user rollback state builder.
 * Bumps `resetAt = nowMs` so `mergeLocalAndCloudState()` on every user device
 * adopts `cleanCloud` cleanly instead of re-applying stale local state or `deletedIds`.
 */
export function buildFullRollbackState(backupState, nowMs = Date.now()) {
  if (!backupState || typeof backupState !== "object") {
    throw new Error("Backup state is missing or invalid.");
  }
  const cloned = JSON.parse(JSON.stringify(backupState));
  const prevResetAt = typeof cloned.resetAt === "number" ? cloned.resetAt : 0;
  cloned.resetAt = Math.max(nowMs, prevResetAt + 1);
  return cloned;
}

/**
 * Streak & history-only merge builder.
 * Preserves newer tasks, lists, notes, and preferences from `liveState`, while
 * restoring lost streak-affecting history (`dailyStarsByDate`, `logs`,
 * `travelDatesByDate`, and `scheduledTasks[].completedDates`) from `backupState`
 * and clearing conflicting `deletedIds` tombstones.
 * Bumps `resetAt = nowMs` so devices replace their local cache with the merged state.
 */
export function buildStreakOnlyMergedState(liveState, backupState, nowMs = Date.now()) {
  if (!backupState || typeof backupState !== "object") {
    throw new Error("Backup state is missing or invalid.");
  }
  if (!liveState || typeof liveState !== "object") {
    return buildFullRollbackState(backupState, nowMs);
  }

  const merged = JSON.parse(JSON.stringify(liveState));
  const backup = JSON.parse(JSON.stringify(backupState));

  const deletedIds =
    merged.deletedIds && typeof merged.deletedIds === "object" ? { ...merged.deletedIds } : {};

  // 1. Restore missing dailyStarsByDate
  const mergedStars =
    merged.dailyStarsByDate && typeof merged.dailyStarsByDate === "object"
      ? { ...merged.dailyStarsByDate }
      : {};
  const backupStars =
    backup.dailyStarsByDate && typeof backup.dailyStarsByDate === "object"
      ? backup.dailyStarsByDate
      : {};
  for (const [dateStr, val] of Object.entries(backupStars)) {
    if (val) {
      mergedStars[dateStr] = val;
      delete deletedIds[`star_${dateStr}`];
    }
  }
  merged.dailyStarsByDate = mergedStars;

  // 2. Restore missing travelDatesByDate
  const mergedTravel =
    merged.travelDatesByDate && typeof merged.travelDatesByDate === "object"
      ? { ...merged.travelDatesByDate }
      : {};
  const backupTravel =
    backup.travelDatesByDate && typeof backup.travelDatesByDate === "object"
      ? backup.travelDatesByDate
      : {};
  for (const [dateStr, val] of Object.entries(backupTravel)) {
    if (val) {
      mergedTravel[dateStr] = true;
      delete deletedIds[`travel_${dateStr}`];
    }
  }
  merged.travelDatesByDate = mergedTravel;

  // 3. Merge missing logs by id (sorted chronologically by timestamp)
  const liveLogs = Array.isArray(merged.logs) ? merged.logs : [];
  const backupLogs = Array.isArray(backup.logs) ? backup.logs : [];
  const logById = new Map();
  for (const log of liveLogs) {
    if (log && log.id) logById.set(log.id, log);
  }
  for (const log of backupLogs) {
    if (log && log.id && !logById.has(log.id)) {
      logById.set(log.id, log);
      delete deletedIds[log.id];
    }
  }
  merged.logs = Array.from(logById.values()).sort(
    (a, b) => new Date(a.timestamp || 0) - new Date(b.timestamp || 0)
  );

  // 4. Union completedDates on matching scheduledTasks so past days qualify for streaks
  const backupSchedById = new Map(
    (Array.isArray(backup.scheduledTasks) ? backup.scheduledTasks : [])
      .filter((t) => t && t.id)
      .map((t) => [t.id, t])
  );
  if (Array.isArray(merged.scheduledTasks)) {
    merged.scheduledTasks = merged.scheduledTasks.map((task) => {
      if (!task || !task.id || !backupSchedById.has(task.id)) return task;
      const bTask = backupSchedById.get(task.id);
      if (!bTask.completedDates || typeof bTask.completedDates !== "object") return task;
      const combined = { ...(task.completedDates || {}) };
      for (const [dateStr, done] of Object.entries(bTask.completedDates)) {
        if (done) combined[dateStr] = true;
      }
      return { ...task, completedDates: combined };
    });
  }

  merged.deletedIds = deletedIds;

  const prevResetAt = Math.max(
    typeof merged.resetAt === "number" ? merged.resetAt : 0,
    typeof backup.resetAt === "number" ? backup.resetAt : 0
  );
  merged.resetAt = Math.max(nowMs, prevResetAt + 1);

  return merged;
}

/**
 * Computes a human-readable summary & streak metrics for a decrypted user state
 * using the app's exact `computeStreakAndFreezes` engine.
 * Lazily imports `logic.js` so `backup-firestore.mjs` has no dependency on frontend files.
 */
export async function summarizeUserState(state, nowObj = new Date()) {
  if (!state || typeof state !== "object") {
    return null;
  }
  const {
    computeStreakAndFreezes,
    getStarStatusForDate,
    getLogicalTodayStr
  } = await import("../../logic.js");
  const streakInfo = computeStreakAndFreezes(state, nowObj);
  const logs = Array.isArray(state.logs) ? state.logs : [];
  const logDates = new Set(logs.map((l) => l?.date).filter(Boolean));
  const starDates = Object.keys(state.dailyStarsByDate || {})
    .filter((d) => Boolean(state.dailyStarsByDate[d]) && /^\d{4}-\d{2}-\d{2}$/.test(d))
    .sort();
  const travelDates = Object.keys(state.travelDatesByDate || {})
    .filter((d) => Boolean(state.travelDatesByDate[d]) && /^\d{4}-\d{2}-\d{2}$/.test(d))
    .sort();

  const lastStarDate = starDates.length > 0 ? starDates[starDates.length - 1] : null;
  let lastStarTier = "none";
  if (lastStarDate) {
    const status = getStarStatusForDate(state, lastStarDate, logDates.has(lastStarDate));
    lastStarTier = status.hasGoldStar
      ? "gold"
      : status.hasSilverStar
        ? "silver"
        : status.hasBronzeStar
          ? "bronze"
          : "none";
  }

  return {
    streak: streakInfo.currentStreak,
    bestStreak: streakInfo.bestStreak,
    availableFreezes: streakInfo.availableFreezes,
    streakDate: getLogicalTodayStr(nowObj),
    lastStarDate,
    lastStarTier,
    starCount: starDates.length,
    starDates,
    logCount: logs.length,
    travelCount: travelDates.length,
    listCount: Array.isArray(state.lists) ? state.lists.length : 0,
    dailyTaskCount: Array.isArray(state.dailyTasks) ? state.dailyTasks.length : 0,
    scheduledTaskCount: Array.isArray(state.scheduledTasks) ? state.scheduledTasks.length : 0,
    procrastinationCount: Array.isArray(state.procrastinationTasks)
      ? state.procrastinationTasks.length
      : 0,
    resetAt: typeof state.resetAt === "number" ? state.resetAt : 0,
    deletedIdCount:
      state.deletedIds && typeof state.deletedIds === "object"
        ? Object.keys(state.deletedIds).length
        : 0
  };
}
