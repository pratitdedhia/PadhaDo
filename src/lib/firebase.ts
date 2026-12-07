import { getApp, getApps, initializeApp, type FirebaseApp } from "firebase/app";
import {
  connectAuthEmulator,
  getAuth,
  GoogleAuthProvider,
  type Auth,
} from "firebase/auth";
import {
  connectFirestoreEmulator,
  getFirestore,
  type Firestore,
} from "firebase/firestore";
import { getStorage, type FirebaseStorage } from "firebase/storage";
import {
  getToken as getAppCheckToken,
  initializeAppCheck,
  ReCaptchaV3Provider,
  type AppCheck,
} from "firebase/app-check";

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
  if (process.env.NEXT_PUBLIC_USE_FIREBASE_EMULATORS === "true") {
    return true;
  }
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
let cachedAppCheck: AppCheck | null = null;
let emulatorsConnected = false;

function getFirebaseAppInstance(): FirebaseApp | null {
  if (!isFirebaseClientConfigured()) return null;
  if (!cachedApp) {
    const useEmulators = process.env.NEXT_PUBLIC_USE_FIREBASE_EMULATORS === "true";
    const resolvedConfig = useEmulators
      ? {
          apiKey: firebaseConfig.apiKey || "demo-emulator-api-key",
          authDomain: firebaseConfig.authDomain || "localhost",
          projectId: firebaseConfig.projectId || "padhado-ed5b3",
          storageBucket: firebaseConfig.storageBucket || "padhado-ed5b3.appspot.com",
          messagingSenderId: firebaseConfig.messagingSenderId || "000000000000",
          appId: firebaseConfig.appId || "1:000000000000:web:emulator",
        }
      : firebaseConfig;
    cachedApp = getApps().length > 0 ? getApp() : initializeApp(resolvedConfig);
  }
  return cachedApp;
}

export function getFirebaseAuth(): Auth | null {
  const app = getFirebaseAppInstance();
  if (!app) return null;
  if (!cachedAuth) {
    cachedAuth = getAuth(app);
    if (
      typeof window !== "undefined" &&
      process.env.NEXT_PUBLIC_USE_FIREBASE_EMULATORS === "true" &&
      !emulatorsConnected
    ) {
      connectAuthEmulator(cachedAuth, "http://127.0.0.1:9099", {
        disableWarnings: true,
      });
    }
  }
  return cachedAuth;
}

export function getFirebaseDb(): Firestore | null {
  const app = getFirebaseAppInstance();
  if (!app) return null;
  if (!cachedDb) {
    cachedDb = getFirestore(app);
    if (
      typeof window !== "undefined" &&
      process.env.NEXT_PUBLIC_USE_FIREBASE_EMULATORS === "true" &&
      !emulatorsConnected
    ) {
      connectFirestoreEmulator(cachedDb, "127.0.0.1", 8080);
      emulatorsConnected = true;
    }
  }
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
 * Initializes Firebase App Check (reCAPTCHA v3) in the browser when configured.
 */
export function initAppCheckIfConfigured(): AppCheck | null {
  if (typeof window === "undefined") return null;
  if (cachedAppCheck) return cachedAppCheck;
  const siteKey = process.env.NEXT_PUBLIC_RECAPTCHA_SITE_KEY?.trim();
  const app = getFirebaseAppInstance();
  if (!app || !siteKey) return null;

  try {
    cachedAppCheck = initializeAppCheck(app, {
      provider: new ReCaptchaV3Provider(siteKey),
      isTokenAutoRefreshEnabled: true,
    });
    return cachedAppCheck;
  } catch {
    return null;
  }
}

/**
 * Returns a fresh Firebase App Check token for attaching `X-Firebase-AppCheck` to API calls.
 */
export async function getClientAppCheckToken(): Promise<string | null> {
  const instance = initAppCheckIfConfigured();
  if (!instance) return null;
  try {
    const result = await getAppCheckToken(instance, false);
    return result.token || null;
  } catch {
    return null;
  }
}

export const auth: Auth | null =
  typeof window !== "undefined" ? getFirebaseAuth() : null;
export const db: Firestore | null =
  typeof window !== "undefined" ? getFirebaseDb() : null;
export const storage: FirebaseStorage | null =
  typeof window !== "undefined" ? getFirebaseStorage() : null;
export const googleProvider = new GoogleAuthProvider();
