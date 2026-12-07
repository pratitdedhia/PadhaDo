"use client";

import { useState } from "react";
import { CheckCircle2, Loader2, MailCheck } from "lucide-react";
import { useAuth } from "@/components/auth/AuthProvider";

export function VerifiedEmailBanner({ actionLabel }: { actionLabel?: string }) {
  const {
    user,
    emailVerified,
    resendVerificationEmail,
    refreshVerificationStatus,
  } = useAuth();
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [checking, setChecking] = useState(false);
  const [statusNote, setStatusNote] = useState<string | null>(null);

  if (!user || emailVerified) return null;

  async function handleResend() {
    setSending(true);
    setStatusNote(null);
    try {
      await resendVerificationEmail();
      setSent(true);
      setStatusNote("Verification link sent — check your inbox and spam folder.");
    } catch {
      setStatusNote("Could not resend just now. Please wait a minute and try again.");
    } finally {
      setSending(false);
    }
  }

  async function handleCheckVerified() {
    setChecking(true);
    setStatusNote(null);
    try {
      const ok = await refreshVerificationStatus();
      if (!ok) {
        setStatusNote(
          "Not verified yet — click the link in your email first, then tap again."
        );
      }
    } finally {
      setChecking(false);
    }
  }

  return (
    <div
      role="status"
      className="rounded-2xl border border-amber-500/40 bg-amber-500/15 p-3.5 text-xs text-amber-900 dark:text-amber-200 space-y-2.5"
    >
      <div className="flex items-start gap-2.5">
        <MailCheck className="mt-0.5 h-4 w-4 shrink-0 text-amber-700 dark:text-amber-400" />
        <p className="leading-relaxed">
          {actionLabel
            ? `Verify your email address to unlock ${actionLabel} (Google sign-in is verified automatically).`
            : "Verify your email to unlock publishing and the Library (Google sign-in is verified automatically)."}
        </p>
      </div>

      {statusNote && (
        <p className="pl-6 text-[11px] font-medium text-amber-950/90 dark:text-amber-100">
          {statusNote}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2 pl-6">
        <button
          type="button"
          disabled={checking}
          onClick={handleCheckVerified}
          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-amber-600 px-3 font-semibold text-white hover:bg-amber-700 disabled:opacity-60"
        >
          {checking ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <CheckCircle2 className="h-3.5 w-3.5" />
          )}
          {checking ? "Checking..." : "I've verified my email"}
        </button>

        <button
          type="button"
          disabled={sending || sent}
          onClick={handleResend}
          className="min-h-[36px] rounded-lg border border-amber-600/40 bg-amber-500/20 px-3 font-semibold text-amber-950 hover:bg-amber-500/30 disabled:opacity-50 dark:border-amber-400/50 dark:bg-amber-400/15 dark:text-amber-100 dark:hover:bg-amber-400/25"
        >
          {sent ? "Verification email sent" : sending ? "Sending..." : "Resend verification email"}
        </button>
      </div>
    </div>
  );
}
