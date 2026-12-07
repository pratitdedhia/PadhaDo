"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  BookOpen,
  Calendar,
  ChevronRight,
  Globe,
  Plus,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { OnboardingFlow } from "@/components/auth/OnboardingFlow";
import { useAuth } from "@/components/auth/AuthProvider";
import { PageSkeleton } from "@/components/ui/PageSkeleton";
import { ActionErrorBanner } from "@/components/ui/ActionErrorBanner";
import { AppShell } from "@/components/navigation/AppShell";
import { useModalAccessibility } from "@/lib/client/use-modal-a11y";
import {
  getCatchErrorMessage,
  getResponseErrorMessage,
} from "@/lib/client/api-error";
import {
  MAX_EXAM_YEAR,
  MIN_EXAM_YEAR,
  validateOptionalExamDate,
} from "@/lib/validation/dates";

export interface SubjectItem {
  id: string;
  name: string;
  examDate: string | null;
  documentCount: number;
  sourceType?: "owned" | "linked";
  packId?: string | null;
  packLicense?: string | null;
  packStatus?: "active" | "removed" | null;
  isDemo?: boolean;
  createdAt: string;
}

export function SubjectsHomeClient() {
  const router = useRouter();
  const { user, loading: authLoading, configured, authedFetch } = useAuth();
  const [dataLoading, setDataLoading] = useState(true);
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [subjects, setSubjects] = useState<SubjectItem[]>([]);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [name, setName] = useState("");
  const [examDate, setExamDate] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [seedingDemo, setSeedingDemo] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  const subjectDialogRef = useRef<HTMLDivElement | null>(null);
  const closeSheet = useCallback(() => {
    setSheetOpen(false);
    setError(null);
    setFormError(null);
  }, []);
  useModalAccessibility(sheetOpen, subjectDialogRef, closeSheet);

  useEffect(() => {
    if (!configured) {
      router.replace("/login");
      return;
    }
    if (authLoading) return;
    if (!user) {
      router.replace("/login?next=/dashboard");
      return;
    }

    let cancelled = false;
    async function load() {
      setDataLoading(true);
      try {
        const [profileRes, subjectsRes] = await Promise.all([
          authedFetch("/api/onboarding"),
          authedFetch("/api/subjects"),
        ]);

        if (cancelled) return;

        if (profileRes.ok) {
          const pJson = await profileRes.json();
          setShowOnboarding(!pJson.profile?.onboardingCompleted);
        }
        if (subjectsRes.ok) {
          const sJson = await subjectsRes.json();
          setSubjects(sJson.subjects ?? []);
          setError(null);
        } else {
          setError(await getResponseErrorMessage(subjectsRes, "Could not load your subjects."));
        }
      } catch (err) {
        if (!cancelled) {
          setError(getCatchErrorMessage(err, "loading your subjects"));
        }
      } finally {
        if (!cancelled) setDataLoading(false);
      }
    }

    load();
    return () => {
      cancelled = true;
    };
  }, [configured, authLoading, user, authedFetch, router, reloadTick]);

  if (authLoading || dataLoading || !user) {
    return <PageSkeleton />;
  }

  if (showOnboarding) {
    return (
      <OnboardingFlow
        onComplete={() => {
          setShowOnboarding(false);
          if (subjects.length === 0) setSheetOpen(true);
        }}
      />
    );
  }

  async function handleCreateSubject(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    setError(null);

    const dateErr = validateOptionalExamDate(examDate);
    if (dateErr) {
      setFormError(dateErr);
      return;
    }

    setSubmitting(true);

    try {
      const res = await authedFetch("/api/subjects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          examDate: examDate ? examDate.trim() : null,
        }),
      });

      if (!res.ok) {
        const msg = await getResponseErrorMessage(res, "Could not create subject.");
        setFormError(msg);
        return;
      }

      const json = await res.json();
      const created: SubjectItem = json.subject;
      setSubjects((prev) => [created, ...prev]);
      setName("");
      setExamDate("");
      setSheetOpen(false);
      router.push(`/subjects/${created.id}/upload`);
    } catch (err) {
      setError(getCatchErrorMessage(err, "creating your subject"));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDeleteSubject(id: string, subjectName: string) {
    if (!window.confirm(`Delete "${subjectName}" and all its study material?`)) {
      return;
    }

    const previous = subjects;
    setSubjects((prev) => prev.filter((s) => s.id !== id));

    try {
      const res = await authedFetch(`/api/subjects/${id}`, { method: "DELETE" });
      if (!res.ok) {
        setSubjects(previous);
        setError(await getResponseErrorMessage(res, "Could not delete subject."));
      }
    } catch (err) {
      setSubjects(previous);
      setError(getCatchErrorMessage(err, "deleting subject"));
    }
  }

  async function handleTryDemo() {
    setSeedingDemo(true);
    setError(null);
    try {
      const res = await authedFetch("/api/subjects/demo", { method: "POST" });
      if (!res.ok) {
        setError(await getResponseErrorMessage(res, "Could not load sample subject."));
        return;
      }
      const json = await res.json();
      if (json.subject) {
        setSubjects((prev) => [
          json.subject,
          ...prev.filter((s) => s.id !== json.subject.id),
        ]);
      }
    } catch (err) {
      setError(getCatchErrorMessage(err, "loading sample subject"));
    } finally {
      setSeedingDemo(false);
    }
  }

  return (
    <AppShell
      title="Your Subjects"
      subtitle={user.displayName || user.email || "Personal study space"}
    >
      <ActionErrorBanner
        error={error}
        onRetry={() => {
          setError(null);
          setReloadTick((n) => n + 1);
        }}
        className="mb-4"
      />

      <div className="mb-4 flex items-center justify-between gap-2">
        <p className="text-sm text-text-muted">
          Pick a subject to upload notes, check important topics, or start learning.
        </p>
        <div className="flex shrink-0 items-center gap-2">
          <Link
            href="/library"
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-border bg-surface-elevated px-3 text-xs font-semibold text-text hover:border-accent/60"
          >
            <Globe className="h-4 w-4 text-accent" />
            Library
          </Link>
          <button
            type="button"
            onClick={() => setSheetOpen(true)}
            className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl bg-accent px-4 text-sm font-semibold text-accent-fg hover:opacity-95"
          >
            <Plus className="h-4 w-4" />
            New Subject
          </button>
        </div>
      </div>

      {subjects.length === 0 ? (
        <div className="mt-6 rounded-3xl border border-dashed border-border bg-surface p-6 text-center">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-accent/15 text-accent">
            <BookOpen className="h-6 w-6" />
          </div>
          <h2 className="text-lg font-semibold">No subjects yet</h2>
          <p className="mt-1.5 text-sm text-text-muted">
            Create your first subject (like DBMS or Operating Systems) and upload your
            notes and past-year papers.
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => setSheetOpen(true)}
              className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-accent px-5 py-3 text-sm font-semibold text-accent-fg"
            >
              <Plus className="h-5 w-5" />
              Create first subject
            </button>
            <button
              type="button"
              disabled={seedingDemo}
              onClick={handleTryDemo}
              className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-border bg-surface-elevated px-4 py-3 text-sm font-semibold text-text hover:border-accent/60 disabled:opacity-60"
            >
              {seedingDemo ? "Loading demo..." : "Try sample demo subject"}
            </button>
          </div>
        </div>
      ) : (
        <ul className="space-y-3" aria-label="Subjects list">
          {subjects.map((subject) => (
            <li
              key={subject.id}
              className="flex items-center gap-2 rounded-2xl border border-border bg-surface p-3"
            >
              <Link
                href={`/subjects/${subject.id}`}
                className="flex min-h-[48px] flex-1 items-center justify-between gap-3 rounded-xl px-2 py-1 hover:bg-surface-elevated/60"
              >
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-base font-semibold">{subject.name}</p>
                    {subject.isDemo && (
                      <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-semibold text-amber-900 dark:text-amber-200">
                        Demo data
                      </span>
                    )}
                    {subject.sourceType === "linked" && (
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                          subject.packStatus === "removed"
                            ? "bg-rose-500/15 text-rose-700 dark:text-rose-300"
                            : "bg-accent/15 text-accent"
                        }`}
                      >
                        {subject.packStatus === "removed" ? "Pack removed" : "Shared pack"}
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 flex items-center gap-1.5 text-xs text-text-muted">
                    <Calendar className="h-3.5 w-3.5" />
                    {subject.examDate
                      ? `Exam: ${subject.examDate}`
                      : subject.sourceType === "linked"
                        ? subject.packLicense || "Linked from Public Library"
                        : `${subject.documentCount} files uploaded`}
                  </p>
                </div>
                <ChevronRight className="h-5 w-5 shrink-0 text-text-muted" />
              </Link>

              {subject.sourceType !== "linked" && (
                <Link
                  href={`/subjects/${subject.id}/upload`}
                  aria-label={`Upload files for ${subject.name}`}
                  className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-border bg-surface-elevated text-text hover:border-accent/60"
                >
                  <Upload className="h-4 w-4" />
                </Link>
              )}

              <button
                type="button"
                onClick={() => handleDeleteSubject(subject.id, subject.name)}
                aria-label={`Delete ${subject.name}`}
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-border bg-surface-elevated text-text-muted hover:text-rose-400"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </li>
          ))}
        </ul>
      )}

      {sheetOpen && (
        <div
          className="fixed inset-0 z-40 flex items-end justify-center bg-black/60 p-0 sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="create-subject-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) closeSheet();
          }}
        >
          <div
            ref={subjectDialogRef}
            tabIndex={-1}
            className="w-full max-w-lg rounded-t-3xl border border-border bg-surface p-5 sm:rounded-3xl focus:outline-none"
          >
            <div className="mb-4 flex items-center justify-between">
              <h2 id="create-subject-title" className="text-lg font-bold">
                Add a Subject
              </h2>
              <button
                type="button"
                onClick={closeSheet}
                aria-label="Close"
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-text-muted hover:bg-surface-elevated focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleCreateSubject} className="space-y-4">
              <div>
                <label htmlFor="subject-name" className="mb-1.5 block text-sm font-medium">
                  Subject name
                </label>
                <input
                  id="subject-name"
                  type="text"
                  required
                  maxLength={80}
                  autoFocus
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g., DBMS, Computer Networks"
                  className="min-h-[48px] w-full rounded-xl border border-border bg-bg px-3.5 text-base text-text placeholder:text-text-muted focus:border-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                />
              </div>

              <div>
                <label htmlFor="exam-date" className="mb-1.5 block text-sm font-medium">
                  Exam date <span className="text-text-muted">(optional)</span>
                </label>
                <input
                  id="exam-date"
                  type="date"
                  min={`${MIN_EXAM_YEAR}-01-01`}
                  max={`${MAX_EXAM_YEAR}-12-31`}
                  value={examDate}
                  onChange={(e) => {
                    setExamDate(e.target.value);
                    if (formError) setFormError(null);
                  }}
                  aria-invalid={Boolean(formError)}
                  className="min-h-[48px] w-full rounded-xl border border-border bg-bg px-3.5 text-base text-text focus:border-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                />
              </div>

              {formError && (
                <p
                  role="alert"
                  className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-300"
                >
                  {formError}
                </p>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="flex min-h-[50px] w-full items-center justify-center rounded-2xl bg-accent px-5 text-base font-semibold text-accent-fg disabled:opacity-60"
              >
                {submitting ? "Creating..." : "Create subject"}
              </button>
            </form>
          </div>
        </div>
      )}
    </AppShell>
  );
}
