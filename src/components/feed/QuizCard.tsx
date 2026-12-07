"use client";

import { useState } from "react";
import { AlertTriangle, CheckCircle2, Loader2, Sparkles, XCircle } from "lucide-react";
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
  isGrounded?: boolean;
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
  isGrounded?: boolean;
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
  const [idempotencyKey] = useState(() =>
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `${quiz.id}_${Date.now()}`
  );
  const [submitting, setSubmitting] = useState(false);
  const [results, setResults] = useState<GradedResult[] | null>(null);
  const [score, setScore] = useState<{ score: number; total: number } | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const allAnswered = quiz.questions.every((_, i) => selected[i] !== undefined);

  async function handleSubmit() {
    setSubmitting(true);
    setError(null);
    setStatusNotice(null);
    try {
      const answers = quiz.questions.map((_, i) => selected[i] ?? 0);
      const res = await authedFetch("/api/quizzes/attempt", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Idempotency-Key": idempotencyKey,
        },
        body: JSON.stringify({
          subjectId,
          quizId: quiz.id,
          answers,
          idempotencyKey,
        }),
      });
      if (res.status === 409) {
        const json = await res.json().catch(() => null);
        if (json && Array.isArray(json.results)) {
          setResults(json.results);
          setScore({ score: Number(json.score ?? 0), total: Number(json.total ?? quiz.questions.length) });
          setStatusNotice(
            json.error || "This quiz was already graded earlier."
          );
          return;
        }
      }
      if (!res.ok) {
        setError(await getResponseErrorMessage(res, "Could not grade quiz."));
        return;
      }
      const json = await res.json();
      setResults(json.results || []);
      setScore({ score: json.score, total: json.total });
      if (json.cooldownActive) {
        setStatusNotice(
          "Answers checked! Mastery advances after the topic review cooldown window."
        );
      }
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

        {statusNotice && (
          <div
            role="status"
            aria-live="polite"
            className="rounded-2xl border border-amber-500/40 bg-amber-500/10 px-3.5 py-2 text-xs text-amber-900 dark:text-amber-200"
          >
            {statusNotice}
          </div>
        )}

        <div className="space-y-4">
          {quiz.questions.map((q, qIdx) => {
            const resItem = results?.find((r) => r.index === qIdx);
            const citationLabel = resItem?.sourceLabel || q.sourceLabel;
            const grounded =
              resItem?.isGrounded !== undefined ? resItem.isGrounded : q.isGrounded !== false;

            return (
              <fieldset
                key={qIdx}
                className="rounded-2xl border border-border bg-bg p-3.5 space-y-2.5"
              >
                <legend className="text-sm font-semibold leading-snug">
                  {qIdx + 1}. {q.prompt}
                </legend>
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
                        aria-pressed={isChosen}
                        disabled={Boolean(results)}
                        onClick={() =>
                          setSelected((prev) => ({ ...prev, [qIdx]: oIdx }))
                        }
                        className={`flex min-h-[44px] w-full items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-xs transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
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
                        {isCorrect && <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />}
                        {isWrongChosen && <XCircle className="h-4 w-4 shrink-0" aria-hidden="true" />}
                      </button>
                    );
                  })}
                </div>
                {resItem && (
                  <div
                    role="status"
                    className="rounded-xl bg-surface p-2.5 text-xs text-text-muted"
                  >
                    <p>{resItem.explanation}</p>
                    <p
                      className={`mt-1 flex items-center gap-1 text-[11px] ${
                        grounded ? "text-accent" : "text-amber-700 dark:text-amber-300"
                      }`}
                    >
                      {!grounded && <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />}
                      <span>Source: {citationLabel}</span>
                    </p>
                  </div>
                )}
              </fieldset>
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
