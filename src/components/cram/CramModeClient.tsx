"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Clock, MoonStar, Play } from "lucide-react";
import { useAuth } from "@/components/auth/AuthProvider";
import { PageSkeleton } from "@/components/ui/PageSkeleton";
import { AppShell } from "@/components/navigation/AppShell";
import { MasteryRing } from "@/components/ui/MasteryRing";
import { buildCramPlaylist } from "@/lib/analytics/cram-planner";
import type { TopicNode } from "@/lib/analytics/filters";

const QUICK_HOURS = [2, 4, 6, 8, 12];

export function CramModeClient({ subjectId }: { subjectId: string }) {
  const router = useRouter();
  const { user, loading: authLoading, configured, authedFetch } = useAuth();
  const [loading, setLoading] = useState(true);
  const [subjectName, setSubjectName] = useState("Subject");
  const [topics, setTopics] = useState<TopicNode[]>([]);
  const [hoursLeft, setHoursLeft] = useState(6);

  useEffect(() => {
    if (!configured) {
      router.replace("/login");
      return;
    }
    if (authLoading) return;
    if (!user) {
      router.replace(
        `/login?next=${encodeURIComponent(`/subjects/${subjectId}/cram`)}`
      );
      return;
    }

    let cancelled = false;
    async function load() {
      setLoading(true);
      try {
        const [subjRes, topicsRes] = await Promise.all([
          authedFetch(`/api/subjects/${subjectId}`),
          authedFetch(`/api/topics?subjectId=${encodeURIComponent(subjectId)}`),
        ]);
        if (cancelled) return;
        if (!subjRes.ok) {
          router.replace("/dashboard");
          return;
        }
        const sJson = await subjRes.json();
        setSubjectName(sJson.subject?.name || "Subject");
        if (topicsRes.ok) {
          const tJson = await topicsRes.json();
          setTopics(tJson.topics ?? []);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    load();
    return () => {
      cancelled = true;
    };
  }, [configured, authLoading, user, subjectId, authedFetch, router]);

  const plan = useMemo(() => buildCramPlaylist(topics, hoursLeft), [topics, hoursLeft]);

  if (authLoading || loading) return <PageSkeleton />;

  return (
    <AppShell
      title="Night-Before-Exam"
      subtitle={subjectName}
      backHref={`/subjects/${subjectId}`}
      backLabel={`Back to ${subjectName}`}
    >
      <div className="space-y-4">
        <section className="rounded-3xl border border-border bg-surface p-5 space-y-4">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent/15 text-accent">
              <MoonStar className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold">How many hours left?</h2>
              <p className="text-xs text-text-muted">
                We&apos;ll pack the highest-weightage topics into your remaining time and
                show what we left out.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {QUICK_HOURS.map((h) => (
              <button
                key={h}
                type="button"
                onClick={() => setHoursLeft(h)}
                className={`min-h-[44px] rounded-xl px-4 text-xs font-semibold border ${
                  hoursLeft === h
                    ? "border-accent bg-accent text-accent-fg"
                    : "border-border bg-bg text-text"
                }`}
              >
                {h} hours
              </button>
            ))}
          </div>

          <div className="space-y-1.5">
            <div className="flex justify-between text-xs text-text-muted">
              <span>Adjust hours</span>
              <span className="font-semibold text-text">{hoursLeft}h ({plan.totalMinutesBudget} min)</span>
            </div>
            <input
              type="range"
              aria-label="Hours left before exam"
              min={0.5}
              max={16}
              step={0.5}
              value={hoursLeft}
              onChange={(e) => setHoursLeft(Number(e.target.value))}
              className="w-full accent-indigo-500"
            />
          </div>
        </section>

        {plan.included.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border bg-surface p-6 text-center text-sm text-text-muted">
            Generate your Topic Map first to build a priority cram playlist.
          </div>
        ) : (
          <>
            <Link
              href={`/subjects/${subjectId}/learn?cram=1&hours=${hoursLeft}`}
              className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-2xl bg-accent px-5 text-base font-semibold text-accent-fg shadow-sm hover:opacity-95"
            >
              <Play className="h-5 w-5" />
              Start Cram Reels ({plan.included.length} topics • ~{plan.usedMinutes} min)
            </Link>

            <section className="space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <h3 className="font-semibold">Included in your playlist</h3>
                <span className="flex items-center gap-1 text-text-muted">
                  <Clock className="h-3.5 w-3.5" />
                  {plan.usedMinutes}/{plan.totalMinutesBudget} min
                </span>
              </div>
              <ul className="space-y-2">
                {plan.included.map((t, idx) => (
                  <li
                    key={t.id}
                    className="flex items-center justify-between gap-3 rounded-2xl border border-border bg-surface p-3"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold truncate">
                        {idx + 1}. {t.title}
                      </p>
                      <p className="text-xs text-text-muted">
                        ~{t.estimatedMinutes} min
                        {t.importanceScore > 0
                          ? ` • Score ${t.importanceScore.toFixed(1)}`
                          : ""}
                      </p>
                    </div>
                    <MasteryRing percent={t.masteryPct} size={34} />
                  </li>
                ))}
              </ul>
            </section>

            {plan.excluded.length > 0 && (
              <section className="space-y-2">
                <h3 className="text-xs font-semibold text-text-muted">
                  Left out to fit your time ({plan.excluded.length})
                </h3>
                <ul className="space-y-1.5">
                  {plan.excluded.map((t) => (
                    <li
                      key={t.id}
                      className="flex items-center justify-between rounded-xl border border-border/60 bg-surface/50 px-3 py-2 text-xs text-text-muted"
                    >
                      <span className="truncate">{t.title}</span>
                      <span className="shrink-0">~{t.estimatedMinutes} min</span>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </>
        )}
      </div>
    </AppShell>
  );
}
