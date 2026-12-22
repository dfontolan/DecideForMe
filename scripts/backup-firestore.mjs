/**
 * DecideForMe — Firestore Full Backup Script (Admin SDK)
 *
 * Exports all Firestore collections (`users`, `dailyStatus`, `friendCodes`,
 * `friendships`, `nudges`, `stats`) plus a lightweight non-guest Auth directory
 * (email/displayName -> UID) into a gzipped (and optionally AES-256-GCM encrypted)
 * archive.
 *
 * Usage:
 *   cd scripts && npm install
 *   # Set GOOGLE_APPLICATION_CREDENTIALS=/path/to/serviceAccountKey.json
 *   # (or FIREBASE_SERVICE_ACCOUNT_JSON='{"type":"service_account",...}')
 *   # Optional (required with --require-encryption):
 *   #   BACKUP_ENCRYPTION_KEY="your-strong-passphrase"
 *   node backup-firestore.mjs
 *   node backup-firestore.mjs --out ../donotupload/backups/manual.json.gz.enc --require-encryption
 */

import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { initializeApp, cert, applicationDefault } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import {
  BACKUP_COLLECTIONS,
  BACKUP_SCHEMA_VERSION,
  encodeBackupArchive,
  serializeFirestoreValue
} from "./lib/backup-utils.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));

function parseArgs(argv) {
  const opts = {
    out: "",
    key: process.env.BACKUP_ENCRYPTION_KEY || "",
    requireEncryption: false
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--out" && argv[i + 1]) {
      opts.out = argv[++i];
    } else if (arg === "--key" && argv[i + 1]) {
      opts.key = argv[++i];
    } else if (arg === "--require-encryption") {
      opts.requireEncryption = true;
    } else if (arg === "--help" || arg === "-h") {
      printUsage();
      process.exit(0);
    }
  }
  return opts;
}

function printUsage() {
  console.log(`Usage: node backup-firestore.mjs [options]

Options:
  --out <path>            Output file path (default: ../donotupload/backups/backup-YYYY-MM-DD_HHmmss.json.gz[.enc])
  --key <passphrase>      Archive encryption passphrase (defaults to BACKUP_ENCRYPTION_KEY env var)
  --require-encryption    Exit with an error if no encryption passphrase is provided
  -h, --help              Show this help message`);
}

function initAdmin() {
  const rawJson = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (rawJson) {
    return initializeApp({ credential: cert(JSON.parse(rawJson)) });
  }
  return initializeApp({ credential: applicationDefault() });
}

function formatUtcStamp(dateObj = new Date()) {
  const pad = (n) => String(n).padStart(2, "0");
  return (
    `${dateObj.getUTCFullYear()}-${pad(dateObj.getUTCMonth() + 1)}-${pad(dateObj.getUTCDate())}_` +
    `${pad(dateObj.getUTCHours())}${pad(dateObj.getUTCMinutes())}${pad(dateObj.getUTCSeconds())}`
  );
}

async function exportNonGuestAuthDirectory(auth) {
  const directory = {};
  let nextPageToken;
  do {
    const page = await auth.listUsers(1000, nextPageToken);
    for (const user of page.users) {
      if (!user.providerData || user.providerData.length === 0) continue;
      directory[user.uid] = {
        email: user.email || null,
        displayName: user.displayName || null,
        providers: user.providerData.map((p) => p.providerId),
        creationTime: user.metadata?.creationTime || null,
        lastSignInTime: user.metadata?.lastSignInTime || null
      };
    }
    nextPageToken = page.pageToken;
  } while (nextPageToken);
  return directory;
}

async function exportCollection(db, collectionName) {
  const snap = await db.collection(collectionName).get();
  const docs = {};
  for (const docSnap of snap.docs) {
    docs[docSnap.id] = serializeFirestoreValue(docSnap.data());
  }
  return docs;
}

function writeGitHubSummary({ createdAt, counts, authCount, outputPath, bytes, encrypted }) {
  const summaryPath = process.env.GITHUB_STEP_SUMMARY;
  if (!summaryPath) return;

  const kb = (bytes / 1024).toFixed(1);
  const lines = [
    `## Firestore Backup (${createdAt})`,
    "",
    "| Collection / Source | Documents |",
    "| --- | ---: |",
    ...Object.entries(counts).map(([name, count]) => `| \`${name}\` | ${count} |`),
    `| Auth directory (non-guest) | ${authCount} |`,
    "",
    `- **Encrypted:** ${encrypted ? "Yes (`AES-256-GCM`)" : "No (gzip only)"}`,
    `- **Archive size:** ${kb} KB`,
    `- **Output:** \`${outputPath}\``,
    ""
  ];
  appendFileSync(summaryPath, lines.join("\n"), "utf8");
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));

  if (opts.requireEncryption && !opts.key) {
    console.error(
      "[backup-firestore] ERROR: --require-encryption was set, but BACKUP_ENCRYPTION_KEY is empty."
    );
    process.exit(1);
  }

  const app = initAdmin();
  const auth = getAuth(app);
  const db = getFirestore(app);

  const now = new Date();
  const createdAt = now.toISOString();
  console.log(`[backup-firestore] Starting backup at ${createdAt}...`);

  const collections = {};
  const counts = {};
  for (const name of BACKUP_COLLECTIONS) {
    const docs = await exportCollection(db, name);
    collections[name] = docs;
    counts[name] = Object.keys(docs).length;
    console.log(`[backup-firestore] Exported ${name}: ${counts[name]} docs`);
  }

  const authDirectory = await exportNonGuestAuthDirectory(auth);
  const authCount = Object.keys(authDirectory).length;
  console.log(`[backup-firestore] Exported non-guest Auth directory: ${authCount} users`);

  const backupObj = {
    schemaVersion: BACKUP_SCHEMA_VERSION,
    projectId: app.options?.projectId || process.env.GCLOUD_PROJECT || "decideforme-55674",
    createdAt,
    counts,
    authDirectory,
    collections
  };

  const { buffer, encrypted } = encodeBackupArchive(backupObj, opts.key);

  const defaultExt = encrypted ? "json.gz.enc" : "json.gz";
  const outputPath = opts.out
    ? resolve(process.cwd(), opts.out)
    : resolve(__dirname, "..", "donotupload", "backups", `backup-${formatUtcStamp(now)}.${defaultExt}`);

  mkdirSync(dirname(outputPath), { recursive: true });
  writeFileSync(outputPath, buffer);

  console.log(
    `[backup-firestore] Saved ${encrypted ? "encrypted " : ""}archive (${(buffer.length / 1024).toFixed(1)} KB) -> ${outputPath}`
  );

  writeGitHubSummary({
    createdAt,
    counts,
    authCount,
    outputPath,
    bytes: buffer.length,
    encrypted
  });
}

main().catch((err) => {
  console.error("[backup-firestore] fatal:", err);
  process.exit(1);
});
