/**
 * DecideForMe — Firestore Backup Inspector & Rollback CLI (Admin SDK)
 *
 * Safe by default (dry-run unless `--apply` is passed).
 *
 * Examples:
 *   # 1. Inspect a user's backup vs current live Firestore state (read-only)
 *   node restore-firestore.mjs --file ../donotupload/backups/backup-2026-12-22.json.gz.enc --user alex92 --inspect
 *
 *   # 2. Preview streak/history-only merge (restores lost stars/logs/travel dates, keeps newer tasks/lists)
 *   node restore-firestore.mjs --file ../donotupload/backups/backup-2026-12-22.json.gz.enc --user alex92 --mode streak
 *
 *   # 3. Apply streak/history-only restore (auto-saves pre-rollback snapshot first)
 *   node restore-firestore.mjs --file ../donotupload/backups/backup-2026-12-22.json.gz.enc --user alex92 --mode streak --apply
 *
 *   # 4. Apply full single-user rollback (restores entire backed-up users/{uid} + dailyStatus/{uid})
 *   node restore-firestore.mjs --file ../donotupload/backups/backup-2026-12-22.json.gz.enc --user alex92 --mode full --apply
 *
 *   # 5. Full-database emergency restore (explicit double confirmation required)
 *   node restore-firestore.mjs --file ../donotupload/backups/backup-2026-12-22.json.gz.enc --all --apply --confirm-full-restore
 */

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { initializeApp, cert, applicationDefault } from "firebase-admin/app";
import { getFirestore, FieldValue, Timestamp } from "firebase-admin/firestore";
import {
  BACKUP_COLLECTIONS,
  buildFullRollbackState,
  buildStreakOnlyMergedState,
  decodeBackupArchive,
  decryptUserDoc,
  deserializeFirestoreValue,
  encryptUserDoc,
  resolveUserInBackup,
  serializeFirestoreValue,
  summarizeUserState
} from "./lib/backup-utils.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));

function parseArgs(argv) {
  const opts = {
    file: "",
    key: process.env.BACKUP_ENCRYPTION_KEY || "",
    user: "",
    inspect: false,
    mode: "streak", // "streak" | "full"
    apply: false,
    all: false,
    confirmFullRestore: false,
    bumpResetAt: false,
    offline: false
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--file" && argv[i + 1]) {
      opts.file = argv[++i];
    } else if (arg === "--key" && argv[i + 1]) {
      opts.key = argv[++i];
    } else if ((arg === "--user" || arg === "--uid") && argv[i + 1]) {
      opts.user = argv[++i];
    } else if (arg === "--mode" && argv[i + 1]) {
      opts.mode = argv[++i];
    } else if (arg === "--inspect") {
      opts.inspect = true;
    } else if (arg === "--apply") {
      opts.apply = true;
    } else if (arg === "--all") {
      opts.all = true;
    } else if (arg === "--confirm-full-restore") {
      opts.confirmFullRestore = true;
    } else if (arg === "--bump-reset-at") {
      opts.bumpResetAt = true;
    } else if (arg === "--offline") {
      opts.offline = true;
    } else if (arg === "--help" || arg === "-h") {
      printUsage();
      process.exit(0);
    }
  }
  return opts;
}

function printUsage() {
  console.log(`Usage: node restore-firestore.mjs --file <backup-path> [options]

Options:
  --file <path>            Path to .json.gz.enc, .json.gz, or .json backup file (required)
  --key <passphrase>       Decryption passphrase (defaults to BACKUP_ENCRYPTION_KEY env var)
  --user <query>           User UID, 6-digit friend code, email, or username
  --inspect                Print backup vs live streak/history diff without writing
  --offline                With --inspect, skip live Firestore read and inspect backup only
  --mode <streak|full>     Single-user restore mode (default: streak)
                             streak: restores lost stars, logs, travel dates & scheduled completions
                                     while keeping newer tasks, lists & notes
                             full:   replaces entire user state with the backup snapshot
  --apply                  Actually write changes to Firestore (default is dry-run)
  --all                    Restore all collections from backup (requires --apply --confirm-full-restore)
  --confirm-full-restore   Required safety confirmation for --all --apply
  --bump-reset-at          With --all, also decrypt, bump resetAt, and re-encrypt every users/{uid} doc
  -h, --help               Show this help message`);
}

