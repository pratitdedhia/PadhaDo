"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  BarChart3,
  FileText,
  Filter,
  Flame,
  Globe,
  Info,
  Layers,
  Loader2,
  MoonStar,
  Play,
  RotateCcw,
  Sparkles,
  Upload,
} from "lucide-react";
import { useAuth } from "@/components/auth/AuthProvider";
import { PageSkeleton } from "@/components/ui/PageSkeleton";
import { AppShell } from "@/components/navigation/AppShell";
import { MasteryRing } from "@/components/ui/MasteryRing";
import { UsageMeter } from "@/components/ui/UsageMeter";
import { ActionErrorBanner } from "@/components/ui/ActionErrorBanner";
import {
  getCatchErrorMessage,
  getResponseErrorMessage,
} from "@/lib/client/api-error";
import { TopicTreeEditor } from "@/components/topics/TopicTreeEditor";
import { handleTabListKeyDown } from "@/lib/client/tab-a11y";
import { AnalysisExplainerCard } from "@/components/subjects/AnalysisExplainerCard";
import { PublishPackModal } from "@/components/library/PublishPackModal";
import {
  classifyImportance,
  DEFAULT_TOPIC_FILTERS,
  filterAndSortLeafTopics,
  parseTopicFilters,
  serializeTopicFilters,
  type ImportanceBand,
  type MarksBand,
  type QuestionItem,
  type SortMode,
  type TopicFilterState,
  type TopicNode,
} from "@/lib/analytics/filters";

interface SubjectSummary {
  id: string;
  name: string;
  examDate: string | null;
  sourceType?: "owned" | "linked";
  packId?: string | null;
  packLicense?: string | null;
  packStatus?: "active" | "removed" | null;
  isDemo?: boolean;
}

interface DocSummary {
  id: string;
  kind: "notes" | "pyq";
  status: "uploaded" | "processing" | "ready" | "failed";
  paperYear: number | null;
}

type WorkspaceTab = "ranking" | "topics" | "pyqs" | "learn";

