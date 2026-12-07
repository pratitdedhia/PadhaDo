"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Download,
  Loader2,
  LogOut,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { useAuth } from "@/components/auth/AuthProvider";
import { PageSkeleton } from "@/components/ui/PageSkeleton";
import { ActionErrorBanner } from "@/components/ui/ActionErrorBanner";
import { AppShell } from "@/components/navigation/AppShell";
import { ProfileSection } from "@/components/settings/ProfileSection";
import {
  DAILY_CAPS,
  MAX_FILES_PER_SUBJECT,
  MAX_FILE_SIZE_MB,
  UNVERIFIED_DAILY_CAPS,
} from "@/lib/limits/study-limits";
import { clearAllSavedLessonsOffline } from "@/lib/offline/saved-lessons";
import {
  mapAccountControlError,
  reauthenticateCurrentUser,
  userHasPasswordProvider,
} from "@/lib/client/account-controls";
import {
  getCatchErrorMessage,
  getResponseErrorMessage,
} from "@/lib/client/api-error";

interface SubjectEntry {
  id: string;
  name: string;
}

export default function SettingsPage() {
  const router = useRouter();
  const { user, loading, configured, authedFetch, signOut } = useAuth();

  const [subjects, setSubjects] = useState<SubjectEntry[]>([]);
  const [downloading, setDownloading] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState("");
  const [deletePassword, setDeletePassword] = useState("");
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [deleteProgressLabel, setDeleteProgressLabel] = useState<string | null>(null);
  const [deleteSuccessMsg, setDeleteSuccessMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!configured) {
      router.replace("/login");
      return;
    }
    if (loading) return;
    if (!user) {
      router.replace("/login?next=/settings");
      return;
    }

    authedFetch("/api/subjects")
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (json?.subjects) setSubjects(json.subjects);
      })
      .catch(() => {});
  }, [configured, loading, user, authedFetch, router]);

  if (loading || !user) return <PageSkeleton />;

  async function handleLogout() {
    await signOut();
    router.replace("/");
  }

  async function handleExportData() {
    setDownloading(true);
    setError(null);
    try {
      const res = await authedFetch("/api/account/export");
      if (!res.ok) {
        setError(
          await getResponseErrorMessage(res, "Could not export your data right now.")
        );
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "padhado-data-export.json";
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(getCatchErrorMessage(err, "exporting your data"));
    } finally {
      setDownloading(false);
    }
  }

  async function handleDeleteSubject(id: string, name: string) {
    if (!window.confirm(`Delete "${name}" and all its study material permanently?`)) {
      return;
    }
    const prev = subjects;
    setSubjects((s) => s.filter((item) => item.id !== id));
    try {
      const res = await authedFetch(`/api/subjects/${id}`, { method: "DELETE" });
      if (!res.ok) {
        setSubjects(prev);
        setError(await getResponseErrorMessage(res, `Could not delete "${name}".`));
      }
    } catch (err) {
      setSubjects(prev);
      setError(getCatchErrorMessage(err, `deleting "${name}"`));
    }
  }

  async function handleDeleteAccount(e: React.FormEvent) {
    e.preventDefault();
    if (!user) return;
    if (deleteConfirm.trim().toUpperCase() !== "DELETE MY ACCOUNT") {
      setError('Type "DELETE MY ACCOUNT" to confirm.');
      return;
    }

    setDeletingAccount(true);
    setError(null);
    setDeleteSuccessMsg(null);
    try {
      setDeleteProgressLabel("Step 1 of 3: Confirming your identity...");
      try {
        await reauthenticateCurrentUser(user, deletePassword || undefined);
        await user.getIdToken(true);
      } catch (authErr) {
        setError(mapAccountControlError(authErr));
        setDeletingAccount(false);
        setDeleteProgressLabel(null);
        return;
      }

      setDeleteProgressLabel(
        "Step 2 of 3: Removing subjects, shared packs, and your login..."
      );
      const res = await authedFetch("/api/account", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirmation: deleteConfirm.trim() }),
      });
      if (!res.ok) {
        setError(await getResponseErrorMessage(res, "Could not delete account."));
        setDeletingAccount(false);
        setDeleteProgressLabel(null);
        return;
      }

      setDeleteProgressLabel("Step 3 of 3: Clearing offline saved lessons...");
      await clearAllSavedLessonsOffline();
      setDeleteSuccessMsg(
        "Your account and all study data have been permanently deleted."
      );
      await signOut();
      router.replace("/");
    } catch (err) {
      setError(getCatchErrorMessage(err, "deleting your account"));
      setDeletingAccount(false);
      setDeleteProgressLabel(null);
    }
  }

  return (
    <AppShell
      title="Settings"
      subtitle={user.email || "Account preferences"}
      backHref="/dashboard"
      backLabel="Back to subjects"
    >
      <div className="space-y-4">
        <ActionErrorBanner
          error={error}
          onRetry={() => setError(null)}
          retryLabel="Dismiss"
        />

        <ProfileSection />

        <section className="rounded-2xl border border-border bg-surface p-5 space-y-4">
          <div>
            <h2 className="text-base font-semibold">Account</h2>
            <p className="mt-1 text-sm text-text-muted">
              Signed in as <span className="font-medium text-text">{user.email}</span>
            </p>
          </div>

          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              disabled={downloading}
              onClick={handleExportData}
              className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl bg-accent px-4 text-sm font-semibold text-accent-fg disabled:opacity-60"
            >
              {downloading ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Download className="h-4 w-4" />
              )}
              Download my data
            </button>

            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl border border-border bg-surface-elevated px-4 text-sm font-semibold text-text hover:border-accent/60"
            >
              <LogOut className="h-4 w-4" />
              Log out
            </button>

            <Link
              href="/"
              className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl border border-border bg-bg px-4 text-sm font-medium text-text-muted hover:text-text"
            >
              <ArrowLeft className="h-4 w-4" />
              Back to home
            </Link>
          </div>
        </section>

        {subjects.length > 0 && (
          <section className="rounded-2xl border border-border bg-surface p-5 space-y-3">
            <h2 className="text-base font-semibold">Manage subjects</h2>
            <ul className="space-y-2">
              {subjects.map((s) => (
                <li
                  key={s.id}
                  className="flex items-center justify-between rounded-xl border border-border bg-bg px-3.5 py-2"
                >
                  <span className="text-sm font-medium">{s.name}</span>
                  <button
                    type="button"
                    onClick={() => handleDeleteSubject(s.id, s.name)}
                    aria-label={`Delete ${s.name}`}
                    className="inline-flex min-h-[44px] items-center gap-1 rounded-lg px-2.5 text-xs font-semibold text-rose-400 hover:bg-rose-500/10"
                  >
                    <Trash2 className="h-4 w-4" />
                    Delete
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section className="rounded-2xl border border-border bg-surface p-5">
          <div className="flex items-start gap-3">
            <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-accent" />
            <div>
              <h2 className="text-base font-semibold">Privacy &amp; ownership</h2>
              <p className="mt-1 text-sm text-text-muted">
                All subjects, uploaded notes, and study progress belong to your account and
                stay private unless you choose to publish a study pack to the Public
                Library.
              </p>
            </div>
          </div>
        </section>

        <section
          id="storage-limits-section"
          className="rounded-2xl border border-border bg-surface p-5 space-y-2.5"
        >
          <h2 className="text-base font-semibold">Storage &amp; limits</h2>
          <p className="text-sm leading-relaxed text-text-muted">
            Your original PDFs, Word documents, slides, and photos are never stored on our
            servers — only the extracted text from those pages is saved privately to power
            your topic maps, lessons, and quizzes.
          </p>
          <ul className="space-y-1 text-xs text-text-muted pl-4 list-disc">
            <li>
              Up to <span className="font-semibold text-text">{MAX_FILES_PER_SUBJECT} files</span>{" "}
              per subject, up to{" "}
              <span className="font-semibold text-text">{MAX_FILE_SIZE_MB} MB</span> per file.
            </li>
            <li>
              Daily verified allowance: up to{" "}
              <span className="font-semibold text-text">{DAILY_CAPS.uploadsCount} uploads</span>,{" "}
              <span className="font-semibold text-text">{DAILY_CAPS.ocrPages} scanned pages</span>, and{" "}
              <span className="font-semibold text-text">{DAILY_CAPS.lessonGenerations} AI lessons/quizzes</span>{" "}
              (starter unverified accounts get half: {UNVERIFIED_DAILY_CAPS.uploadsCount} uploads,{" "}
              {UNVERIFIED_DAILY_CAPS.ocrPages} pages, {UNVERIFIED_DAILY_CAPS.lessonGenerations} lessons).
            </li>
            <li>
              When free limits are reached, PadhaDo shows a friendly notice with tomorrow&apos;s
              reset note instead of failing unexpectedly, and everything you already created
              stays available to study.
            </li>
          </ul>
        </section>

        <section
          id="delete-account-section"
          className="rounded-2xl border border-rose-500/40 bg-rose-500/5 p-5 space-y-3"
        >
          <h2 className="text-base font-semibold text-rose-700 dark:text-rose-300">
            Delete my account
          </h2>
          <p className="text-xs leading-relaxed text-text-muted">
            What will be permanently erased: your login, all personal subjects, uploaded notes,
            past-year question papers, topic maps, lessons, quizzes, streaks, and any study
            packs you published to the Public Library (and your links to shared packs are
            removed). This cannot be undone.
          </p>

          {deleteSuccessMsg && (
            <div
              role="status"
              className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3.5 py-2.5 text-xs font-medium text-emerald-800 dark:text-emerald-200"
            >
              {deleteSuccessMsg}
            </div>
          )}

          {deleteProgressLabel && (
            <div
              role="status"
              aria-live="polite"
              className="flex items-center gap-2 rounded-xl border border-rose-500/30 bg-bg px-3.5 py-2.5 text-xs text-text"
            >
              <Loader2 className="h-4 w-4 animate-spin text-rose-500" />
              <span>{deleteProgressLabel}</span>
            </div>
          )}

          <form onSubmit={handleDeleteAccount} className="space-y-3">
            {userHasPasswordProvider(user) ? (
              <input
                aria-label="Current password to delete account"
                type="password"
                required
                autoComplete="current-password"
                value={deletePassword}
                onChange={(e) => setDeletePassword(e.target.value)}
                placeholder="Enter your current password to confirm"
                className="min-h-[46px] w-full rounded-xl border border-rose-500/40 bg-bg px-3.5 text-sm text-text placeholder:text-text-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              />
            ) : (
              <p className="text-[11px] text-text-muted">
                You&apos;ll be asked to confirm briefly with Google before deletion starts.
              </p>
            )}

            <input
              aria-label="Confirmation phrase to delete account"
              type="text"
              value={deleteConfirm}
              onChange={(e) => setDeleteConfirm(e.target.value)}
              placeholder='Type "DELETE MY ACCOUNT" to confirm'
              className="min-h-[46px] w-full rounded-xl border border-rose-500/40 bg-bg px-3.5 text-sm text-text placeholder:text-text-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            />
            <button
              type="submit"
              disabled={
                deletingAccount ||
                deleteConfirm.trim().toUpperCase() !== "DELETE MY ACCOUNT" ||
                (userHasPasswordProvider(user) && !deletePassword)
              }
              className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-rose-600 px-4 text-sm font-semibold text-white disabled:opacity-40"
            >
              {deletingAccount ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Trash2 className="h-4 w-4" />
              )}
              Delete my account and all data
            </button>
          </form>
        </section>
      </div>
    </AppShell>
  );
}
