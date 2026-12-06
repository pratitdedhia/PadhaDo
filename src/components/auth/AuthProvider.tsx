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
  signOut as firebaseSignOut,
  type User,
} from "firebase/auth";
import {
  getFirebaseAuth,
  initAppCheckIfConfigured,
  isFirebaseClientConfigured,
} from "@/lib/firebase";

interface AuthContextValue {
  user: User | null;
  loading: boolean;
  configured: boolean;
  getIdToken: () => Promise<string | null>;
  authedFetch: (input: string, init?: RequestInit) => Promise<Response>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue>({
  user: null,
  loading: true,
  configured: false,
  getIdToken: async () => null,
  authedFetch: async () => new Response(null, { status: 401 }),
  signOut: async () => {},
});

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const configured = isFirebaseClientConfigured();
  const [user, setUser] = useState<User | null>(null);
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

    const unsubscribe = onAuthStateChanged(firebaseAuth, (nextUser) => {
      setUser(nextUser);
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
      const token = await getIdToken();
      const headers = new Headers(init?.headers);
      if (token) {
        headers.set("Authorization", `Bearer ${token}`);
      }
      return fetch(input, { ...init, headers });
    },
    [getIdToken]
  );

  const signOut = useCallback(async () => {
    const firebaseAuth = getFirebaseAuth();
    if (firebaseAuth) {
      await firebaseSignOut(firebaseAuth);
    }
  }, []);

  return (
    <AuthContext.Provider
      value={{ user, loading, configured, getIdToken, authedFetch, signOut }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
