import { getApp, getApps, initializeApp, type FirebaseApp } from "firebase/app";
import { getAuth, GoogleAuthProvider, type Auth } from "firebase/auth";
import { getFirestore, type Firestore } from "firebase/firestore";
import { getStorage, type FirebaseStorage } from "firebase/storage";
import { initializeAppCheck, ReCaptchaV3Provider } from "firebase/app-check";

const firebaseConfig = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY || "",
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN || "",
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || "",
  storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET || "",
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID || "",
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID || "",
};

function isRealValue(val: string): boolean {
  return Boolean(val && !val.startsWith("your-"));
}

export function isFirebaseClientConfigured(): boolean {
  return (
    isRealValue(firebaseConfig.apiKey) &&
    isRealValue(firebaseConfig.authDomain) &&
    isRealValue(firebaseConfig.projectId) &&
    isRealValue(firebaseConfig.appId)
  );
}

let cachedApp: FirebaseApp | null = null;
let cachedAuth: Auth | null = null;
let cachedDb: Firestore | null = null;
let cachedStorage: FirebaseStorage | null = null;
let appCheckInitialized = false;

function getFirebaseAppInstance(): FirebaseApp | null {
  if (!isFirebaseClientConfigured()) return null;
  if (!cachedApp) {
    cachedApp = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
  }
  return cachedApp;
}

export function getFirebaseAuth(): Auth | null {
  const app = getFirebaseAppInstance();
  if (!app) return null;
  if (!cachedAuth) cachedAuth = getAuth(app);
  return cachedAuth;
}

export function getFirebaseDb(): Firestore | null {
  const app = getFirebaseAppInstance();
  if (!app) return null;
  if (!cachedDb) cachedDb = getFirestore(app);
  return cachedDb;
}

/**
 * Optional Storage handle for Blaze-upgraded projects.
 * On the free Spark plan, NEXT_PUBLIC_ENABLE_FIREBASE_STORAGE remains false.
 */
export function getFirebaseStorage(): FirebaseStorage | null {
  if (process.env.NEXT_PUBLIC_ENABLE_FIREBASE_STORAGE !== "true") {
    return null;
  }
  const app = getFirebaseAppInstance();
  if (!app || !firebaseConfig.storageBucket) return null;
  if (!cachedStorage) cachedStorage = getStorage(app);
  return cachedStorage;
}

/**
 * Initializes Firebase App Check (reCAPTCHA v3) in the browser only when configured.
 */
export function initAppCheckIfConfigured(): void {
  if (typeof window === "undefined" || appCheckInitialized) return;
  const siteKey = process.env.NEXT_PUBLIC_RECAPTCHA_SITE_KEY;
  const app = getFirebaseAppInstance();
  if (!app || !siteKey) return;

  try {
    initializeAppCheck(app, {
      provider: new ReCaptchaV3Provider(siteKey),
      isTokenAutoRefreshEnabled: true,
    });
    appCheckInitialized = true;
  } catch {
    // Do not block authentication if App Check reCAPTCHA fails to initialize
  }
}

export const auth: Auth | null =
  typeof window !== "undefined" ? getFirebaseAuth() : null;
export const db: Firestore | null =
  typeof window !== "undefined" ? getFirebaseDb() : null;
export const storage: FirebaseStorage | null =
  typeof window !== "undefined" ? getFirebaseStorage() : null;
export const googleProvider = new GoogleAuthProvider();
