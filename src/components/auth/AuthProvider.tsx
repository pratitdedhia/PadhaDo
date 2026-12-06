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
  authedFetch: async () => new Response(null, { status: 401 }),
  resendVerificationEmail: async () => {},
  signOut: async () => {},
});

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const configured = isFirebaseClientConfigured();
  const [user, setUser] = useState<User | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [loading, setLoading] = useState(configured);

  useEffect(() => {
    if (typeof window !== "undefined" && "serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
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
      return fetch(input, { ...init, headers });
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

  const emailVerified = Boolean(user?.emailVerified);

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        configured,
        emailVerified,
        isAdmin,
        getIdToken,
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
