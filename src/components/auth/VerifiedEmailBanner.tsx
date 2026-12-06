"use client";

import { useState } from "react";
import { MailCheck } from "lucide-react";
import { useAuth } from "@/components/auth/AuthProvider";

export function VerifiedEmailBanner({ actionLabel }: { actionLabel?: string }) {
  const { user, emailVerified, resendVerificationEmail } = useAuth();
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);

  if (!user || emailVerified) return null;

  async function handleResend() {
    setSending(true);
    try {
      await resendVerificationEmail();
      setSent(true);
    } catch {
      // Ignore transient rate limits from Firebase Auth
    } finally {
      setSending(false);
    }
  }

  return (
    <div
      role="status"
      className="rounded-2xl border border-amber-500/40 bg-amber-500/15 p-3.5 text-xs text-amber-900 dark:text-amber-200 space-y-2"
    >
      <div className="flex items-start gap-2.5">
        <MailCheck className="mt-0.5 h-4 w-4 shrink-0 text-amber-700 dark:text-amber-400" />
        <p className="leading-relaxed">
          Please verify your email address{" "}
          {actionLabel ? `before you ${actionLabel}` : "to continue"}. Once verified,
          reload the page (Google sign-in is verified automatically).
        </p>
      </div>
      <div className="flex items-center gap-2 pl-6">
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