function initAdmin() {
  const rawJson = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (rawJson) {
    return initializeApp({ credential: cert(JSON.parse(rawJson)) });
  }
  return initializeApp({ credential: applicationDefault() });
}

function formatTs(val) {
  if (!val) return "none";
  if (typeof val.toDate === "function") return val.toDate().toISOString();
  if (val.__firestoreTimestamp) {
    return new Date(val.seconds * 1000).toISOString();
  }
  if (typeof val === "number" && val > 0) return new Date(val).toISOString();
  return String(val);
}

function printSummaryTable(label, summary, docMeta = null) {
  if (!summary) {
    console.log(`\n=== ${label} ===\n  (no user state found)`);
    return;
  }
  console.log(`\n=== ${label} ===`);
  console.log(`  Current streak:    ${summary.streak} (best: ${summary.bestStreak}, freezes: ${summary.availableFreezes})`);
  console.log(`  Last star:         ${summary.lastStarDate || "none"} (${summary.lastStarTier})`);
  console.log(`  Total daily stars: ${summary.starCount}`);
  console.log(`  Total logs:        ${summary.logCount}`);
  console.log(`  Travel dates:      ${summary.travelCount}`);
  console.log(`  Lists / Daily / Scheduled / Proc: ${summary.listCount} / ${summary.dailyTaskCount} / ${summary.scheduledTaskCount} / ${summary.procrastinationCount}`);
  console.log(`  resetAt:           ${summary.resetAt ? formatTs(summary.resetAt) : "0"}`);
  console.log(`  deletedIds count:  ${summary.deletedIdCount}`);
  if (docMeta) {
    console.log(`  accountType:       ${docMeta.accountType || "unknown"}`);
    console.log(`  updatedAt:         ${formatTs(docMeta.updatedAt)}`);
  }
}

function buildRestoredDailyStatus(summary, liveDailyStatus, backupDailyStatus) {
  const base = {
    streak: summary.streak,
    streakDate: summary.streakDate,
    updatedAt: FieldValue.serverTimestamp()
  };
  if (summary.lastStarDate && summary.lastStarTier && summary.lastStarTier !== "none") {
    base.lastStarDate = summary.lastStarDate;
    base.lastStarTier = summary.lastStarTier;
  }
  const code = liveDailyStatus?.code || backupDailyStatus?.code;
  if (typeof code === "string" && /^[0-9]{6}$/.test(code)) {
    base.code = code;
  }
  const friendUids = Array.isArray(liveDailyStatus?.friendUids)
    ? liveDailyStatus.friendUids
    : Array.isArray(backupDailyStatus?.friendUids)
      ? backupDailyStatus.friendUids
      : null;
  if (friendUids && friendUids.length <= 200) {
    base.friendUids = friendUids;
  }
  return base;
}

function savePreRollbackSnapshot(uid, liveUserDoc, liveDailyStatusDoc) {
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const snapPath = resolve(
    __dirname,
    "..",
    "donotupload",
    "backups",
    `pre-rollback-${uid}-${stamp}.json`
  );
  mkdirSync(dirname(snapPath), { recursive: true });
  writeFileSync(
    snapPath,
    JSON.stringify(
      {
        capturedAt: new Date().toISOString(),
        uid,
        usersDoc: serializeFirestoreValue(liveUserDoc),
        dailyStatusDoc: serializeFirestoreValue(liveDailyStatusDoc)
      },
      null,
      2
    ),
    "utf8"
  );
  return snapPath;
}