export function SubjectOverviewClient({ subjectId }: { subjectId: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { user, loading: authLoading, configured, authedFetch } = useAuth();

  const [loading, setLoading] = useState(true);
  const [subject, setSubject] = useState<SubjectSummary | null>(null);
  const [docs, setDocs] = useState<DocSummary[]>([]);
  const [topics, setTopics] = useState<TopicNode[]>([]);
  const [questions, setQuestions] = useState<QuestionItem[]>([]);
  const [tab, setTab] = useState<WorkspaceTab>("ranking");
  const [showFormulaTip, setShowFormulaTip] = useState(false);
  const [showFilters, setShowFilters] = useState(false);
  const [analyzingPyq, setAnalyzingPyq] = useState(false);
  const [pyqProgressLabel, setPyqProgressLabel] = useState<string | null>(null);
  const [pyqSummary, setPyqSummary] = useState<string | null>(null);
  const [pyqWarning, setPyqWarning] = useState<string | null>(null);
  const [publishOpen, setPublishOpen] = useState(false);
  const [publishSuccess, setPublishSuccess] = useState<string | null>(null);
  const [remappingId, setRemappingId] = useState<string | null>(null);
  const [deletingDemo, setDeletingDemo] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const filters: TopicFilterState = useMemo(
    () => parseTopicFilters(searchParams),
    [searchParams]
  );

  const updateFilters = useCallback(
    (patch: Partial<TopicFilterState>) => {
      const next: TopicFilterState = { ...filters, ...patch };
      if (patch.unit !== undefined && patch.unit !== filters.unit) {
        next.chapter = "";
        next.topic = "";
      }
      if (patch.chapter !== undefined && patch.chapter !== filters.chapter) {
        next.topic = "";
      }
      const qs = serializeTopicFilters(next);
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    },
    [filters, pathname, router]
  );

  const loadWorkspace = useCallback(async () => {
    const [subjRes, docsRes, topicsRes, pyqsRes] = await Promise.all([
      authedFetch(`/api/subjects/${subjectId}`),
      authedFetch(`/api/documents?subjectId=${encodeURIComponent(subjectId)}`),
      authedFetch(`/api/topics?subjectId=${encodeURIComponent(subjectId)}`),
      authedFetch(`/api/pyqs?subjectId=${encodeURIComponent(subjectId)}`),
    ]);

    if (!subjRes.ok) {
      router.replace("/dashboard");
      return;
    }
    const sJson = await subjRes.json();
    setSubject(sJson.subject);

    if (docsRes.ok) {
      const dJson = await docsRes.json();
      setDocs(dJson.documents ?? []);
    }
    if (topicsRes.ok) {
      const tJson = await topicsRes.json();
      setTopics(tJson.topics ?? []);
    }
    if (pyqsRes.ok) {
      const pJson = await pyqsRes.json();
      setQuestions(pJson.questions ?? []);
    }
  }, [authedFetch, router, subjectId]);

  useEffect(() => {
    if (!configured) {
      router.replace("/login");
      return;
    }
    if (authLoading) return;
    if (!user) {
      router.replace(`/login?next=${encodeURIComponent(`/subjects/${subjectId}`)}`);
      return;
    }

    let cancelled = false;
    async function init() {
      setLoading(true);
      try {
        await loadWorkspace();
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    init();
    return () => {
      cancelled = true;
    };
  }, [configured, authLoading, user, subjectId, loadWorkspace, router]);

  async function handleAnalyzePyqs() {
    setAnalyzingPyq(true);
    setError(null);
    setPyqSummary(null);
    setPyqWarning(null);
    const readyPyqs = docs.filter((d) => d.kind === "pyq" && d.status === "ready");
    let totalAnalyzed = 0;
    let totalMapped = 0;
    const collectedWarnings: string[] = [];

    try {
      for (let i = 0; i < readyPyqs.length; i++) {
        setPyqProgressLabel(`Analysing ${i + 1}/${readyPyqs.length}...`);
        const res = await authedFetch("/api/pyqs/analyze", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            subjectId,
            documentId: readyPyqs[i].id,
          }),
        });
        if (!res.ok) {
          setError(
            await getResponseErrorMessage(res, "Could not analyse past-year papers.")
          );
          return;
        }
        const json = await res.json();
        totalAnalyzed += Number(json.questionsAnalyzed ?? 0);
        totalMapped += Number(json.questionsMapped ?? 0);
        if (typeof json.warning === "string" && json.warning.trim()) {
          collectedWarnings.push(json.warning.trim());
        } else if (json.mappingFailed || json.mappingSkipped) {
          collectedWarnings.push(
            "Some questions could not be auto-mapped to topics. Assign them manually below."
          );
        }
      }
      setPyqSummary(`${totalMapped} of ${totalAnalyzed} questions mapped`);
      if (collectedWarnings.length > 0) {
        setPyqWarning(collectedWarnings.join(" "));
      }
      window.dispatchEvent(new Event("padhado-usage-updated"));
      await loadWorkspace();
    } catch (err) {
      setError(getCatchErrorMessage(err, "analysing past-year papers"));
    } finally {
      setAnalyzingPyq(false);
      setPyqProgressLabel(null);
    }
  }

  async function handleRemapQuestion(questionId: string, newTopicId: string) {
    setRemappingId(questionId);
    setError(null);
    try {
      const res = await authedFetch(`/api/questions/${questionId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          subjectId,
          topicId: newTopicId || null,
        }),
      });
      if (!res.ok) {
        setError(
          await getResponseErrorMessage(res, "Could not update question mapping.")
        );
        return;
      }
      await loadWorkspace();
    } catch (err) {
      setError(getCatchErrorMessage(err, "updating question mapping"));
    } finally {
      setRemappingId(null);
    }
  }

  async function handleDeleteDemo() {
    if (!subject) return;
    if (!window.confirm("Remove this sample demo subject from your dashboard?")) {
      return;
    }
    setDeletingDemo(true);
    setError(null);
    try {
      const res = await authedFetch(`/api/subjects/${subject.id}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        setError(
          await getResponseErrorMessage(res, "Could not delete sample demo subject.")
        );
        return;
      }
      router.replace("/dashboard");
    } catch (err) {
      setError(getCatchErrorMessage(err, "deleting sample demo subject"));
    } finally {
      setDeletingDemo(false);
    }
  }

  const units = useMemo(() => topics.filter((t) => t.level === "unit"), [topics]);
  const chapters = useMemo(
    () =>
      topics.filter(
        (t) => t.level === "chapter" && (!filters.unit || t.parentId === filters.unit)
      ),
    [topics, filters.unit]
  );
  const leafTopics = useMemo(
    () =>
      topics.filter(
        (t) =>
          t.level === "topic" && (!filters.chapter || t.parentId === filters.chapter)
      ),
    [topics, filters.chapter]
  );
  const allLeafTopics = useMemo(
    () => topics.filter((t) => t.level === "topic"),
    [topics]
  );

  const availableYears = useMemo(() => {
    const s = new Set<number>();
    for (const q of questions) {
      if (q.year) s.add(q.year);
    }
    for (const d of docs) {
      if (d.paperYear) s.add(d.paperYear);
    }
    return Array.from(s).sort((a, b) => b - a);
  }, [questions, docs]);

  const rankedTopics = useMemo(
    () => filterAndSortLeafTopics({ allTopics: topics, questions, filters }),
    [topics, questions, filters]
  );

  const maxScore = useMemo(
    () => Math.max(0, ...allLeafTopics.map((t) => t.importanceScore)),
    [allLeafTopics]
  );

  if (authLoading || loading || !subject) {
    return <PageSkeleton />;
  }

  const isLinked = subject.sourceType === "linked";
  const isPackRemoved = isLinked && subject.packStatus === "removed";
  const pyqReady = docs.some((d) => d.kind === "pyq" && d.status === "ready");
  const readyCount = docs.filter((d) => d.status === "ready").length;
  const topicById = new Map(topics.map((t) => [t.id, t]));
  const topChartTopics = rankedTopics.slice(0, 6);

  return (
    <AppShell
      title={subject.name}
      subtitle={
        isLinked
          ? `Shared Library Pack${subject.packLicense ? ` • ${subject.packLicense}` : ""}`
          : subject.examDate
            ? `Exam on ${subject.examDate}`
            : "Subject workspace"
      }
      backHref="/dashboard"
      backLabel="Back to subjects"
    >
      <div className="space-y-4">
        {subject.isDemo && (
          <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-500/40 bg-amber-500/15 p-3.5 text-xs text-amber-900 dark:bg-amber-500/10 dark:text-amber-200"
          >
            <div>
              <p className="font-semibold">Sample demo data</p>
              <p className="mt-0.5 leading-relaxed">
                Explore the topic ranking and swipeable reel feed right away without uploading
                files.
              </p>
            </div>
            <button
              type="button"
              disabled={deletingDemo}
              onClick={handleDeleteDemo}
              className="min-h-[38px] shrink-0 rounded-xl border border-amber-600/40 bg-surface px-3 font-semibold text-text hover:border-rose-500/60 hover:text-rose-500 disabled:opacity-50"
            >
              {deletingDemo ? "Deleting..." : "Delete demo subject"}
            </button>
          </div>
        )}

        {isPackRemoved && (
          <div
            role="alert"
            className="rounded-2xl border border-rose-500/40 bg-rose-500/10 p-4 space-y-2 text-xs text-rose-800 dark:text-rose-200"
          >
            <p className="font-semibold text-sm">This pack was removed</p>
            <p>
              This shared study pack is no longer available in the Public Library. Your own
              study progress and quiz history remain in your account.
            </p>
          </div>
        )}

        {/* Quick Upload / Publish + Status Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-surface p-3.5">
          <div className="text-xs text-text-muted">
            {isLinked ? (
              <>
                <span className="font-semibold text-text">{allLeafTopics.length}</span> topics •{" "}
                <span className="font-semibold text-text">{questions.length}</span> PYQs •{" "}
                <span>Linked read-only copy</span>
              </>
            ) : (
              <>
                <span className="font-semibold text-text">
                  {docs.filter((d) => d.kind === "notes").length}
                </span>{" "}
                notes •{" "}
                <span className="font-semibold text-text">
                  {docs.filter((d) => d.kind === "pyq").length}
                </span>{" "}
                PYQs •{" "}
                <span className="font-semibold text-text">
                  {readyCount}/{docs.length}
                </span>{" "}
                processed •{" "}
                <span className="font-semibold text-text">{allLeafTopics.length}</span> topics
              </>
            )}
          </div>
          <div className="flex items-center gap-2">
            {isLinked ? (
              <button
                type="button"
                disabled
                title="Editable personal forks are coming in a future update"
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-border bg-surface-elevated px-3 text-xs font-medium text-text-muted opacity-70"
              >
                Make my own editable copy (Coming soon)
              </button>
            ) : subject.isDemo ? (
              <Link
                href={`/subjects/${subject.id}/learn`}
                className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl bg-accent px-3.5 text-xs font-semibold text-accent-fg"
              >
                <Play className="h-4 w-4" />
                Try Reel Feed
              </Link>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => setPublishOpen(true)}
                  className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl border border-border bg-surface-elevated px-3 text-xs font-semibold text-text hover:border-accent/60"
                >
                  <Globe className="h-4 w-4 text-accent" />
                  Publish to Library
                </button>
                <Link
                  href={`/subjects/${subject.id}/upload`}
                  className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl bg-accent px-3.5 text-xs font-semibold text-accent-fg"
                >
                  <Upload className="h-4 w-4" />
                  Upload Files
                </Link>
              </>
            )}
          </div>
        </div>

        {publishSuccess && (
          <div
            role="status"
            className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-800 dark:text-emerald-300"
          >
            {publishSuccess}
          </div>
        )}

        <PublishPackModal
          subjectId={subject.id}
          subjectName={subject.name}
          open={publishOpen}
          onClose={() => setPublishOpen(false)}
          onPublished={(packId) => {
            setPublishSuccess(
              packId
                ? `Published! Others can now find this pack in the Public Library.`
                : "Pack unpublished from the Public Library."
            );
            void loadWorkspace();
          }}
        />

        <UsageMeter compact showRulesSummary />

        <AnalysisExplainerCard />

        <ActionErrorBanner
          error={error}
          onRetry={() => {
            setError(null);
            void loadWorkspace();
          }}
        />

        {/* Workspace Sub-tabs */}
        <div
          role="tablist"
          aria-label="Subject sections"
          className="grid grid-cols-4 gap-1 rounded-2xl border border-border bg-surface p-1.5"
        >
          <button
            type="button"
            role="tab"
            id="subject-tab-ranking"
            tabIndex={tab === "ranking" ? 0 : -1}
            aria-selected={tab === "ranking"}
            aria-controls="subject-panel-ranking"
            onClick={() => setTab("ranking")}
            onKeyDown={(e) =>
              handleTabListKeyDown(
                e,
                ["ranking", "topics", "pyqs", "learn"] as const,
                tab,
                setTab
              )
            }
            className={`flex min-h-[44px] items-center justify-center gap-1 rounded-xl px-1 text-xs font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
              tab === "ranking"
                ? "bg-accent text-accent-fg"
                : "text-text-muted hover:text-text"
            }`}
          >
            <BarChart3 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Ranking</span>
          </button>
          <button
            type="button"
            role="tab"
            id="subject-tab-topics"
            tabIndex={tab === "topics" ? 0 : -1}
            aria-selected={tab === "topics"}
            aria-controls="subject-panel-topics"
            onClick={() => setTab("topics")}
            onKeyDown={(e) =>
              handleTabListKeyDown(
                e,
                ["ranking", "topics", "pyqs", "learn"] as const,
                tab,
                setTab
              )
            }
            className={`flex min-h-[44px] items-center justify-center gap-1 rounded-xl px-1 text-xs font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
              tab === "topics"
                ? "bg-accent text-accent-fg"
                : "text-text-muted hover:text-text"
            }`}
          >
            <Layers className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Topics</span>
          </button>
          <button
            type="button"
            role="tab"
            id="subject-tab-pyqs"
            tabIndex={tab === "pyqs" ? 0 : -1}
            aria-selected={tab === "pyqs"}
            aria-controls="subject-panel-pyqs"
            onClick={() => setTab("pyqs")}
            onKeyDown={(e) =>
              handleTabListKeyDown(
                e,
                ["ranking", "topics", "pyqs", "learn"] as const,
                tab,
                setTab
              )
            }
            className={`flex min-h-[44px] items-center justify-center gap-1 rounded-xl px-1 text-xs font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
              tab === "pyqs"
                ? "bg-accent text-accent-fg"
                : "text-text-muted hover:text-text"
            }`}
          >
            <FileText className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>PYQs ({questions.length})</span>
          </button>
          <button
            type="button"
            role="tab"
            id="subject-tab-learn"
            tabIndex={tab === "learn" ? 0 : -1}
            aria-selected={tab === "learn"}
            aria-controls="subject-panel-learn"
            onClick={() => setTab("learn")}
            onKeyDown={(e) =>
              handleTabListKeyDown(
                e,
                ["ranking", "topics", "pyqs", "learn"] as const,
                tab,
                setTab
              )
            }
            className={`flex min-h-[44px] items-center justify-center gap-1 rounded-xl px-1 text-xs font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
              tab === "learn"
                ? "bg-accent text-accent-fg"
                : "text-text-muted hover:text-text"
            }`}
          >
            <Play className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Learn</span>
          </button>
        </div>

        {/* TAB 1: RANKING, CHART & URL FILTERS */}
        {tab === "ranking" && (
          <div
            id="subject-panel-ranking"
            role="tabpanel"
            aria-labelledby="subject-tab-ranking"
            className="space-y-4"
          >
            {/* Formula Tooltip + Filter Toggle */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="relative flex items-center gap-1.5">
                <h2 className="text-sm font-semibold">Topic Importance</h2>
                <button
                  type="button"
                  onClick={() => setShowFormulaTip((v) => !v)}
                  aria-label="How importance score is calculated"
                  aria-expanded={showFormulaTip}
                  className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-text-muted hover:text-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                >
                  <Info className="h-4 w-4" aria-hidden="true" />
                </button>
                {showFormulaTip && (
                  <div
                    role="tooltip"
                    className="absolute left-0 top-11 z-20 w-72 rounded-2xl border border-border bg-surface-elevated p-3 text-xs leading-relaxed text-text shadow-lg"
                  >
                    <p className="font-semibold">
                      Importance = how often it appears × marks × how recent
                    </p>
                    <p className="mt-1 text-text-muted">
                      Example: BCNF asked 2× (9 marks avg, 2025) scores ~16.6 vs a topic asked
                      1× (4 marks, 2021) at 2.4.
                    </p>
                  </div>
                )}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    updateFilters({
                      sort:
                        filters.sort === "most_repeated" ? "importance" : "most_repeated",
                    })
                  }
                  className={`inline-flex min-h-[44px] items-center gap-1 rounded-xl border px-3 text-xs font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
                    filters.sort === "most_repeated"
                      ? "border-accent bg-accent/15 text-accent"
                      : "border-border bg-surface text-text-muted"
                  }`}
                >
                  <Flame className="h-3.5 w-3.5" aria-hidden="true" />
                  Most repeated
                </button>
                <button
                  type="button"
                  onClick={() => setShowFilters((s) => !s)}
                  aria-expanded={showFilters}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-border bg-surface px-3 text-xs font-semibold text-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                >
                  <Filter className="h-3.5 w-3.5" aria-hidden="true" />
                  Filters
                </button>
              </div>
            </div>

            {/* Combinable URL-Synced Filters */}
            {showFilters && (
              <div className="space-y-3 rounded-2xl border border-border bg-surface p-4">
                <div className="grid grid-cols-2 gap-2.5">
                  <select
                    aria-label="Filter by unit"
                    value={filters.unit}
                    onChange={(e) => updateFilters({ unit: e.target.value })}
                    className="min-h-[44px] rounded-xl border border-border bg-bg px-2.5 text-xs"
                  >
                    <option value="">All units</option>
                    {units.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.title}
                      </option>
                    ))}
                  </select>

                  <select
                    aria-label="Filter by chapter"
                    value={filters.chapter}
                    onChange={(e) => updateFilters({ chapter: e.target.value })}
                    className="min-h-[44px] rounded-xl border border-border bg-bg px-2.5 text-xs"
                  >
                    <option value="">All chapters</option>
                    {chapters.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.title}
                      </option>
                    ))}
                  </select>

                  <select
                    aria-label="Filter by topic"
                    value={filters.topic}
                    onChange={(e) => updateFilters({ topic: e.target.value })}
                    className="min-h-[44px] rounded-xl border border-border bg-bg px-2.5 text-xs"
                  >
                    <option value="">All topics</option>
                    {leafTopics.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.title}
                      </option>
                    ))}
                  </select>

                  <select
                    aria-label="Filter by year"
                    value={filters.year}
                    onChange={(e) => updateFilters({ year: e.target.value })}
                    className="min-h-[44px] rounded-xl border border-border bg-bg px-2.5 text-xs"
                  >
                    <option value="">All years</option>
                    {availableYears.map((yr) => (
                      <option key={yr} value={String(yr)}>
                        {yr}
                      </option>
                    ))}
                  </select>

                  <select
                    aria-label="Filter by marks"
                    value={filters.marks}
                    onChange={(e) =>
                      updateFilters({ marks: e.target.value as MarksBand })
                    }
                    className="min-h-[44px] rounded-xl border border-border bg-bg px-2.5 text-xs"
                  >
                    <option value="all">All marks</option>
                    <option value="1-4">1–4 marks</option>
                    <option value="5-8">5–8 marks</option>
                    <option value="9+">9+ marks</option>
                  </select>

                  <select
                    aria-label="Filter by importance"
                    value={filters.importance}
                    onChange={(e) =>
                      updateFilters({ importance: e.target.value as ImportanceBand })
                    }
                    className="min-h-[44px] rounded-xl border border-border bg-bg px-2.5 text-xs"
                  >
                    <option value="all">All importance</option>
                    <option value="high">High importance</option>
                    <option value="medium">Medium importance</option>
                    <option value="low">Low importance</option>
                  </select>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="inline-flex min-h-[40px] cursor-pointer items-center gap-2 text-xs font-medium">
                    <input
                      type="checkbox"
                      checked={filters.notStudied}
                      onChange={(e) => updateFilters({ notStudied: e.target.checked })}
                      className="h-4 w-4 accent-indigo-500"
                    />
                    Not yet studied
                  </label>

                  <div className="flex items-center gap-2">
                    <select
                      aria-label="Sort topics"
                      value={filters.sort}
                      onChange={(e) =>
                        updateFilters({ sort: e.target.value as SortMode })
                      }
                      className="min-h-[40px] rounded-xl border border-border bg-bg px-2.5 text-xs"
                    >
                      <option value="importance">Sort: Importance</option>
                      <option value="most_repeated">Sort: Most repeated</option>
                      <option value="marks">Sort: Total marks</option>
                    </select>
                    <button
                      type="button"
                      onClick={() => updateFilters(DEFAULT_TOPIC_FILTERS)}
                      className="inline-flex min-h-[40px] items-center gap-1 rounded-xl border border-border px-2.5 text-xs text-text-muted hover:text-text"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Reset
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Empty State or Chart + Ranked Topics */}
            {allLeafTopics.length === 0 ? (
              <div className="rounded-3xl border border-dashed border-border bg-surface p-6 text-center space-y-3">
                <p className="text-sm font-semibold">
                  {docs.length === 0
                    ? "Upload your first notes & PYQ paper"
                    : "Ready to build your topic map"}
                </p>
                <p className="text-xs text-text-muted">
                  {docs.length === 0
                    ? "Add study notes and past-year papers to see which topics matter most."
                    : "Switch to the Topic Map tab to generate your syllabus outline, then analyse your PYQs."}
                </p>
                <div className="flex justify-center gap-2">
                  {docs.length === 0 ? (
                    <Link
                      href={`/subjects/${subject.id}/upload`}
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-accent px-4 text-xs font-semibold text-accent-fg"
                    >
                      <Upload className="h-4 w-4" />
                      Upload files
                    </Link>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setTab("topics")}
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-accent px-4 text-xs font-semibold text-accent-fg"
                    >
                      <Sparkles className="h-4 w-4" />
                      Open Topic Map
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <>
                {/* Simple Importance Bar Chart */}
                {topChartTopics.some((t) => t.importanceScore > 0) && (
                  <div
                    aria-label="Top topics importance chart"
                    className="rounded-2xl border border-border bg-surface p-4 space-y-2.5"
                  >
                    <p className="text-xs font-semibold text-text-muted">
                      Top scoring topics
                    </p>
                    {topChartTopics.map((t) => {
                      const pct =
                        maxScore > 0
                          ? Math.max(6, Math.round((t.importanceScore / maxScore) * 100))
                          : 0;
                      return (
                        <div key={t.id} className="space-y-1">
                          <div className="flex justify-between gap-2 text-xs">
                            <span className="truncate font-medium">{t.title}</span>
                            <span className="shrink-0 font-semibold text-accent">
                              {t.importanceScore.toFixed(1)}
                            </span>
                          </div>
                          <div className="h-2 w-full overflow-hidden rounded-full bg-surface-elevated">
                            <div
                              className="h-full rounded-full bg-accent"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {rankedTopics.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-border bg-surface p-5 text-center text-xs text-text-muted">
                    No topics match these filters. Try clearing one or more filters.
                  </div>
                ) : (
                  <ul className="space-y-2.5" aria-label="Ranked topics">
                    {rankedTopics.map((topic, idx) => {
                      const chapter = topic.parentId
                        ? topicById.get(topic.parentId)
                        : undefined;
                      const unit = chapter?.parentId
                        ? topicById.get(chapter.parentId)
                        : undefined;
                      const band = classifyImportance(topic.importanceScore, maxScore);

                      return (
                        <li key={topic.id}>
                          <Link
                            href={`/subjects/${subject.id}/learn?topic=${topic.id}`}
                            className="block rounded-2xl border border-border bg-surface p-3.5 hover:border-accent/60"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0 flex-1">
                                <p className="text-[11px] text-text-muted">
                                  #{idx + 1}
                                  {unit ? ` • ${unit.title}` : ""}
                                  {chapter ? ` › ${chapter.title}` : ""}
                                </p>
                                <p className="mt-0.5 text-sm font-semibold">
                                  {topic.title}
                                </p>
                              </div>
                              <div className="flex items-center gap-2">
                                <span
                                  className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold capitalize ${
                                    band === "high"
                                      ? "bg-accent/15 text-accent"
                                      : band === "medium"
                                        ? "bg-amber-500/15 text-amber-800 dark:text-amber-300"
                                        : "bg-surface-elevated text-text-muted"
                                  }`}
                                >
                                  {topic.importanceScore > 0
                                    ? `${band} (${topic.importanceScore.toFixed(1)})`
                                    : "No PYQs yet"}
                                </span>
                                <MasteryRing percent={topic.masteryPct} size={32} />
                              </div>
                            </div>

                            <div className="mt-2 flex flex-wrap gap-2 text-xs text-text-muted">
                              <span>Asked {topic.frequency}×</span>
                              <span>• {topic.totalMarks} marks</span>
                              {topic.yearsAppeared.length > 0 && (
                                <span>• Years: {topic.yearsAppeared.join(", ")}</span>
                              )}
                            </div>
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </>
            )}
          </div>
        )}

        {/* TAB 2: EDITABLE TOPIC MAP */}
        {tab === "topics" && (
          <div
            id="subject-panel-topics"
            role="tabpanel"
            aria-labelledby="subject-tab-topics"
          >
            <TopicTreeEditor
              subjectId={subject.id}
              topics={topics}
              totalFileCount={docs.length}
              processedFileCount={readyCount}
              authedFetch={authedFetch}
              onRefresh={loadWorkspace}
            />
          </div>
        )}

        {/* TAB 3: PYQ QUESTIONS & ONE-TAP REMAP */}
        {tab === "pyqs" && (
          <div
            id="subject-panel-pyqs"
            role="tabpanel"
            aria-labelledby="subject-tab-pyqs"
            className="space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border bg-surface p-4">
              <div>
                <h2 className="text-sm font-semibold">Past-Year Questions</h2>
                <p className="text-xs text-text-muted">
                  Extract questions from PYQ papers and fix any topic mapping in one tap.
                </p>
              </div>
              <button
                type="button"
                disabled={analyzingPyq || !pyqReady || allLeafTopics.length === 0}
                onClick={handleAnalyzePyqs}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-accent px-4 text-xs font-semibold text-accent-fg disabled:opacity-50"
              >
                {analyzingPyq ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    {pyqProgressLabel || "Analysing PYQs..."}
                  </>
                ) : (
                  <>
                    <Sparkles className="h-4 w-4" />
                    {questions.length > 0 ? "Re-analyse PYQs" : "Analyse PYQ Papers"}
                  </>
                )}
              </button>
            </div>

            {(!pyqReady || allLeafTopics.length === 0) && (
              <div className="rounded-2xl border border-amber-500/40 bg-amber-500/15 p-3.5 text-xs text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
                {!pyqReady
                  ? docs.some((d) => d.kind === "pyq")
                    ? "Your uploaded PYQ paper still needs processing. Open Upload Files and tap Retry (or re-upload) first."
                    : "Upload and finish processing at least one PYQ paper first."
                  : "Build your Topic Map first so PYQ questions can be mapped to topics."}
              </div>
            )}

            {pyqWarning && (
              <div
                role="alert"
                className="rounded-2xl border border-amber-500/40 bg-amber-500/15 p-3.5 text-xs text-amber-900 dark:bg-amber-500/10 dark:text-amber-200"
              >
                {pyqWarning}
              </div>
            )}

            {(pyqSummary || questions.length > 0) && (
              <div
                role="status"
                className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border bg-surface-elevated px-4 py-2.5 text-xs"
              >
                <span className="font-semibold text-text">
                  {pyqSummary ||
                    `${questions.filter((q) => Boolean(q.topicId)).length} of ${questions.length} questions mapped`}
                </span>
                {questions.some((q) => !q.topicId) && (
                  <span className="text-amber-800 dark:text-amber-300">
                    {questions.filter((q) => !q.topicId).length} unmapped — tap dropdown below to assign
                  </span>
                )}
              </div>
            )}

            {questions.length === 0 ? (
              <div className="rounded-3xl border border-dashed border-border bg-surface p-6 text-center">
                <p className="text-sm font-semibold">No questions extracted yet</p>
                <p className="mt-1 text-xs text-text-muted">
                  Tap &quot;Analyse PYQ Papers&quot; above once your PYQ file and topic map
                  are ready.
                </p>
              </div>
            ) : (
              <ul className="space-y-3" aria-label="Extracted PYQ questions">
                {questions.map((q) => (
                  <li
                    key={q.id}
                    className="rounded-2xl border border-border bg-surface p-4 space-y-2.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-accent">
                        {q.questionNumber}
                        {q.year ? ` • ${q.year}` : ""}
                        {q.marks > 0 ? ` • ${q.marks} Marks` : ""}
                      </span>
                      <span className="text-text-muted">
                        {q.isUserVerified
                          ? "Verified by you"
                          : q.topicId
                            ? `Match ${Math.round(q.confidence * 100)}%`
                            : "Unmapped"}
                      </span>
                    </div>

                    <p className="text-sm leading-relaxed">{q.questionText}</p>

                    <div className="flex items-center gap-2 pt-1">
                      <label
                        htmlFor={`remap-${q.id}`}
                        className="shrink-0 text-xs font-medium text-text-muted"
                      >
                        Topic:
                      </label>
                      <select
                        id={`remap-${q.id}`}
                        disabled={remappingId === q.id}
                        value={q.topicId || ""}
                        onChange={(e) => handleRemapQuestion(q.id, e.target.value)}
                        className="min-h-[44px] flex-1 rounded-xl border border-border bg-bg px-3 text-xs text-text"
                      >
                        <option value="">Unmapped</option>
                        {allLeafTopics.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.title}
                          </option>
                        ))}
                      </select>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {/* TAB 4: LEARN REELS & NIGHT-BEFORE-EXAM (inside each subject) */}
        {tab === "learn" && (
          <div
            id="subject-panel-learn"
            role="tabpanel"
            aria-labelledby="subject-tab-learn"
            className="space-y-3"
          >
            <div className="rounded-3xl border border-border bg-surface p-6 text-center space-y-3">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-accent/15 text-accent">
                <Play className="h-6 w-6" />
              </div>
              <h2 className="text-base font-semibold">
                {allLeafTopics.length > 0
                  ? `${allLeafTopics.length} topics ready to swipe`
                  : "Build your topic map to start swiping"}
              </h2>
              <p className="mx-auto max-w-sm text-xs leading-relaxed text-text-muted">
                {allLeafTopics.length > 0
                  ? "Swipe through 60-second lessons grounded in your notes, flip between simple and exam answers, and take quick quizzes."
                  : "Process your notes and generate your Topic Map first—your swipeable lessons will launch right here."}
              </p>
              {allLeafTopics.length > 0 ? (
                <div className="flex flex-col gap-2.5 pt-2">
                  <Link
                    href={(() => {
                      const qs = serializeTopicFilters(filters);
                      return qs
                        ? `/subjects/${subject.id}/learn?${qs}`
                        : `/subjects/${subject.id}/learn`;
                    })()}
                    className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl bg-accent px-5 text-sm font-semibold text-accent-fg"
                  >
                    <Play className="h-4 w-4" />
                    Start Learn Reels
                  </Link>
                  <Link
                    href={`/subjects/${subject.id}/cram`}
                    className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl border border-border bg-bg px-5 text-sm font-semibold text-text hover:border-accent/60"
                  >
                    <MoonStar className="h-4 w-4 text-accent" />
                    Night-Before-Exam Mode
                  </Link>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setTab("topics")}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-accent px-4 text-xs font-semibold text-accent-fg"
                >
                  <Layers className="h-4 w-4" />
                  Go to Topic Map
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
