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
import { AppShell } from "@/components/navigation/AppShell";
import { clearAllSavedLessonsOffline } from "@/lib/offline/saved-lessons";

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
  const [deletingAccount, setDeletingAccount] = useState(false);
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
        setError("Could not export your data right now.");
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
    } catch {
      setError("Network error while exporting your data.");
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
    const res = await authedFetch(`/api/subjects/${id}`, { method: "DELETE" });
    if (!res.ok) {
      setSubjects(prev);
      setError(`Could not delete "${name}".`);
    }
  }

  async function handleDeleteAccount(e: React.FormEvent) {
    e.preventDefault();
    if (deleteConfirm.trim() !== "DELETE MY ACCOUNT") {
      setError('Type "DELETE MY ACCOUNT" exactly to confirm.');
      return;
    }

    setDeletingAccount(true);
    setError(null);
    try {
      const res = await authedFetch("/api/account", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirmation: "DELETE MY ACCOUNT" }),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        setError(j.error || "Could not delete account.");
        setDeletingAccount(false);
        return;
      }
      await clearAllSavedLessonsOffline();
      await signOut();
      router.replace("/");
    } catch {
      setError("Network error while deleting account.");
      setDeletingAccount(false);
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
        {error && (
          <div
            role="alert"
            className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-700 dark:text-rose-300"
          >
            {error}
          </div>
        )}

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

        <section className="rounded-2xl border border-rose-500/40 bg-rose-500/5 p-5 space-y-3">
          <h2 className="text-base font-semibold text-rose-700 dark:text-rose-300">
            Delete account permanently
          </h2>
          <p className="text-xs leading-relaxed text-text-muted">
            This permanently erases your account, all subjects, uploaded notes, PYQs,
            lessons, quizzes, and streaks. This cannot be undone.
          </p>
          <form onSubmit={handleDeleteAccount} className="space-y-3">
            <input
              type="text"
              value={deleteConfirm}
              onChange={(e) => setDeleteConfirm(e.target.value)}
              placeholder='Type "DELETE MY ACCOUNT" to confirm'
              className="min-h-[46px] w-full rounded-xl border border-rose-500/40 bg-bg px-3.5 text-sm text-text placeholder:text-text-muted focus:outline-none"
            />
            <button
              type="submit"
              disabled={deletingAccount || deleteConfirm.trim() !== "DELETE MY ACCOUNT"}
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
