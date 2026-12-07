"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  BadgeCheck,
  CheckCircle2,
  KeyRound,
  Loader2,
  LogOut,
  Mail,
  ShieldAlert,
  User as UserIcon,
} from "lucide-react";
import { useAuth } from "@/components/auth/AuthProvider";
import { PasswordStrengthMeter } from "@/components/auth/PasswordStrengthMeter";
import { ActionErrorBanner } from "@/components/ui/ActionErrorBanner";
import { getCatchErrorMessage, getResponseErrorMessage } from "@/lib/client/api-error";
import {
  changeUserPassword,
  mapAccountControlError,
  requestEmailChange,
  saveDisplayName,
  userHasPasswordProvider,
} from "@/lib/client/account-controls";

export function ProfileSection() {
  const router = useRouter();
  const {
    user,
    emailVerified,
    authedFetch,
    resendVerificationEmail,
    refreshVerificationStatus,
    signOut,
  } = useAuth();

  const [displayName, setDisplayName] = useState(user?.displayName || "");
  const [savingName, setSavingName] = useState(false);

  const [newEmail, setNewEmail] = useState("");
  const [emailPassword, setEmailPassword] = useState("");
  const [changingEmail, setChangingEmail] = useState(false);

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [changingPassword, setChangingPassword] = useState(false);

  const [checkingVerify, setCheckingVerify] = useState(false);
  const [resendingVerify, setResendingVerify] = useState(false);
  const [revokingAll, setRevokingAll] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  if (!user) return null;
  const hasPassword = userHasPasswordProvider(user);

  async function handleSaveName(e: React.FormEvent) {
    e.preventDefault();
    if (!user) return;
    setSavingName(true);
    setError(null);
    setNotice(null);
    try {
      const updated = await saveDisplayName(user, displayName, authedFetch);
      await refreshVerificationStatus();
      setDisplayName(updated);
      setNotice("Display name updated.");
    } catch (err) {
      setError(mapAccountControlError(err));
    } finally {
      setSavingName(false);
    }
  }

  async function handleChangeEmail(e: React.FormEvent) {
    e.preventDefault();
    if (!user) return;
    setChangingEmail(true);
    setError(null);
    setNotice(null);
    try {
      await requestEmailChange(user, newEmail, emailPassword || undefined);
      setNotice(
        `Verification link sent to ${newEmail.trim()}. Open that link to confirm your new email address.`
      );
      setNewEmail("");
      setEmailPassword("");
    } catch (err) {
      setError(mapAccountControlError(err));
    } finally {
      setChangingEmail(false);
    }
  }

  async function handleChangePassword(e: React.FormEvent) {
    e.preventDefault();
    if (!user) return;
    setChangingPassword(true);
    setError(null);
    setNotice(null);
    try {
      await changeUserPassword(user, {
        currentPassword,
        newPassword,
        confirmPassword,
      });
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setNotice("Password updated successfully.");
    } catch (err) {
      setError(mapAccountControlError(err));
    } finally {
      setChangingPassword(false);
    }
  }

  async function handleSignOutAllDevices() {
    setRevokingAll(true);
    setError(null);
    setNotice(null);
    try {
      const res = await authedFetch("/api/account/revoke", { method: "POST" });
      if (!res.ok) {
        setError(
          await getResponseErrorMessage(res, "Could not sign out other devices.")
        );
        return;
      }
      await signOut();
      router.replace("/login");
    } catch (err) {
      setError(getCatchErrorMessage(err, "signing out of all devices"));
    } finally {
      setRevokingAll(false);
    }
  }

  async function handleCheckVerify() {
    setCheckingVerify(true);
    setError(null);
    setNotice(null);
    try {
      const ok = await refreshVerificationStatus();
      setNotice(
        ok
          ? "Your email is verified!"
          : "Still waiting — open the verification link in your inbox, then check again."
      );
    } finally {
      setCheckingVerify(false);
    }
  }

  async function handleResendVerify() {
    setResendingVerify(true);
    setError(null);
    setNotice(null);
    try {
      await resendVerificationEmail();
      setNotice("Verification email sent. Check your inbox and spam folder.");
    } catch (err) {
      setError(mapAccountControlError(err));
    } finally {
      setResendingVerify(false);
    }
  }

  return (
    <section
      aria-label="Profile and account controls"
      className="rounded-2xl border border-border bg-surface p-5 space-y-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold">Profile</h2>
          <p className="mt-0.5 text-sm text-text-muted">{user.email}</p>
        </div>

        <span
          className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${
            emailVerified
              ? "bg-emerald-500/15 text-emerald-800 dark:text-emerald-300"
              : "bg-amber-500/20 text-amber-900 dark:text-amber-200"
          }`}
        >
          {emailVerified ? (
            <>
              <BadgeCheck className="h-3.5 w-3.5" />
              Verified
            </>
          ) : (
            <>
              <ShieldAlert className="h-3.5 w-3.5" />
              Not verified
            </>
          )}
        </span>
      </div>

      {!emailVerified && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-900 dark:text-amber-200 space-y-2">
          <p>
            Verify your email to double your daily study limits and unlock publishing in the
            Public Library.
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={checkingVerify}
              onClick={handleCheckVerify}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-amber-600 px-3 font-semibold text-white disabled:opacity-60"
            >
              {checkingVerify ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <CheckCircle2 className="h-3.5 w-3.5" />
              )}
              {checkingVerify ? "Checking..." : "I've verified my email"}
            </button>
            <button
              type="button"
              disabled={resendingVerify}
              onClick={handleResendVerify}
              className="min-h-[36px] rounded-lg border border-amber-600/40 px-3 font-semibold"
            >
              {resendingVerify ? "Sending..." : "Resend verification email"}
            </button>
          </div>
        </div>
      )}

      <ActionErrorBanner error={error} onRetry={() => setError(null)} retryLabel="Dismiss" />

      {notice && (
        <div
          role="status"
          className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-800 dark:text-emerald-200"
        >
          {notice}
        </div>
      )}

      {/* Display name */}
      <form onSubmit={handleSaveName} className="space-y-2.5 border-t border-border pt-4">
        <label htmlFor="profile-display-name" className="block text-xs font-semibold text-text">
          Display name
        </label>
        <div className="flex flex-col gap-2 sm:flex-row">
          <div className="relative flex-1">
            <UserIcon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted" />
            <input
              id="profile-display-name"
              type="text"
              required
              minLength={2}
              maxLength={60}
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="Your name"
              className="min-h-[44px] w-full rounded-xl border border-border bg-bg pl-9 pr-3 text-sm text-text focus:border-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            />
          </div>
          <button
            type="submit"
            disabled={savingName}
            className="inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-xl bg-accent px-4 text-xs font-semibold text-accent-fg disabled:opacity-60"
          >
            {savingName ? "Saving..." : "Save name"}
          </button>
        </div>
      </form>

      {/* Change email */}
      <form onSubmit={handleChangeEmail} className="space-y-2.5 border-t border-border pt-4">
        <div className="flex items-center gap-1.5">
          <Mail className="h-3.5 w-3.5 text-accent" />
          <h3 className="text-xs font-semibold text-text">Change email</h3>
        </div>
        <p className="text-[11px] text-text-muted">
          We&apos;ll send a confirmation link to your new email first. Requires recent sign-in
          confirmation.
        </p>
        <div className="grid gap-2 sm:grid-cols-2">
          <input
            aria-label="New email address"
            type="email"
            required
            value={newEmail}
            onChange={(e) => setNewEmail(e.target.value)}
            placeholder="New email address"
            className="min-h-[44px] rounded-xl border border-border bg-bg px-3 text-sm text-text focus:border-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          />
          {hasPassword && (
            <input
              aria-label="Current password to change email"
              type="password"
              required
              value={emailPassword}
              onChange={(e) => setEmailPassword(e.target.value)}
              placeholder="Current password"
              className="min-h-[44px] rounded-xl border border-border bg-bg px-3 text-sm text-text focus:border-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            />
          )}
        </div>
        <button
          type="submit"
          disabled={changingEmail}
          className="inline-flex min-h-[42px] items-center justify-center rounded-xl border border-border bg-surface-elevated px-4 text-xs font-semibold text-text hover:border-accent/60 disabled:opacity-60"
        >
          {changingEmail ? "Sending link..." : "Send confirmation to new email"}
        </button>
      </form>

      {/* Change password */}
      <div className="space-y-2.5 border-t border-border pt-4">
        <div className="flex items-center gap-1.5">
          <KeyRound className="h-3.5 w-3.5 text-accent" />
          <h3 className="text-xs font-semibold text-text">Change password</h3>
        </div>
        {hasPassword ? (
          <form onSubmit={handleChangePassword} className="space-y-2.5">
            <input
              aria-label="Current password"
              type="password"
              required
              autoComplete="current-password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              placeholder="Current password"
              className="min-h-[44px] w-full rounded-xl border border-border bg-bg px-3 text-sm text-text focus:border-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            />
            <div>
              <input
                aria-label="New password"
                type="password"
                required
                minLength={8}
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="New password (at least 8 characters)"
                className="min-h-[44px] w-full rounded-xl border border-border bg-bg px-3 text-sm text-text focus:border-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              />
              <PasswordStrengthMeter password={newPassword} email={user.email} />
            </div>
            <input
              aria-label="Confirm new password"
              type="password"
              required
              minLength={8}
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Confirm new password"
              className="min-h-[44px] w-full rounded-xl border border-border bg-bg px-3 text-sm text-text focus:border-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            />
            <button
              type="submit"
              disabled={changingPassword}
              className="inline-flex min-h-[42px] items-center justify-center rounded-xl border border-border bg-surface-elevated px-4 text-xs font-semibold text-text hover:border-accent/60 disabled:opacity-60"
            >
              {changingPassword ? "Updating..." : "Update password"}
            </button>
          </form>
        ) : (
          <p className="text-xs text-text-muted">
            You signed in with Google, so your password is managed through your Google account.
          </p>
        )}
      </div>

      {/* Sign out of all devices */}
      <div className="border-t border-border pt-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-xs font-semibold text-text">Active sessions</h3>
          <p className="text-[11px] text-text-muted">
            Ends sign-in sessions across all phones and browsers you use.
          </p>
        </div>
        <button
          type="button"
          disabled={revokingAll}
          onClick={handleSignOutAllDevices}
          className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-border bg-bg px-3.5 text-xs font-semibold text-text hover:border-rose-400/60 disabled:opacity-60"
        >
          {revokingAll ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <LogOut className="h-3.5 w-3.5" />
          )}
          Sign out of all devices
        </button>
      </div>
    </section>
  );
}
