"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  Bookmark,
  Check,
  ChevronDown,
  ChevronUp,
  Flag,
  Heart,
  Loader2,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Volume2,
  X,
} from "lucide-react";
import { useAuth } from "@/components/auth/AuthProvider";
import { PageSkeleton } from "@/components/ui/PageSkeleton";
import { MasteryRing } from "@/components/ui/MasteryRing";
import { QuizCard, type QuizData } from "@/components/feed/QuizCard";
import { ActionErrorBanner } from "@/components/ui/ActionErrorBanner";
import { useModalAccessibility } from "@/lib/client/use-modal-a11y";
import {
  getCatchErrorMessage,
  getResponseErrorMessage,
} from "@/lib/client/api-error";
import {
  filterAndSortLeafTopics,
  parseTopicFilters,
  type QuestionItem,
  type TopicNode,
} from "@/lib/analytics/filters";
import { buildCramPlaylist } from "@/lib/analytics/cram-planner";
import {
  listSavedLessonsOffline,
  removeLessonOffline,
  saveLessonOffline,
} from "@/lib/offline/saved-lessons";

interface LessonData {
  id: string;
  topicId: string;
  title: string;
  insufficientMaterial: boolean;
  simpleExplanation: string;
  examAnswer: string;
  visualAid: {
    kind: "formula" | "example" | "diagram" | "none";
    label: string;
    content: string;
  };
  relatedPyq: {
    questionNumber: string;
    year: number | null;
    marks: number;
    questionText: string;
  } | null;
  sourceCitations: Array<{
    fileName: string;
    pageNumber: number;
    excerpt: string;
  }>;
}

