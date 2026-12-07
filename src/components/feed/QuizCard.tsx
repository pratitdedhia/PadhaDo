"use client";

import { useState } from "react";
import { CheckCircle2, Loader2, Sparkles, XCircle } from "lucide-react";
import { ActionErrorBanner } from "@/components/ui/ActionErrorBanner";
import {
  getCatchErrorMessage,
  getResponseErrorMessage,
} from "@/lib/client/api-error";

export interface QuizQuestionView {
  topicId: string;
  prompt: string;
  options: string[];
  sourceLabel: string;
}

export interface QuizData {
  id: string;
  topicIds: string[];
  questions: QuizQuestionView[];
}

interface GradedResult {
  index: number;
  isCorrect: boolean;
  correctIndex: number;
  explanation: string;
  sourceLabel: string;
}

export function QuizCard({
  subjectId,
  quiz,
  authedFetch,
  onCompleted,
  onSkip,
}: {
  subjectId: string;
  quiz: QuizData;
  authedFetch: (input: string, init?: RequestInit) => Promise<Response>;
  onCompleted: (weakTopicIds: string[]) => void;
  onSkip: () => void;
}) {
  const [selected, setSelected] = useState<Record<number, number>>({});
  const [submitting, setSubmitting] = useState(false);
  const [results, setResults] = useState<GradedResult[] | null>(null);
  const [score, setScore] = useState<{ score: number; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const allAnswered = quiz.questions.every((_, i) => selected[i] !== undefined);

  async function handleSubmit() {
    setSubmitting(true);
    setError(null);
    try {
      const answers = quiz.questions.map((_, i) => selected[i] ?? 0);
      const res = await authedFetch("/api/quizzes/attempt", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ subjectId, quizId: quiz.id, answers }),
      });
      if (!res.ok) {
        setError(await getResponseErrorMessage(res, "Could not grade quiz."));
        return;
      }
      const json = await res.json();
      setResults(json.results || []);
      setScore({ score: json.score, total: json.total });
    } catch (err) {
      setError(getCatchErrorMessage(err, "submitting quiz"));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex h-full flex-col justify-between rounded-3xl border border-accent/40 bg-surface p-5 overflow-y-auto">
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-accent/15 px-3 py-1 text-xs font-semibold text-accent">
            <Sparkles className="h-3.5 w-3.5" />
            Quick Check-In Quiz
          </span>
          {score && (
            <span className="text-sm font-bold text-accent">
              Score: {score.score}/{score.total}
            </span>
          )}
        </div>

        <ActionErrorBanner
          error={error}
          onRetry={handleSubmit}
          retryLabel="Retry"
        />

        <div className="space-y-4">
          {quiz.questions.map((q, qIdx) => {
            const resItem = results?.find((r) => r.index === qIdx);
            return (
              <div
                key={qIdx}
                className="rounded-2xl border border-border bg-bg p-3.5 space-y-2.5"
              >
                <p className="text-sm font-semibold leading-snug">
                  {qIdx + 1}. {q.prompt}
                </p>
                <div className="space-y-1.5">
                  {q.options.map((opt, oIdx) => {
                    const isChosen = selected[qIdx] === oIdx;
                    const isCorrect = resItem && resItem.correctIndex === oIdx;
                    const isWrongChosen =
                      resItem && isChosen && !resItem.isCorrect;

                    return (
                      <button
                        key={oIdx}
                        type="button"
                        disabled={Boolean(results)}
                        onClick={() =>
                          setSelected((prev) => ({ ...prev, [qIdx]: oIdx }))
                        }
                        className={`flex min-h-[44px] w-full items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-xs transition-colors ${
                          isCorrect
                            ? "border-emerald-500 bg-emerald-500/15 text-emerald-800 dark:text-emerald-300"
                            : isWrongChosen
                              ? "border-rose-500 bg-rose-500/15 text-rose-700 dark:text-rose-300"
                              : isChosen
                                ? "border-accent bg-accent/15 text-text"
                                : "border-border bg-surface text-text-muted hover:text-text"
                        }`}
                      >
                        <span>{opt}</span>
                        {isCorrect && <CheckCircle2 className="h-4 w-4 shrink-0" />}
                        {isWrongChosen && <XCircle className="h-4 w-4 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
                {resItem && (
                  <div className="rounded-xl bg-surface p-2.5 text-xs text-text-muted">
                    <p>{resItem.explanation}</p>
                    <p className="mt-1 text-[11px] text-accent">
                      Source: {resItem.sourceLabel}
                    </p>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      <div className="mt-4 flex gap-2 pt-2">
        {!results ? (
          <>
            <button
              type="button"
              onClick={onSkip}
              className="min-h-[48px] rounded-2xl border border-border bg-bg px-4 text-xs font-semibold text-text-muted"
            >
              Skip
            </button>
            <button
              type="button"
              disabled={!allAnswered || submitting}
              onClick={handleSubmit}
              className="flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-2xl bg-accent px-5 text-sm font-semibold text-accent-fg disabled:opacity-50"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Checking...
                </>
              ) : (
                "Check Answers"
              )}
            </button>
          </>
        ) : (
          <button
            type="button"
            onClick={() => {
              const weakIds = results
                .filter((r) => !r.isCorrect)
                .map((r) => quiz.questions[r.index]?.topicId)
                .filter(Boolean);
              onCompleted(Array.from(new Set(weakIds)));
            }}
            className="flex min-h-[48px] w-full items-center justify-center rounded-2xl bg-accent px-5 text-sm font-semibold text-accent-fg"
          >
            Continue Swiping
          </button>
        )}
      </div>
    </div>
  );
}
