import fs from "node:fs";
import path from "node:path";
import { cert, getApps, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";

function loadEnvLocal() {
  const envPath = path.resolve(process.cwd(), ".env.local");
  if (!fs.existsSync(envPath)) return;
  const raw = fs.readFileSync(envPath, "utf8");
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (!(key in process.env)) {
      process.env[key] = val;
    }
  }
}

async function main() {
  loadEnvLocal();
  const args = process.argv.slice(2);
  let targetUid = "";
  let targetEmail = "";
  let revoke = false;

  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--uid" && args[i + 1]) {
      targetUid = args[++i];
    } else if (args[i] === "--email" && args[i + 1]) {
      targetEmail = args[++i];
    } else if (args[i] === "--revoke") {
      revoke = true;
    }
  }

  if (!targetUid && !targetEmail) {
    console.error("Usage: node scripts/set-admin-claim.mjs --uid <uid> | --email <email> [--revoke]");
    process.exit(1);
  }

  const projectId = process.env.FIREBASE_PROJECT_ID;
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
  const privateKey = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, "\n");

  if (!projectId || !clientEmail || !privateKey) {
    console.error("Missing FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL, or FIREBASE_PRIVATE_KEY.");
    process.exit(1);
  }

  if (getApps().length === 0) {
    initializeApp({
      credential: cert({ projectId, clientEmail, privateKey }),
    });
  }

  const auth = getAuth();
  const user = targetUid
    ? await auth.getUser(targetUid)
    : await auth.getUserByEmail(targetEmail);

  const nextClaims = { ...(user.customClaims || {}) };
  if (revoke) {
    delete nextClaims.admin;
  } else {
    nextClaims.admin = true;
  }

  await auth.setCustomUserClaims(user.uid, nextClaims);
  console.log(
    revoke
      ? `Revoked admin claim for uid=${user.uid}`
      : `Granted admin claim for uid=${user.uid}. User must sign out and back in to refresh token.`
  );
}

main().catch((err) => {
  console.error("Failed to update admin claim:", err instanceof Error ? err.message : err);
  process.exit(1);
});
