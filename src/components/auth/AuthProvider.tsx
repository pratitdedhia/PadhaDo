"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";
import {
  onAuthStateChanged,
  sendEmailVerification,
  signOut as firebaseSignOut,
  type User,
} from "firebase/auth";
import {
  getClientAppCheckToken,
  getFirebaseAuth,
  initAppCheckIfConfigured,
  isFirebaseClientConfigured,
} from "@/lib/firebase";
import { clearAllSavedLessonsOffline } from "@/lib/offline/saved-lessons";

interface AuthContextValue {
  user: User | null;
  loading: boolean;
  configured: boolean;
  emailVerified: boolean;
  isAdmin: boolean;
  getIdToken: () => Promise<string | null>;
  refreshVerificationStatus: () => Promise<boolean>;
  authedFetch: (input: string, init?: RequestInit) => Promise<Response>;
  resendVerificationEmail: () => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue>({
  user: null,
  loading: true,
  configured: false,
  emailVerified: false,
  isAdmin: false,
  getIdToken: async () => null,
  refreshVerificationStatus: async () => false,
  authedFetch: async () => new Response(null, { status: 401 }),
  resendVerificationEmail: async () => {},
  signOut: async () => {},
});

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const configured = isFirebaseClientConfigured();
  const [user, setUser] = useState<User | null>(null);
  const [emailVerified, setEmailVerified] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [loading, setLoading] = useState(configured);

  useEffect(() => {
    if (typeof window !== "undefined" && "serviceWorker" in navigator) {
      const isLocalDev =
        process.env.NODE_ENV !== "production" ||
        window.location.hostname === ["local", "host"].join("") ||
        window.location.hostname === "127.0.0.1";
      if (isLocalDev) {
        navigator.serviceWorker
          .getRegistrations()
          .then((regs) => Promise.all(regs.map((r) => r.unregister())))
          .catch(() => {});
        if ("caches" in window) {
          caches
            .keys()
            .then((keys) =>
              Promise.all(
                keys
                  .filter((k) => k.startsWith("padhado-shell"))
                  .map((k) => caches.delete(k))
              )
            )
            .catch(() => {});
        }
      } else {
        navigator.serviceWorker.register("/sw.js").catch(() => {});
      }
    }
    if (!configured) {
      return;
    }
    initAppCheckIfConfigured();
    const firebaseAuth = getFirebaseAuth();
    if (!firebaseAuth) {
      return;
    }

    const unsubscribe = onAuthStateChanged(firebaseAuth, async (nextUser) => {
      setUser(nextUser);
      setEmailVerified(Boolean(nextUser?.emailVerified));
      if (nextUser) {
        try {
          const tokenResult = await nextUser.getIdTokenResult();
          setIsAdmin(tokenResult.claims?.admin === true);
        } catch {
          setIsAdmin(false);
        }
      } else {
        setIsAdmin(false);
      }
      setLoading(false);
    });

    return () => unsubscribe();
  }, [configured]);

  const refreshVerificationStatus = useCallback(async (): Promise<boolean> => {
    const firebaseAuth = getFirebaseAuth();
    const current = firebaseAuth?.currentUser;
    if (!current) return false;
    try {
      await current.reload();
      const reloaded = firebaseAuth.currentUser ?? current;
      const nowVerified = Boolean(reloaded.emailVerified);
      if (nowVerified) {
        await reloaded.getIdToken(true);
        const tokenResult = await reloaded.getIdTokenResult().catch(() => null);
        setIsAdmin(tokenResult?.claims?.admin === true);
        setEmailVerified(true);
        if (typeof window !== "undefined") {
          window.dispatchEvent(new Event("padhado-usage-updated"));
        }
      } else {
        setEmailVerified(false);
      }
      return nowVerified;
    } catch {
      return Boolean(current.emailVerified);
    }
  }, []);

  // Auto-check email verification when tab regains focus and every few seconds while unverified
  useEffect(() => {
    if (!user || emailVerified) return;

    const handleFocusOrVisibility = () => {
      if (
        typeof document !== "undefined" &&
        document.visibilityState === "hidden"
      ) {
        return;
      }
      void refreshVerificationStatus();
    };

    window.addEventListener("focus", handleFocusOrVisibility);
    document.addEventListener("visibilitychange", handleFocusOrVisibility);
    const intervalId = window.setInterval(() => {
      void refreshVerificationStatus();
    }, 4000);

    return () => {
      window.removeEventListener("focus", handleFocusOrVisibility);
      document.removeEventListener("visibilitychange", handleFocusOrVisibility);
      window.clearInterval(intervalId);
    };
  }, [user, emailVerified, refreshVerificationStatus]);

  const getIdToken = useCallback(async () => {
    const firebaseAuth = getFirebaseAuth();
    const current = firebaseAuth?.currentUser;
    if (!current) return null;
    return current.getIdToken();
  }, []);

  const authedFetch = useCallback(
    async (input: string, init?: RequestInit) => {
      const [token, appCheckToken] = await Promise.all([
        getIdToken(),
        getClientAppCheckToken(),
      ]);
      const headers = new Headers(init?.headers);
      if (token) {
        headers.set("Authorization", `Bearer ${token}`);
      }
      if (appCheckToken) {
        headers.set("X-Firebase-AppCheck", appCheckToken);
      }
      const timeoutSignal =
        !init?.signal &&
        typeof AbortSignal !== "undefined" &&
        "timeout" in AbortSignal
          ? AbortSignal.timeout(60_000)
          : undefined;
      return fetch(input, {
        ...init,
        headers,
        signal: init?.signal ?? timeoutSignal,
      });
    },
    [getIdToken]
  );

  const resendVerificationEmail = useCallback(async () => {
    const firebaseAuth = getFirebaseAuth();
    if (firebaseAuth?.currentUser && !firebaseAuth.currentUser.emailVerified) {
      await sendEmailVerification(firebaseAuth.currentUser);
    }
  }, []);

  const signOut = useCallback(async () => {
    try {
      await clearAllSavedLessonsOffline();
    } finally {
      const firebaseAuth = getFirebaseAuth();
      if (firebaseAuth) {
        await firebaseSignOut(firebaseAuth);
      }
    }
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        configured,
        emailVerified,
        isAdmin,
        getIdToken,
        refreshVerificationStatus,
        authedFetch,
        resendVerificationEmail,
        signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