async function handleSingleUser(opts, backup) {
  const resolved = resolveUserInBackup(backup, opts.user);
  if (!resolved) {
    console.error(`[restore] Could not find user "${opts.user}" in backup.`);
    process.exit(1);
  }

  const { uid, matchedBy, auth, friendCode, displayName } = resolved;
  console.log(
    `[restore] Matched user uid=${uid} (by ${matchedBy}` +
      `${auth?.email ? `, email=${auth.email}` : ""}` +
      `${friendCode ? `, code=${friendCode}` : ""}` +
      `${displayName ? `, name=${displayName}` : ""})`
  );

  const backupUserDoc = backup?.collections?.users?.[uid] || null;
  const backupDailyStatus = backup?.collections?.dailyStatus?.[uid] || null;
  if (!backupUserDoc) {
    console.error(`[restore] Backup has no users/${uid} document.`);
    process.exit(1);
  }

  const backupState = await decryptUserDoc(uid, backupUserDoc);
  const backupSummary = await summarizeUserState(backupState);

  let db = null;
  let liveUserDoc = null;
  let liveDailyStatus = null;
  let liveState = null;
  let liveSummary = null;

  if (!opts.offline) {
    initAdmin();
    db = getFirestore();
    const [liveUserSnap, liveStatusSnap] = await Promise.all([
      db.collection("users").doc(uid).get(),
      db.collection("dailyStatus").doc(uid).get()
    ]);
    liveUserDoc = liveUserSnap.exists ? liveUserSnap.data() : null;
    liveDailyStatus = liveStatusSnap.exists ? liveStatusSnap.data() : null;
    if (liveUserDoc) {
      liveState = await decryptUserDoc(uid, liveUserDoc);
      liveSummary = await summarizeUserState(liveState);
    }
  }

  printSummaryTable(`BACKUP (${backup.createdAt || "unknown"})`, backupSummary, backupUserDoc);
  if (!opts.offline) {
    printSummaryTable("LIVE FIRESTORE", liveSummary, liveUserDoc);
  }

  if (backupSummary && liveSummary) {
    const liveStarSet = new Set(liveSummary.starDates);
    const missingStars = backupSummary.starDates.filter((d) => !liveStarSet.has(d));
    console.log(`\n=== DIFF (Backup vs Live) ===`);
    console.log(`  Streak delta:         ${liveSummary.streak} -> ${backupSummary.streak}`);
    console.log(`  Missing star dates:   ${missingStars.length > 0 ? missingStars.join(", ") : "none"}`);
    console.log(`  Log count delta:      ${liveSummary.logCount} -> ${backupSummary.logCount}`);
  }

  if (opts.inspect) {
    return;
  }

  if (opts.mode !== "streak" && opts.mode !== "full") {
    console.error(`[restore] Invalid --mode "${opts.mode}". Expected "streak" or "full".`);
    process.exit(1);
  }

  const nowMs = Date.now();
  const targetState =
    opts.mode === "full"
      ? buildFullRollbackState(backupState, nowMs)
      : buildStreakOnlyMergedState(liveState, backupState, nowMs);
  const targetSummary = await summarizeUserState(targetState);

  printSummaryTable(`RESULTING STATE (mode=${opts.mode})`, targetSummary);

  const shouldUpdateDailyStatus = Boolean(
    liveDailyStatus || backupDailyStatus || targetSummary.streak > 0 || targetSummary.lastStarDate
  );

  if (!opts.apply) {
    console.log(
      `\n[DRY RUN] No changes written. Re-run with --apply to write users/${uid}` +
        `${shouldUpdateDailyStatus ? ` and dailyStatus/${uid}` : ""}.`
    );
    return;
  }

  const snapPath = savePreRollbackSnapshot(uid, liveUserDoc, liveDailyStatus);
  console.log(`\n[restore] Saved pre-rollback safety snapshot -> ${snapPath}`);

  const encrypted = await encryptUserDoc(uid, targetState);
  const newUserDoc = {
    ...encrypted,
    updatedAt: FieldValue.serverTimestamp()
  };
  const accountType = liveUserDoc?.accountType || backupUserDoc?.accountType;
  if (accountType === "google" || accountType === "username") {
    newUserDoc.accountType = accountType;
  }
  const swCacheVersion = liveUserDoc?.swCacheVersion || backupUserDoc?.swCacheVersion;
  if (typeof swCacheVersion === "string" && swCacheVersion.length > 0 && swCacheVersion.length <= 64) {
    newUserDoc.swCacheVersion = swCacheVersion;
  }

  await db.collection("users").doc(uid).set(newUserDoc);
  console.log(`[restore] Wrote users/${uid} (resetAt=${targetState.resetAt}).`);

  if (shouldUpdateDailyStatus) {
    const newDailyStatus = buildRestoredDailyStatus(
      targetSummary,
      liveDailyStatus,
      backupDailyStatus
    );
    await db.collection("dailyStatus").doc(uid).set(newDailyStatus);
    console.log(
      `[restore] Wrote dailyStatus/${uid} (streak=${newDailyStatus.streak}, lastStar=${newDailyStatus.lastStarDate || "none"}).`
    );
  }

  console.log(
    `\n[restore] Done! The user's devices will automatically adopt the restored state on next open or focus refresh.`
  );
}

