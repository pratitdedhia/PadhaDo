"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  createUserWithEmailAndPassword,
  getRedirectResult,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  updateProfile,
} from "firebase/auth";
import {
  ArrowLeft,
  BookOpen,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Mail,
  User as UserIcon,
} from "lucide-react";
import { getFirebaseAuth, googleProvider } from "@/lib/firebase";
import { useAuth } from "@/components/auth/AuthProvider";
import { PasswordStrengthMeter } from "@/components/auth/PasswordStrengthMeter";
import { ThemeToggle } from "@/components/ui/ThemeToggle";
import { evaluatePasswordStrength } from "@/lib/validation/password";

interface AuthFormClientProps {
  mode: "login" | "register";
  nextPath: string;
}

function mapAuthError(err: unknown): string {
  const code =
    err && typeof err === "object" && "code" in err
      ? String((err as { code?: string }).code)
      : "";

  switch (code) {
    case "auth/invalid-credential":
    case "auth/wrong-password":
    case "auth/user-not-found":
      return "Incorrect email or password. Please check and try again.";
    case "auth/email-already-in-use":
      return "An account with this email already exists. Try logging in instead.";
    case "auth/weak-password":
    case "auth/password-does-not-meet-requirements":
      return "Please choose a stronger password (at least 8 characters and not easy to guess).";
    case "auth/invalid-email":
      return "Please enter a valid email address.";
    case "auth/network-request-failed":
      return "Could not connect right now. Check your internet connection and try again.";
    case "auth/too-many-requests":
      return "Too many attempts. Please wait a minute and try again.";
    case "auth/user-disabled":
      return "This account has been disabled.";
    case "auth/popup-closed-by-user":
      return "Sign-in window was closed before finishing.";
    default:
      return "Sign-in could not be completed right now. Please try again.";
  }
}

