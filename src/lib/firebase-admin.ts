import "server-only";
import { cert, getApp, getApps, initializeApp, type App } from "firebase-admin/app";
import { getAuth, type Auth } from "firebase-admin/auth";
import { getFirestore, type Firestore } from "firebase-admin/firestore";
import type { NextRequest } from "next/server";

export function isFirebaseAdminConfigured(): boolean {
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

  const projectId = process.env.FIREBASE_PROJECT_ID;
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
  const rawPrivateKey = process.env.FIREBASE_PRIVATE_KEY;

  if (!projectId || !clientEmail || !rawPrivateKey) {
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

export interface VerifiedUser {
  uid: string;
  email: string | null;
  name: string | null;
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
    };
  } catch {
    return null;
  }
}