export function LearnFeedClient({ subjectId }: { subjectId: string }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, loading: authLoading, configured, authedFetch } = useAuth();

  const [loading, setLoading] = useState(true);
  const [offlineMode, setOfflineMode] = useState(false);
  const [subjectName, setSubjectName] = useState("Subject");
  const [isDemoSubject, setIsDemoSubject] = useState(false);
  const [allTopics, setAllTopics] = useState<TopicNode[]>([]);
  const [feedTopics, setFeedTopics] = useState<TopicNode[]>([]);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [lessonsByTopic, setLessonsByTopic] = useState<Record<string, LessonData>>({});
  const [flippedMap, setFlippedMap] = useState<Record<string, boolean>>({});
  const [lessonError, setLessonError] = useState<string | null>(null);
  const [lessonRetryTick, setLessonRetryTick] = useState(0);
  const touchStartYRef = useRef(0);

  // Narration (Web Speech API)
  const [speaking, setSpeaking] = useState(false);
  const [speechRate, setSpeechRate] = useState(1);

  // Quizzes injected every 4 cards
  const [activeQuiz, setActiveQuiz] = useState<QuizData | null>(null);
  const [generatingQuiz, setGeneratingQuiz] = useState(false);
  const cardsSinceQuizRef = useRef(0);
  const recentTopicIdsRef = useRef<string[]>([]);

  // Report mistake modal
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState("Inaccurate explanation");
  const [reportDetails, setReportDetails] = useState("");
  const [reportSent, setReportSent] = useState(false);
  const reportDialogRef = useRef<HTMLDivElement | null>(null);
  const closeReportModal = useCallback(() => {
    setReportOpen(false);
  }, []);
  useModalAccessibility(reportOpen, reportDialogRef, closeReportModal);

  const isCram = searchParams.get("cram") === "1";
  const cramHours = Number(searchParams.get("hours") || "6");
  const filters = useMemo(() => parseTopicFilters(searchParams), [searchParams]);

  // Load topics or offline saved lessons
  useEffect(() => {
    if (!configured) {
      router.replace("/login");
      return;
    }
    if (authLoading) return;
    if (!user) {
      router.replace(
        `/login?next=${encodeURIComponent(`/subjects/${subjectId}/learn`)}`
      );
      return;
    }

    let cancelled = false;
    async function load() {
      setLoading(true);
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        const offline = await listSavedLessonsOffline(subjectId);
        if (cancelled) return;
        setOfflineMode(true);
        if (offline.length > 0) {
          setSubjectName(offline[0].subjectName || "Saved Offline");
          const offlineTopics: TopicNode[] = offline.map((l, idx) => ({
            id: l.topicId,
            parentId: null,
            level: "topic",
            title: l.title,
            sortOrder: idx,
            estimatedMinutes: 3,
            importanceScore: 0,
            frequency: 0,
            totalMarks: 0,
            yearsAppeared: [],
            recencyScore: 0,
            studyStatus: "unseen",
            masteryPct: 50,
            saved: true,
          }));
          const map: Record<string, LessonData> = {};
          offline.forEach((l) => {
            map[l.topicId] = {
              id: l.topicId,
              topicId: l.topicId,
              title: l.title,
              insufficientMaterial: l.insufficientMaterial,
              simpleExplanation: l.simpleExplanation,
              examAnswer: l.examAnswer,
              visualAid: l.visualAid,
              relatedPyq: l.relatedPyq,
              sourceCitations: l.sourceCitations,
            };
          });
          setAllTopics(offlineTopics);
          setFeedTopics(offlineTopics);
          setLessonsByTopic(map);
        }
        setLoading(false);
        return;
      }

      try {
        const [subjRes, topicsRes, pyqsRes] = await Promise.all([
          authedFetch(`/api/subjects/${subjectId}`),
          authedFetch(`/api/topics?subjectId=${encodeURIComponent(subjectId)}`),
          authedFetch(`/api/pyqs?subjectId=${encodeURIComponent(subjectId)}`),
        ]);
        if (cancelled) return;
        if (!subjRes.ok) {
          router.replace("/dashboard");
          return;
        }
        const sJson = await subjRes.json();
        setSubjectName(sJson.subject?.name || "Subject");
        setIsDemoSubject(Boolean(sJson.subject?.isDemo));

        const tList: TopicNode[] = topicsRes.ok
          ? (await topicsRes.json()).topics ?? []
          : [];
        const qList: QuestionItem[] = pyqsRes.ok
          ? (await pyqsRes.json()).questions ?? []
          : [];

        setAllTopics(tList);

        let ordered: TopicNode[];
        if (isCram) {
          ordered = buildCramPlaylist(tList, cramHours).included;
        } else {
          ordered = filterAndSortLeafTopics({
            allTopics: tList,
            questions: qList,
            filters,
          });
          // Prioritize due / needs_revision topics near the top while preserving importance
          const nowMs = Date.now();
          ordered.sort((a, b) => {
            const aDue =
              a.studyStatus === "needs_revision" ||
              (a.nextReviewAt && new Date(a.nextReviewAt).getTime() <= nowMs)
                ? 1
                : 0;
            const bDue =
              b.studyStatus === "needs_revision" ||
              (b.nextReviewAt && new Date(b.nextReviewAt).getTime() <= nowMs)
                ? 1
                : 0;
            if (aDue !== bDue) return bDue - aDue;
            return 0;
          });
        }
        setFeedTopics(ordered);
      } catch {
        const offline = await listSavedLessonsOffline(subjectId);
        if (!cancelled && offline.length > 0) {
          setOfflineMode(true);
          setSubjectName(offline[0].subjectName || "Saved Offline");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    load();
    return () => {
      cancelled = true;
    };
  }, [configured, authLoading, user, subjectId, authedFetch, router, isCram, cramHours, filters]);

  const currentTopic = feedTopics[currentIdx] || null;
  const currentLesson = currentTopic ? lessonsByTopic[currentTopic.id] : undefined;

  // Load current card lesson when online
  useEffect(() => {
    if (!currentTopic || activeQuiz || offlineMode || lessonsByTopic[currentTopic.id]) {
      return;
    }
    const targetTopicId = currentTopic.id;
    let cancelled = false;

    async function fetchLesson() {
      try {
        const res = await authedFetch("/api/learn/lesson", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ subjectId, topicId: targetTopicId }),
        });
        if (cancelled) return;
        if (!res.ok) {
          setLessonError(
            await getResponseErrorMessage(res, "Could not load this lesson.")
          );
          return;
        }
        const json = await res.json();
        setLessonError(null);
        setLessonsByTopic((prev) => ({ ...prev, [targetTopicId]: json.lesson }));
      } catch (err) {
        if (!cancelled) {
          setLessonError(getCatchErrorMessage(err, "loading this lesson"));
        }
      }
    }

    fetchLesson();
    return () => {
      cancelled = true;
    };
  }, [currentTopic, activeQuiz, offlineMode, lessonsByTopic, authedFetch, subjectId, lessonRetryTick]);

  const speechSessionRef = useRef(0);
  const speechOffsetRef = useRef(0);
  const speechTextRef = useRef("");

  // Stop speech when navigating away
  useEffect(() => {
    return () => {
      speechSessionRef.current += 1;
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, [currentIdx]);

  const stopSpeech = useCallback(() => {
    speechSessionRef.current += 1;
    speechOffsetRef.current = 0;
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    setSpeaking(false);
  }, []);

  const speakAtRate = useCallback((fullText: string, offset: number, rate: number) => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) {
      return;
    }
    const safeOffset = Math.max(0, Math.min(offset, fullText.length));
    const remainingText = fullText.slice(safeOffset).trimStart();
    const trimmedDelta = fullText.slice(safeOffset).length - remainingText.length;
    const baseOffset = safeOffset + trimmedDelta;
    if (!remainingText) {
      setSpeaking(false);
      speechOffsetRef.current = 0;
      return;
    }

    const sessionId = ++speechSessionRef.current;
    speechTextRef.current = fullText;

    const utterance = new SpeechSynthesisUtterance(remainingText);
    utterance.rate = rate;
    utterance.onboundary = (event) => {
      if (speechSessionRef.current !== sessionId) return;
      if (typeof event.charIndex === "number") {
        speechOffsetRef.current = baseOffset + event.charIndex;
      }
    };
    utterance.onend = () => {
      if (speechSessionRef.current !== sessionId) return;
      speechOffsetRef.current = 0;
      setSpeaking(false);
    };
    utterance.onerror = () => {
      if (speechSessionRef.current !== sessionId) return;
      speechOffsetRef.current = 0;
      setSpeaking(false);
    };

    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(utterance);
    setSpeaking(true);
  }, []);

  function toggleSpeech() {
    if (typeof window === "undefined" || !("speechSynthesis" in window) || !currentLesson) {
      return;
    }
    if (speaking) {
      stopSpeech();
      return;
    }
    const isFlipped = currentTopic ? Boolean(flippedMap[currentTopic.id]) : false;
    const textToRead = `${currentLesson.title}. ${
      isFlipped ? currentLesson.examAnswer : currentLesson.simpleExplanation
    }`;
    speechOffsetRef.current = 0;
    speakAtRate(textToRead, 0, speechRate);
  }

  function cycleSpeechRate() {
    const nextRate =
      speechRate === 1 ? 1.25 : speechRate === 1.25 ? 1.5 : speechRate === 1.5 ? 0.85 : 1;
    setSpeechRate(nextRate);
    if (speaking && currentLesson) {
      const isFlipped = currentTopic ? Boolean(flippedMap[currentTopic.id]) : false;
      const fullText =
        speechTextRef.current ||
        `${currentLesson.title}. ${
          isFlipped ? currentLesson.examAnswer : currentLesson.simpleExplanation
        }`;
      speakAtRate(fullText, speechOffsetRef.current, nextRate);
    }
  }

  const goNext = useCallback(async () => {
    stopSpeech();
    if (!currentTopic) return;

    if (!recentTopicIdsRef.current.includes(currentTopic.id)) {
      recentTopicIdsRef.current.push(currentTopic.id);
    }
    cardsSinceQuizRef.current += 1;

    // Trigger a 3-5 question quiz after every 4 cards when online
    if (!offlineMode && cardsSinceQuizRef.current >= 4 && !activeQuiz) {
      cardsSinceQuizRef.current = 0;
      const quizTopicIds = recentTopicIdsRef.current.slice(-4);
      recentTopicIdsRef.current = [];
      setGeneratingQuiz(true);
      try {
        const res = await authedFetch("/api/quizzes/generate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ subjectId, topicIds: quizTopicIds }),
        });
        if (res.ok) {
          const json = await res.json();
          setActiveQuiz(json.quiz);
          setGeneratingQuiz(false);
          return;
        }
      } catch {
        // Proceed smoothly to next card if quiz generation fails
      } finally {
        setGeneratingQuiz(false);
      }
    }

    setCurrentIdx((i) => Math.min(feedTopics.length - 1, i + 1));
  }, [activeQuiz, authedFetch, currentTopic, feedTopics.length, offlineMode, stopSpeech, subjectId]);

  const goPrev = useCallback(() => {
    stopSpeech();
    setCurrentIdx((i) => Math.max(0, i - 1));
  }, [stopSpeech]);

  // Keyboard navigation
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (reportOpen || activeQuiz) return;
      const target = e.target as HTMLElement | null;
      const isTextControl =
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement ||
        Boolean(target?.isContentEditable);
      if (isTextControl) return;

      const isInteractive =
        target instanceof HTMLButtonElement ||
        target instanceof HTMLAnchorElement ||
        target?.getAttribute("role") === "button";

      if (e.key === "ArrowDown" || e.key === "j") {
        e.preventDefault();
        goNext();
      } else if (e.key === "ArrowUp" || e.key === "k") {
        e.preventDefault();
        goPrev();
      } else if (e.key === " " && currentTopic && !isInteractive) {
        e.preventDefault();
        setFlippedMap((prev) => ({ ...prev, [currentTopic.id]: !prev[currentTopic.id] }));
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeQuiz, currentTopic, goNext, goPrev, reportOpen]);

  async function handleProgressAction(
    action: "toggle_like" | "toggle_save" | "mark_known" | "mark_revision"
  ) {
    if (!currentTopic || offlineMode) return;
    try {
      const res = await authedFetch("/api/learn/progress", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ subjectId, topicId: currentTopic.id, action }),
      });
      const json = await res.json();
      if (!res.ok) return;

      const updated = json.progress;
      setFeedTopics((prev) =>
        prev.map((t) =>
          t.id === currentTopic.id
            ? {
                ...t,
                studyStatus: updated.status,
                liked: updated.liked,
                saved: updated.saved,
                leitnerBox: updated.leitnerBox,
                masteryPct: updated.masteryPct,
              }
            : t
        )
      );

      // Sync offline IndexedDB cache when saved/unsaved
      if (action === "toggle_save" && currentLesson) {
        if (updated.saved) {
          await saveLessonOffline({
            ...currentLesson,
            subjectId,
            subjectName,
            savedAt: new Date().toISOString(),
          });
        } else {
          await removeLessonOffline(currentTopic.id);
        }
      }

      if (action === "mark_known" || action === "mark_revision") {
        // If marked for revision, bring back later in the feed if not already queued again
        if (action === "mark_revision") {
          setFeedTopics((prev) => {
            const tail = prev.slice(currentIdx + 1);
            if (tail.some((t) => t.id === currentTopic.id)) return prev;
            return [...prev, { ...currentTopic, studyStatus: "needs_revision", masteryPct: 15 }];
          });
        }
        if (currentIdx < feedTopics.length - 1) {
          goNext();
        }
      }
    } catch {
      // Ignore transient progress error
    }
  }

  async function handleSubmitReport(e: React.FormEvent) {
    e.preventDefault();
    if (!currentTopic) return;
    await authedFetch("/api/feedback", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        subjectId,
        lessonId: currentLesson?.id ?? null,
        reason: reportReason,
        details: reportDetails.trim() || null,
      }),
    });
    setReportSent(true);
    setTimeout(() => {
      setReportOpen(false);
      setReportSent(false);
      setReportDetails("");
    }, 900);
  }

  if (authLoading || loading) return <PageSkeleton />;

  if (feedTopics.length === 0) {
    return (
      <main className="mx-auto flex min-h-dvh w-full max-w-lg flex-col justify-center px-5 py-8 text-center">
        <h1 className="text-xl font-bold">No topics ready for your reel feed</h1>
        <p className="mt-2 text-sm text-text-muted">
          {offlineMode
            ? "You are offline and have no saved lessons yet. Save reels with the bookmark button when online to read them offline."
            : "Upload your notes and generate a Topic Map first, or clear active filters."}
        </p>
        <Link
          href={`/subjects/${subjectId}`}
          className="mt-6 inline-flex min-h-[48px] items-center justify-center gap-2 rounded-2xl bg-accent px-5 text-sm font-semibold text-accent-fg"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to {subjectName}
        </Link>
      </main>
    );
  }

  const minutesLeft = feedTopics
    .slice(currentIdx)
    .reduce((sum, t) => sum + Math.max(2, t.estimatedMinutes || 3), 0);
  const progressPct = Math.round(((currentIdx + 1) / feedTopics.length) * 100);
  const topicById = new Map(allTopics.map((t) => [t.id, t]));
  const chapter = currentTopic?.parentId ? topicById.get(currentTopic.parentId) : undefined;
  const unit = chapter?.parentId ? topicById.get(chapter.parentId) : undefined;
  const isFlipped = currentTopic ? Boolean(flippedMap[currentTopic.id]) : false;

  return (
    <div
      className="mx-auto flex h-dvh w-full max-w-lg flex-col bg-bg text-text overflow-hidden"
      onTouchStart={(e) => {
        touchStartYRef.current = e.touches[0]?.clientY ?? 0;
      }}
      onTouchEnd={(e) => {
        if (activeQuiz || reportOpen) return;
        const endY = e.changedTouches[0]?.clientY ?? 0;
        const delta = touchStartYRef.current - endY;
        if (delta > 55) goNext();
        else if (delta < -55) goPrev();
      }}
    >
      {/* Top Progress & Time Left Header */}
      <header className="shrink-0 space-y-2 border-b border-border bg-bg px-4 pt-3 pb-2.5">
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-elevated">
          <div
            className="h-full rounded-full bg-accent transition-all"
            style={{ width: `${progressPct}%` }}
          />
        </div>
        <div className="flex items-center justify-between gap-2">
          <Link
            href={`/subjects/${subjectId}`}
            aria-label={`Back to ${subjectName}`}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-2 text-xs font-semibold text-text-muted hover:text-text"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>{subjectName}</span>
            {isDemoSubject && (
              <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-semibold text-amber-900 dark:text-amber-200">
                Demo data
              </span>
            )}
          </Link>

          <div className="flex items-center gap-2 text-xs text-text-muted">
            {offlineMode && (
              <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold text-amber-800 dark:text-amber-300">
                Offline
              </span>
            )}
            <span aria-live="polite" aria-atomic="true">
              {currentIdx + 1}/{feedTopics.length} • ~{minutesLeft} min left
            </span>
          </div>
        </div>
      </header>

      {/* Main Reel Card / Quiz Viewport */}
      <main className="relative flex-1 overflow-hidden px-3 py-3">
        {generatingQuiz ? (
          <div className="flex h-full flex-col items-center justify-center rounded-3xl border border-border bg-surface p-6 text-center">
            <Loader2 className="h-8 w-8 animate-spin text-accent" />
            <p className="mt-3 text-sm font-semibold">Building your quick quiz...</p>
          </div>
        ) : activeQuiz ? (
          <QuizCard
            subjectId={subjectId}
            quiz={activeQuiz}
            authedFetch={authedFetch}
            onSkip={() => {
              setActiveQuiz(null);
              setCurrentIdx((i) => Math.min(feedTopics.length - 1, i + 1));
            }}
            onCompleted={(weakIds) => {
              if (weakIds.length > 0) {
                setFeedTopics((prev) => {
                  const toRequeue = allTopics.filter(
                    (t) =>
                      weakIds.includes(t.id) &&
                      !prev.slice(currentIdx + 1).some((x) => x.id === t.id)
                  );
                  return [...prev, ...toRequeue];
                });
              }
              setActiveQuiz(null);
              setCurrentIdx((i) => Math.min(feedTopics.length - 1, i + 1));
            }}
          />
        ) : currentTopic ? (
          <article className="flex h-full flex-col justify-between rounded-3xl border border-border bg-surface p-4 overflow-y-auto">
            <div className="space-y-3">
              {/* Breadcrumb + Mastery Ring */}
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-[11px] font-medium text-accent">
                    {unit ? `${unit.title} › ` : ""}
                    {chapter ? chapter.title : subjectName}
                  </p>
                  <h2 className="mt-0.5 text-xl font-bold leading-snug">
                    {currentLesson?.title || currentTopic.title}
                  </h2>
                </div>
                <MasteryRing percent={currentTopic.masteryPct} />
              </div>

              {/* Flip Mode Indicator & Narration Controls */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  aria-pressed={isFlipped}
                  onClick={() =>
                    setFlippedMap((prev) => ({
                      ...prev,
                      [currentTopic.id]: !prev[currentTopic.id],
                    }))
                  }
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-accent/40 bg-accent/10 px-3 text-xs font-semibold text-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                >
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  {isFlipped ? "Showing: Exam answer (tap to flip)" : "Explain simply (tap to flip)"}
                </button>

                {currentLesson && (
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={toggleSpeech}
                      aria-label={speaking ? "Pause narration" : "Listen to card"}
                      className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1 rounded-xl border border-border bg-bg px-2.5 text-xs font-medium text-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                    >
                      {speaking ? (
                        <Pause className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
                      ) : (
                        <Play className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      <Volume2 className="h-3.5 w-3.5 text-text-muted" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={cycleSpeechRate}
                      aria-label={`Change narration speed (currently ${speechRate}x)`}
                      className={`min-h-[44px] min-w-[44px] rounded-xl border px-2.5 text-xs font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
                        speechRate !== 1
                          ? "border-accent/40 bg-accent/10 text-accent"
                          : "border-border bg-bg text-text-muted"
                      }`}
                    >
                      {speechRate}x
                    </button>
                  </div>
                )}
              </div>

              {/* Card Body */}
              {!currentLesson && !lessonError ? (
                <div className="space-y-3 py-6" aria-busy="true">
                  <div className="h-4 w-full animate-pulse rounded bg-surface-elevated" />
                  <div className="h-4 w-5/6 animate-pulse rounded bg-surface-elevated" />
                  <div className="h-4 w-4/6 animate-pulse rounded bg-surface-elevated" />
                  <div className="h-20 w-full animate-pulse rounded-2xl bg-surface-elevated" />
                </div>
              ) : lessonError && !currentLesson ? (
                <ActionErrorBanner
                  error={lessonError}
                  onRetry={() => {
                    setLessonError(null);
                    setLessonRetryTick((n) => n + 1);
                  }}
                />
              ) : currentLesson ? (
                <div className="space-y-3">
                  {currentLesson.insufficientMaterial && (
                    <div className="flex items-start gap-2 rounded-2xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-900 dark:text-amber-200">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                      <span>
                        Your uploaded files had limited details on this topic, so no
                        extra facts were guessed.
                      </span>
                    </div>
                  )}

                  <p className="whitespace-pre-line text-sm leading-relaxed text-text">
                    {isFlipped
                      ? currentLesson.examAnswer
                      : currentLesson.simpleExplanation}
                  </p>

                  {currentLesson.visualAid &&
                    currentLesson.visualAid.kind !== "none" &&
                    currentLesson.visualAid.content && (
                      <div className="rounded-2xl border border-border bg-bg p-3.5">
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-accent">
                          {currentLesson.visualAid.label || currentLesson.visualAid.kind}
                        </p>
                        <p className="mt-1 whitespace-pre-wrap font-mono text-xs text-text">
                          {currentLesson.visualAid.content}
                        </p>
                      </div>
                    )}

                  {currentLesson.relatedPyq && (
                    <div className="rounded-2xl border border-border bg-surface-elevated/70 p-3 space-y-1">
                      <p className="text-[11px] font-semibold text-accent">
                        Related PYQ • {currentLesson.relatedPyq.questionNumber}
                        {currentLesson.relatedPyq.year
                          ? ` (${currentLesson.relatedPyq.year})`
                          : ""}
                        {currentLesson.relatedPyq.marks > 0
                          ? ` • ${currentLesson.relatedPyq.marks} Marks`
                          : ""}
                      </p>
                      <p className="text-xs leading-snug text-text-muted">
                        {currentLesson.relatedPyq.questionText}
                      </p>
                    </div>
                  )}

                  {/* Grounded Source Reference + Report Mistake */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-text-muted">
                    <span>
                      {currentLesson.sourceCitations.length > 0
                        ? `Source: ${currentLesson.sourceCitations
                            .map((s) => `${s.fileName} (p. ${s.pageNumber})`)
                            .join(", ")}`
                        : "Source: No matching page found"}
                    </span>
                    <button
                      type="button"
                      onClick={() => setReportOpen(true)}
                      className="inline-flex min-h-[44px] items-center gap-1 text-text-muted hover:text-rose-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                    >
                      <Flag className="h-3 w-3" />
                      Report mistake
                    </button>
                  </div>
                </div>
              ) : null}
            </div>

            {/* Bottom Thumb Controls inside Card */}
            <div className="mt-4 space-y-2 border-t border-border pt-3">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={offlineMode}
                  onClick={() => handleProgressAction("mark_revision")}
                  className="flex min-h-[46px] items-center justify-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 text-xs font-semibold text-amber-900 dark:text-amber-200 disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                >
                  <RotateCcw className="h-4 w-4" aria-hidden="true" />
                  Need revision
                </button>
                <button
                  type="button"
                  disabled={offlineMode}
                  onClick={() => handleProgressAction("mark_known")}
                  className="flex min-h-[46px] items-center justify-center gap-1.5 rounded-xl bg-accent px-3 text-xs font-semibold text-accent-fg disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                >
                  <Check className="h-4 w-4" aria-hidden="true" />
                  I know this
                </button>
              </div>

              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={offlineMode}
                    aria-pressed={Boolean(currentTopic.liked)}
                    onClick={() => handleProgressAction("toggle_like")}
                    aria-label={currentTopic.liked ? "Unlike topic" : "Like topic"}
                    className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-border focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
                      currentTopic.liked ? "bg-rose-500/15 text-rose-400" : "bg-bg text-text-muted"
                    }`}
                  >
                    <Heart className="h-4 w-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    disabled={offlineMode}
                    aria-pressed={Boolean(currentTopic.saved)}
                    onClick={() => handleProgressAction("toggle_save")}
                    aria-label={currentTopic.saved ? "Remove from saved" : "Save offline"}
                    className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-border focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
                      currentTopic.saved ? "bg-accent/15 text-accent" : "bg-bg text-text-muted"
                    }`}
                  >
                    <Bookmark className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={currentIdx === 0}
                    onClick={goPrev}
                    aria-label="Previous card"
                    className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-border bg-bg text-text disabled:opacity-35 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                  >
                    <ChevronUp className="h-5 w-5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    disabled={currentIdx >= feedTopics.length - 1}
                    onClick={goNext}
                    aria-label="Next card"
                    className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-border bg-bg text-text disabled:opacity-35"
                  >
                    <ChevronDown className="h-5 w-5" />
                  </button>
                </div>
              </div>
            </div>
          </article>
        ) : null}
      </main>

      {/* Report Mistake Modal */}
      {reportOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="report-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) closeReportModal();
          }}
        >
          <div
            ref={reportDialogRef}
            tabIndex={-1}
            className="w-full max-w-md rounded-t-3xl border border-border bg-surface p-5 sm:rounded-3xl focus:outline-none"
          >
            <div className="mb-3 flex items-center justify-between">
              <h2 id="report-title" className="text-base font-bold">
                Report a mistake
              </h2>
              <button
                type="button"
                onClick={() => setReportOpen(false)}
                aria-label="Close"
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-text-muted"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            {reportSent ? (
              <p className="py-4 text-sm text-emerald-400">
                Thanks! Your feedback was saved.
              </p>
            ) : (
              <form onSubmit={handleSubmitReport} className="space-y-3">
                <select
                  value={reportReason}
                  onChange={(e) => setReportReason(e.target.value)}
                  className="min-h-[44px] w-full rounded-xl border border-border bg-bg px-3 text-sm"
                >
                  <option value="Inaccurate explanation">Inaccurate explanation</option>
                  <option value="Wrong source page">Wrong source page</option>
                  <option value="Wrong PYQ mapping">Wrong PYQ mapping</option>
                  <option value="Missing key points">Missing key points</option>
                </select>
                <textarea
                  rows={3}
                  maxLength={1000}
                  value={reportDetails}
                  onChange={(e) => setReportDetails(e.target.value)}
                  placeholder="Optional details..."
                  className="w-full rounded-xl border border-border bg-bg p-3 text-sm"
                />
                <button
                  type="submit"
                  className="min-h-[48px] w-full rounded-2xl bg-accent text-sm font-semibold text-accent-fg"
                >
                  Submit report
                </button>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