export function AuthFormClient({ mode, nextPath }: AuthFormClientProps) {
  const router = useRouter();
  const { user, loading: authLoading, configured } = useAuth();
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [rightsAccepted, setRightsAccepted] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const isRegister = mode === "register";

  useEffect(() => {
    const firebaseAuth = getFirebaseAuth();
    if (!configured || !firebaseAuth) return;

    getRedirectResult(firebaseAuth)
      .then((res) => {
        if (res?.user) {
          router.replace(nextPath);
        }
      })
      .catch((err) => {
        setError(mapAuthError(err));
      });
  }, [configured, router, nextPath]);

  useEffect(() => {
    if (!authLoading && user) {
      router.replace(nextPath);
    }
  }, [authLoading, user, router, nextPath]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const firebaseAuth = getFirebaseAuth();
    if (!configured || !firebaseAuth) {
      setError("Sign-in is temporarily unavailable. Please try again shortly.");
      return;
    }

    setError(null);
    setInfo(null);

    if (isRegister) {
      const pwCheck = evaluatePasswordStrength(password, email.trim());
      if (!pwCheck.valid) {
        setError(pwCheck.primaryError || "Please choose a stronger password.");
        return;
      }
      if (password !== confirmPassword) {
        setError("Passwords do not match.");
        return;
      }
      if (!rightsAccepted) {
        setError("Please tick the box below to confirm your upload terms.");
        return;
      }
    }

    setSubmitting(true);
    try {
      if (isRegister) {
        const cred = await createUserWithEmailAndPassword(
          firebaseAuth,
          email.trim(),
          password
        );
        if (displayName.trim()) {
          await updateProfile(cred.user, { displayName: displayName.trim() });
        }
        const token = await cred.user.getIdToken();
        await fetch("/api/onboarding", {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            rightsAccepted: true,
            ...(displayName.trim() ? { displayName: displayName.trim() } : {}),
          }),
        }).catch(() => {});
      } else {
        await signInWithEmailAndPassword(firebaseAuth, email.trim(), password);
      }
      router.replace(nextPath);
    } catch (err) {
      setError(mapAuthError(err));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleGoogleAuth() {
    const firebaseAuth = getFirebaseAuth();
    if (!configured || !firebaseAuth) {
      setError("Sign-in is temporarily unavailable. Please try again shortly.");
      return;
    }

    setError(null);
    setInfo(null);
    if (isRegister && !rightsAccepted) {
      setError("Please tick the confirmation box above before signing up.");
      return;
    }
    setSubmitting(true);

    try {
      const cred = await signInWithPopup(firebaseAuth, googleProvider);
      if (isRegister) {
        const token = await cred.user.getIdToken();
        await fetch("/api/onboarding", {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ rightsAccepted: true }),
        }).catch(() => {});
      }
      router.replace(nextPath);
    } catch (err: unknown) {
      const code =
        err && typeof err === "object" && "code" in err
          ? String((err as { code?: string }).code)
          : "";
      if (code === "auth/popup-blocked") {
        await signInWithRedirect(firebaseAuth, googleProvider);
        return;
      }
      setError(mapAuthError(err));
      setSubmitting(false);
    }
  }

  async function handleForgotPassword() {
    const firebaseAuth = getFirebaseAuth();
    if (!configured || !firebaseAuth) {
      setError("Password reset is temporarily unavailable.");
      return;
    }
    if (!email.trim()) {
      setError("Enter your email address first, then tap Forgot password.");
      return;
    }
    setError(null);
    setInfo(null);
    try {
      await sendPasswordResetEmail(firebaseAuth, email.trim());
      setInfo("Password reset link sent! Check your email inbox.");
    } catch (err) {
      setError(mapAuthError(err));
    }
  }

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-between px-4 py-6">
      <header className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Link
            href="/"
            aria-label="Back to home"
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-border bg-surface-elevated text-text"
          >
            <ArrowLeft className="h-5 w-5" />
          </Link>
          <Link href="/" className="flex items-center gap-2">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-accent text-accent-fg">
              <BookOpen className="h-4 w-4" />
            </div>
            <span className="text-base font-bold tracking-tight">PadhaDo</span>
          </Link>
        </div>
        <ThemeToggle />
      </header>

      <section className="my-auto py-6">
        <div className="mb-6">
          <h1 className="text-2xl font-bold tracking-tight">
            {isRegister ? "Create your free account" : "Welcome back"}
          </h1>
          <p className="mt-1.5 text-sm text-text-muted">
            {isRegister
              ? "Upload your notes and past-year papers and start revising in minutes."
              : "Log in to open your subjects and study reels."}
          </p>
        </div>

        {error && (
          <div
            role="alert"
            className="mb-4 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-700 dark:text-rose-300"
          >
            {error}
          </div>
        )}

        {info && (
          <div
            role="status"
            className="mb-4 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-800 dark:text-emerald-300"
          >
            {info}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {isRegister && (
            <div>
              <label htmlFor="displayName" className="mb-1.5 block text-sm font-medium">
                Your name <span className="text-text-muted">(optional)</span>
              </label>
              <div className="relative">
                <UserIcon className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted" />
                <input
                  id="displayName"
                  type="text"
                  maxLength={60}
                  autoComplete="name"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="e.g., Aarav"
                  className="min-h-[48px] w-full rounded-xl border border-border bg-surface pl-10 pr-4 text-base text-text placeholder:text-text-muted focus:border-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                />
              </div>
            </div>
          )}

          <div>
            <label htmlFor="email" className="mb-1.5 block text-sm font-medium">
              Email
            </label>
            <div className="relative">
              <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted" />
              <input
                id="email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@college.edu"
                className="min-h-[48px] w-full rounded-xl border border-border bg-surface pl-10 pr-4 text-base text-text placeholder:text-text-muted focus:border-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              />
            </div>
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label htmlFor="password" className="block text-sm font-medium">
                Password
              </label>
              {!isRegister && (
                <button
                  type="button"
                  onClick={handleForgotPassword}
                  className="text-xs font-medium text-accent hover:underline"
                >
                  Forgot password?
                </button>
              )}
            </div>
            <div className="relative">
              <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted" />
              <input
                id="password"
                type={showPassword ? "text" : "password"}
                required
                minLength={8}
                autoComplete={isRegister ? "new-password" : "current-password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="At least 8 characters"
                className="min-h-[48px] w-full rounded-xl border border-border bg-surface pl-10 pr-12 text-base text-text placeholder:text-text-muted focus:border-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              />
              <button
                type="button"
                onClick={() => setShowPassword((s) => !s)}
                aria-label={showPassword ? "Hide password" : "Show password"}
                className="absolute right-1.5 top-1/2 inline-flex min-h-[40px] min-w-[40px] -translate-y-1/2 items-center justify-center rounded-lg text-text-muted hover:text-text"
              >
                {showPassword ? (
                  <EyeOff className="h-4 w-4" />
                ) : (
                  <Eye className="h-4 w-4" />
                )}
              </button>
            </div>
            {isRegister && (
              <PasswordStrengthMeter password={password} email={email} />
            )}
          </div>

          {isRegister && (
            <>
              <div>
                <label
                  htmlFor="confirmPassword"
                  className="mb-1.5 block text-sm font-medium"
                >
                  Confirm password
                </label>
                <div className="relative">
                  <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted" />
                  <input
                    id="confirmPassword"
                    type={showPassword ? "text" : "password"}
                    required
                    minLength={8}
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter password"
                    className="min-h-[48px] w-full rounded-xl border border-border bg-surface pl-10 pr-4 text-base text-text placeholder:text-text-muted focus:border-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                  />
                </div>
              </div>

              <label className="flex min-h-[44px] cursor-pointer items-start gap-3 rounded-xl border border-border bg-surface p-3">
                <input
                  type="checkbox"
                  checked={rightsAccepted}
                  onChange={(e) => setRightsAccepted(e.target.checked)}
                  className="mt-0.5 h-5 w-5 shrink-0 accent-indigo-500"
                />
                <span className="text-xs leading-relaxed text-text-muted">
                  I am 18 or older and confirm I will only upload material I have the right
                  to use for personal study. Extracted study text and scanned page images
                  are sent to Google Gemini to build lessons; see our{" "}
                  <Link href="/privacy" className="text-accent underline underline-offset-2">
                    Privacy Policy
                  </Link>
                  .
                </span>
              </label>
            </>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="flex min-h-[50px] w-full items-center justify-center gap-2 rounded-2xl bg-accent px-4 py-3 text-base font-semibold text-accent-fg hover:opacity-95 disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
            {isRegister ? "Sign up free" : "Log in"}
          </button>
        </form>

        <div className="my-5 flex items-center gap-3">
          <div className="h-px flex-1 bg-border" />
          <span className="text-xs uppercase tracking-wider text-text-muted">or</span>
          <div className="h-px flex-1 bg-border" />
        </div>

        <button
          type="button"
          onClick={handleGoogleAuth}
          disabled={submitting}
          className="flex min-h-[50px] w-full items-center justify-center gap-2.5 rounded-2xl border border-border bg-surface px-4 py-3 text-base font-medium text-text hover:bg-surface-elevated disabled:opacity-60"
        >
          <svg className="h-5 w-5" viewBox="0 0 24 24" aria-hidden="true">
            <path
              fill="currentColor"
              d="M21.35 11.1h-9.17v2.73h6.51c-.33 3.81-3.5 5.44-6.5 5.44C8.36 19.27 5 16.25 5 12c0-4.1 3.2-7.27 7.2-7.27c3.09 0 4.9 1.97 4.9 1.97L19 4.72S16.56 2 12.1 2C6.42 2 2.03 6.8 2.03 12c0 5.05 4.13 10 10.22 10c5.35 0 9.25-3.67 9.25-9.09c0-1.15-.15-1.81-.15-1.81Z"
            />
          </svg>
          Continue with Google
        </button>

        <p className="mt-6 text-center text-sm text-text-muted">
          {isRegister ? "Already have an account?" : "New to PadhaDo?"}{" "}
          <Link
            href={isRegister ? "/login" : "/register"}
            className="inline-flex min-h-[44px] items-center px-1 font-semibold text-accent hover:underline"
          >
            {isRegister ? "Log in" : "Sign up free"}
          </Link>
        </p>
      </section>

      <footer className="text-center text-xs text-text-muted">
        Private by default • Your notes belong only to you
      </footer>
    </main>
  );
}