async function handleFullRestore(opts, backup) {
  const collections = backup?.collections || {};
  let totalDocs = 0;
  for (const name of BACKUP_COLLECTIONS) {
    const count = Object.keys(collections[name] || {}).length;
    totalDocs += count;
    console.log(`[restore-all] ${name}: ${count} docs`);
  }

  if (!opts.apply) {
    console.log(
      `\n[DRY RUN] Would restore ${totalDocs} documents across ${BACKUP_COLLECTIONS.length} collections.`
    );
    console.log(`Re-run with --all --apply --confirm-full-restore to execute.`);
    return;
  }

  if (!opts.confirmFullRestore) {
    console.error(
      `[restore-all] Refusing full database restore without --confirm-full-restore.`
    );
    process.exit(1);
  }

  initAdmin();
  const db = getFirestore();
  const nowMs = Date.now();
  let written = 0;

  for (const name of BACKUP_COLLECTIONS) {
    const docs = collections[name] || {};
    const entries = Object.entries(docs);
    for (let i = 0; i < entries.length; i += 400) {
      const chunk = entries.slice(i, i + 400);
      const batch = db.batch();
      for (const [docId, rawDoc] of chunk) {
        let data = deserializeFirestoreValue(rawDoc, Timestamp);
        if (name === "users" && opts.bumpResetAt) {
          const decrypted = await decryptUserDoc(docId, rawDoc);
          if (decrypted) {
            const bumped = buildFullRollbackState(decrypted, nowMs);
            const enc = await encryptUserDoc(docId, bumped);
            data = {
              ...enc,
              updatedAt: FieldValue.serverTimestamp(),
              ...(data.accountType ? { accountType: data.accountType } : {}),
              ...(data.swCacheVersion ? { swCacheVersion: data.swCacheVersion } : {})
            };
          }
        }
        batch.set(db.collection(name).doc(docId), data);
      }
      await batch.commit();
      written += chunk.length;
    }
    console.log(`[restore-all] Restored ${name} (${entries.length} docs)`);
  }

  console.log(`[restore-all] Done! Restored ${written} documents total.`);
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (!opts.file) {
    console.error("[restore] ERROR: --file <backup-path> is required.");
    printUsage();
    process.exit(1);
  }

  const filePath = resolve(process.cwd(), opts.file);
  const fileBuf = readFileSync(filePath);
  const backup = decodeBackupArchive(fileBuf, opts.key);

  console.log(
    `[restore] Loaded backup from ${filePath} (createdAt=${backup.createdAt || "unknown"}, project=${backup.projectId || "unknown"})`
  );

  if (opts.all) {
    await handleFullRestore(opts, backup);
  } else if (opts.user) {
    await handleSingleUser(opts, backup);
  } else {
    console.log("\nBackup collection counts:");
    for (const name of BACKUP_COLLECTIONS) {
      const count = Object.keys(backup?.collections?.[name] || {}).length;
      console.log(`  ${name}: ${count}`);
    }
    console.log(`  authDirectory: ${Object.keys(backup?.authDirectory || {}).length}`);
    console.log("\nPass --user <uid|email|username|code> --inspect to inspect a user.");
  }
}

main().catch((err) => {
  console.error("[restore] fatal:", err);
  process.exit(1);
});
