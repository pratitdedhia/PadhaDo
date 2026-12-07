"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  applyActionCode,
  confirmPasswordReset,
  verifyPasswordResetCode,
} from "firebase/auth";
import { ArrowLeft, CheckCircle2, Eye, EyeOff, Loader2, Lock } from "lucide-react";
import { getFirebaseAuth } from "@/lib/firebase";
import { PasswordStrengthMeter } from "@/components/auth/PasswordStrengthMeter";
import { ThemeToggle } from "@/components/ui/ThemeToggle";
import { evaluatePasswordStrength } from "@/lib/validation/password";

function AuthActionInner() {
  const sp = useSearchParams();
  const mode = sp.get("mode") || "";
  const oobCode = sp.get("oobCode") || "";

  const [checking, setChecking] = useState(true);
  const [accountEmail, setAccountEmail] = useState<string | null>(null);
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [doneMessage, setDoneMessage] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function init() {
      const firebaseAuth = getFirebaseAuth();
      if (!firebaseAuth || !oobCode || (mode !== "resetPassword" && mode !== "verifyEmail")) {
        if (active) {
          setError("This link is missing required details or has already been used.");
          setChecking(false);
        }
        return;
      }

      try {
        if (mode === "resetPassword") {
          const email = await verifyPasswordResetCode(firebaseAuth, oobCode);
          if (active) setAccountEmail(email);
        } else if (mode === "verifyEmail") {
          await applyActionCode(firebaseAuth, oobCode);
          if (active) {
            setDoneMessage("Your email address is verified! You can return to PadhaDo now.");
          }
        }
      } catch {
        if (active) {
          setError("This link has expired or already been used. Request a fresh one from PadhaDo.");
        }
      } finally {
        if (active) setChecking(false);
      }
    }
    void init();
    return () => {
      active = false;
    };
  }, [mode, oobCode]);

  async function handleResetSubmit(e: React.FormEvent) {
    e.preventDefault();
    const firebaseAuth = getFirebaseAuth();
    if (!firebaseAuth || !oobCode) return;

    const pwCheck = evaluatePasswordStrength(newPassword, accountEmail);
    if (!pwCheck.valid) {
      setError(pwCheck.primaryError || "Please choose a stronger password.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      await confirmPasswordReset(firebaseAuth, oobCode, newPassword);
      setDoneMessage("Your password has been updated. You can now log in with your new password.");
    } catch {
      setError("Could not reset your password. The link may have expired — please request a new reset email.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-between px-4 py-6">
      <header className="flex items-center justify-between">
        <Link
          href="/login"
          className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-border bg-surface-elevated px-3 text-sm font-medium text-text"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to login
        </Link>
        <ThemeToggle />
      </header>

      <section className="my-auto py-8">
        {checking ? (
          <div className="flex items-center gap-2 text-sm text-text-muted">
            <Loader2 className="h-4 w-4 animate-spin" />
            Checking your link...
          </div>
        ) : doneMessage ? (
          <div className="space-y-4 rounded-2xl border border-emerald-500/40 bg-emerald-500/10 p-5">
            <div className="flex items-start gap-2.5 text-emerald-800 dark:text-emerald-200">
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" />
              <p className="text-sm font-medium">{doneMessage}</p>
            </div>
            <Link
              href="/login"
              className="inline-flex min-h-[44px] w-full items-center justify-center rounded-xl bg-accent px-4 text-sm font-semibold text-accent-fg"
            >
              Continue to PadhaDo
            </Link>
          </div>
        ) : mode === "resetPassword" && accountEmail ? (
          <form onSubmit={handleResetSubmit} className="space-y-4">
            <div>
              <h1 className="text-2xl font-bold tracking-tight">Choose a new password</h1>
              <p className="mt-1 text-sm text-text-muted">Account: {accountEmail}</p>
            </div>

            {error && (
              <div
                role="alert"
                className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-700 dark:text-rose-300"
              >
                {error}
              </div>
            )}

            <div>
              <label htmlFor="newPassword" className="mb-1.5 block text-sm font-medium">
                New password
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted" />
                <input
                  id="newPassword"
                  type={showPassword ? "text" : "password"}
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="At least 8 characters"
                  className="min-h-[48px] w-full rounded-xl border border-border bg-surface pl-10 pr-12 text-base text-text focus:border-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((s) => !s)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  className="absolute right-1.5 top-1/2 inline-flex min-h-[40px] min-w-[40px] -translate-y-1/2 items-center justify-center rounded-lg text-text-muted hover:text-text"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              <PasswordStrengthMeter password={newPassword} email={accountEmail} />
            </div>

            <div>
              <label htmlFor="confirmNewPassword" className="mb-1.5 block text-sm font-medium">
                Confirm new password
              </label>
              <input
                id="confirmNewPassword"
                type={showPassword ? "text" : "password"}
                required
                minLength={8}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Re-enter new password"
                className="min-h-[48px] w-full rounded-xl border border-border bg-surface px-4 text-base text-text focus:border-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="flex min-h-[50px] w-full items-center justify-center gap-2 rounded-2xl bg-accent px-4 text-base font-semibold text-accent-fg disabled:opacity-60"
            >
              {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
              Update password
            </button>
          </form>
        ) : (
          <div className="rounded-2xl border border-rose-500/40 bg-rose-500/10 p-5 text-sm text-rose-700 dark:text-rose-300">
            {error || "This link is invalid or expired."}
          </div>
        )}
      </section>

      <footer className="text-center text-xs text-text-muted">
        PadhaDo account security
      </footer>
    </main>
  );
}

export default function AuthActionPage() {
  return (
    <Suspense fallback={<div className="p-8 text-sm text-text-muted">Loading...</div>}>
      <AuthActionInner />
    </Suspense>
  );
}
