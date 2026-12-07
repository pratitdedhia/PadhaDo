import "server-only";
import { cert, getApp, getApps, initializeApp, type App } from "firebase-admin/app";
import { getAppCheck, type AppCheck } from "firebase-admin/app-check";
import { getAuth, type Auth } from "firebase-admin/auth";
import { getFirestore, type Firestore } from "firebase-admin/firestore";
import type { NextRequest } from "next/server";

export function isFirebaseAdminConfigured(): boolean {
  if (
    process.env.FIRESTORE_EMULATOR_HOST ||
    process.env.FIREBASE_AUTH_EMULATOR_HOST
  ) {
    return true;
  }
  const pid = process.env.FIREBASE_PROJECT_ID || "";
  const email = process.env.FIREBASE_CLIENT_EMAIL || "";
  const key = process.env.FIREBASE_PRIVATE_KEY || "";
  return Boolean(
    pid &&
      email &&
      key &&
      !email.includes("xxxxx") &&
      !key.includes("YOUR_PRIVATE_KEY_HERE")
  );
}

function getAdminApp(): App {
  if (getApps().length > 0) {
    return getApp();
  }

  const projectId =
    process.env.FIREBASE_PROJECT_ID ||
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ||
    "padhado-ed5b3";
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
  const rawPrivateKey = process.env.FIREBASE_PRIVATE_KEY;

  if (
    (process.env.FIRESTORE_EMULATOR_HOST ||
      process.env.FIREBASE_AUTH_EMULATOR_HOST) &&
    (!clientEmail || !rawPrivateKey || clientEmail.includes("xxxxx"))
  ) {
    return initializeApp({ projectId });
  }

  if (!process.env.FIREBASE_PROJECT_ID || !clientEmail || !rawPrivateKey) {
    throw new Error(
      "Firebase Admin credentials (FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL, FIREBASE_PRIVATE_KEY) are not configured."
    );
  }

  return initializeApp({
    credential: cert({
      projectId,
      clientEmail,
      privateKey: rawPrivateKey.replace(/\\n/g, "\n"),
    }),
  });
}

export function getAdminAuth(): Auth {
  return getAuth(getAdminApp());
}

export function getAdminDb(): Firestore {
  return getFirestore(getAdminApp());
}

export function getAdminAppCheck(): AppCheck {
  return getAppCheck(getAdminApp());
}

export interface VerifiedUser {
  uid: string;
  email: string | null;
  name: string | null;
  emailVerified: boolean;
  isAdmin: boolean;
  authTime?: number;
}

/**
 * Verifies the Firebase ID token from `Authorization: Bearer <token>`.
 * Never trusts a uid passed in the request body or query params.
 */
export async function verifyFirebaseRequest(
  request: Pick<NextRequest, "headers">
): Promise<VerifiedUser | null> {
  const authHeader = request.headers.get("authorization") || "";
  if (!authHeader.startsWith("Bearer ")) {
    return null;
  }

  const idToken = authHeader.slice("Bearer ".length).trim();
  if (!idToken || idToken.length > 8192) {
    return null;
  }

  try {
    const decoded = await getAdminAuth().verifyIdToken(idToken, true);
    return {
      uid: decoded.uid,
      email: decoded.email ?? null,
      name: typeof decoded.name === "string" ? decoded.name : null,
      emailVerified: Boolean(decoded.email_verified),
      isAdmin: decoded.admin === true,
      authTime: typeof decoded.auth_time === "number" ? decoded.auth_time : undefined,
    };
  } catch {
    return null;
  }
}

/**
 * Verifies Firebase App Check token when `APP_CHECK_ENFORCED === "true"`.
 * Returns true if valid or if enforcement is disabled (e.g. unconfigured dev/unit tests).
 */
export async function verifyAppCheckRequest(
  request: Pick<NextRequest, "headers">
): Promise<{ valid: boolean; reason?: string }> {
  const enforced = process.env.APP_CHECK_ENFORCED === "true";
  const token = request.headers.get("x-firebase-appcheck")?.trim() || "";

  if (!token) {
    return enforced
      ? { valid: false, reason: "missing_app_check_token" }
      : { valid: true };
  }

  try {
    await getAdminAppCheck().verifyToken(token);
    return { valid: true };
  } catch {
    return enforced
      ? { valid: false, reason: "invalid_app_check_token" }
      : { valid: true };
  }
}
