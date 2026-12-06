"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, BarChart3, Bookmark, Flame, RotateCcw } from "lucide-react";
import { useAuth } from "@/components/auth/AuthProvider";
import { PageSkeleton } from "@/components/ui/PageSkeleton";
import { AppShell } from "@/components/navigation/AppShell";
import {
  listSavedLessonsOffline,
  type SavedLessonOffline,
} from "@/lib/offline/saved-lessons";

interface ProgressSummary {
  streakCount: number;
  topicsMastered: number;
  totalTopics: number;
  weakTopics: Array<{
    subjectId: string;
    subjectName: string;
    topicId: string;
    title: string;
    masteryPct: number;
    importanceScore: number;
  }>;
}

export default function ProgressPage() {
  const router = useRouter();
  const { user, loading, configured, authedFetch } = useAuth();
  const [dataLoading, setDataLoading] = useState(true);
  const [summary, setSummary] = useState<ProgressSummary>({
    streakCount: 0,
    topicsMastered: 0,
    totalTopics: 0,
    weakTopics: [],
  });
  const [savedOffline, setSavedOffline] = useState<SavedLessonOffline[]>([]);

  useEffect(() => {
    if (!configured) {
      router.replace("/login");
      return;
    }
    if (loading) return;
    if (!user) {
      router.replace("/login?next=/progress");
      return;
    }

    let cancelled = false;
    async function load() {
      setDataLoading(true);
      try {
        const [res, offline] = await Promise.all([
          authedFetch("/api/progress").catch(() => null),
          listSavedLessonsOffline(),
        ]);
        if (cancelled) return;
        setSavedOffline(offline);
        if (res && res.ok) {
          setSummary(await res.json());
        }
      } finally {
        if (!cancelled) setDataLoading(false);
      }
    }
    load();
    return () => {
      cancelled = true;
    };
  }, [configured, loading, user, authedFetch, router]);

  if (loading || dataLoading || !user) return <PageSkeleton />;

  return (
    <AppShell
      title="Progress"
      subtitle="Daily streak & weak topics"
      backHref="/dashboard"
      backLabel="Back to subjects"
    >
      <div className="space-y-5">
        <div className="grid grid-cols-2 gap-3">
          <div className="rounded-2xl border border-border bg-surface p-4">
            <p className="text-xs text-text-muted">Daily streak</p>
            <p className="mt-1 flex items-center gap-1.5 text-2xl font-bold">
              <Flame className="h-5 w-5 text-accent" />
              {summary.streakCount} {summary.streakCount === 1 ? "day" : "days"}
            </p>
          </div>
          <div className="rounded-2xl border border-border bg-surface p-4">
            <p className="text-xs text-text-muted">Topics mastered</p>
            <p className="mt-1 text-2xl font-bold">
              {summary.topicsMastered}
              <span className="text-sm font-normal text-text-muted">
                /{summary.totalTopics}
              </span>
            </p>
          </div>
        </div>

        {/* Weak Topics */}
        <section className="space-y-2.5">
          <h2 className="flex items-center gap-1.5 text-sm font-semibold">
            <RotateCcw className="h-4 w-4 text-accent" />
            Topics needing revision
          </h2>

          {summary.weakTopics.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-border bg-surface p-5 text-center">
              <div className="mx-auto mb-2 flex h-10 w-10 items-center justify-center rounded-xl bg-accent/15 text-accent">
                <BarChart3 className="h-5 w-5" />
              </div>
              <p className="text-sm font-medium">No weak topics queued</p>
              <p className="mt-1 text-xs text-text-muted">
                Topics you mark as &quot;Need revision&quot; or miss in quizzes appear
                here.
              </p>
            </div>
          ) : (
            <ul className="space-y-2">
              {summary.weakTopics.map((wt) => (
                <li key={`${wt.subjectId}_${wt.topicId}`}>
                  <Link
                    href={`/subjects/${wt.subjectId}/learn?topic=${wt.topicId}`}
                    className="flex min-h-[52px] items-center justify-between gap-3 rounded-2xl border border-border bg-surface p-3.5 hover:border-accent/60"
                  >
                    <div className="min-w-0">
                      <p className="text-[11px] font-medium text-accent">
                        {wt.subjectName}
                      </p>
                      <p className="truncate text-sm font-semibold">{wt.title}</p>
                      <p className="text-xs text-text-muted">
                        Mastery {wt.masteryPct}%
                      </p>
                    </div>
                    <ArrowRight className="h-4 w-4 shrink-0 text-text-muted" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Saved Offline Reels */}
        {savedOffline.length > 0 && (
          <section className="space-y-2.5">
            <h2 className="flex items-center gap-1.5 text-sm font-semibold">
              <Bookmark className="h-4 w-4 text-accent" />
              Saved for offline revision ({savedOffline.length})
            </h2>
            <ul className="space-y-2">
              {savedOffline.map((item) => (
                <li key={item.topicId}>
                  <Link
                    href={`/subjects/${item.subjectId}/learn?topic=${item.topicId}`}
                    className="flex min-h-[48px] items-center justify-between rounded-2xl border border-border bg-surface px-4 py-3 text-sm font-medium hover:border-accent/60"
                  >
                    <span className="truncate">
                      {item.subjectName}: {item.title}
                    </span>
                    <ArrowRight className="h-4 w-4 shrink-0 text-text-muted" />
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </AppShell>
  );
}
