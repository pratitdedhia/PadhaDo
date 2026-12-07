"use client";

import { useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  BookOpenCheck,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  HelpCircle,
  RotateCw,
  XCircle,
} from "lucide-react";
import {
  DEMO_LESSON_CARDS,
  DEMO_QUIZ_QUESTIONS,
} from "@/lib/demo/sample-lesson";
import { handleTabListKeyDown } from "@/lib/client/tab-a11y";

export function InteractiveSampleDemo({ isSignedIn }: { isSignedIn: boolean }) {
  const [mode, setMode] = useState<"lesson" | "quiz">("lesson");
  const [cardIndex, setCardIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);

  const [quizIndex, setQuizIndex] = useState(0);
  const [selectedAnswers, setSelectedAnswers] = useState<Record<string, number>>({});

  const card = DEMO_LESSON_CARDS[cardIndex] ?? DEMO_LESSON_CARDS[0];
  const question = DEMO_QUIZ_QUESTIONS[quizIndex] ?? DEMO_QUIZ_QUESTIONS[0];
  const selectedChoice = selectedAnswers[question.id];
  const answeredCount = Object.keys(selectedAnswers).length;
  const correctCount = DEMO_QUIZ_QUESTIONS.filter(
    (q) => selectedAnswers[q.id] === q.correctIndex
  ).length;

  function goToCard(nextIndex: number) {
    setCardIndex(nextIndex);
    setFlipped(false);
  }

  function resetQuiz() {
    setSelectedAnswers({});
    setQuizIndex(0);
  }

  return (
    <section
      id="sample-demo"
      aria-labelledby="sample-demo-heading"
      className="mx-auto max-w-6xl px-4 py-12 sm:px-6"
    >
      <div className="rounded-3xl border border-border bg-surface p-5 sm:p-8">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="max-w-xl">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-accent/15 px-3 py-1 text-xs font-semibold text-accent">
              <BookOpenCheck className="h-3.5 w-3.5" aria-hidden="true" />
              Interactive sample preview • No account needed
            </span>
            <h2
              id="sample-demo-heading"
              className="mt-3 text-2xl font-bold tracking-tight sm:text-3xl"
            >
              Try a sample lesson and quick quiz
            </h2>
            <p className="mt-1.5 text-sm text-text-muted">
              Static DBMS demo using sample study notes. Your own uploads stay private
              inside your account.
            </p>
          </div>

          <div
            role="tablist"
            aria-label="Sample preview mode"
            className="grid grid-cols-2 gap-1.5 rounded-2xl border border-border bg-bg p-1 sm:w-auto"
          >
            <button
              type="button"
              role="tab"
              id="demo-tab-lesson"
              tabIndex={mode === "lesson" ? 0 : -1}
              aria-selected={mode === "lesson"}
              aria-controls="demo-panel-lesson"
              onClick={() => setMode("lesson")}
              onKeyDown={(e) =>
                handleTabListKeyDown(e, ["lesson", "quiz"] as const, mode, setMode)
              }
              className={`min-h-[44px] rounded-xl px-4 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent sm:text-sm ${
                mode === "lesson"
                  ? "bg-accent text-accent-fg"
                  : "text-text-muted hover:text-text"
              }`}
            >
              Sample lesson
            </button>
            <button
              type="button"
              role="tab"
              id="demo-tab-quiz"
              tabIndex={mode === "quiz" ? 0 : -1}
              aria-selected={mode === "quiz"}
              aria-controls="demo-panel-quiz"
              onClick={() => setMode("quiz")}
              onKeyDown={(e) =>
                handleTabListKeyDown(e, ["lesson", "quiz"] as const, mode, setMode)
              }
              className={`min-h-[44px] rounded-xl px-4 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent sm:text-sm ${
                mode === "quiz"
                  ? "bg-accent text-accent-fg"
                  : "text-text-muted hover:text-text"
              }`}
            >
              Sample quiz ({DEMO_QUIZ_QUESTIONS.length})
            </button>
          </div>
        </div>

        {mode === "lesson" ? (
          <div
            id="demo-panel-lesson"
            role="tabpanel"
            aria-labelledby="demo-tab-lesson"
            className="mt-6 rounded-2xl border border-border bg-bg p-5 sm:p-6"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="rounded-full bg-surface px-2.5 py-1 font-medium text-text-muted border border-border">
                  {card.chapter}
                </span>
                <span className="rounded-full bg-accent/15 px-2.5 py-1 font-semibold text-accent">
                  {card.pyqTag}
                </span>
              </div>
              <span className="text-xs font-medium text-text-muted" aria-live="polite">
                Card {cardIndex + 1} of {DEMO_LESSON_CARDS.length}
              </span>
            </div>

            <div className="mt-4">
              <h3 className="text-xl font-bold tracking-tight">{card.topic}</h3>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                <button
                  type="button"
                  aria-pressed={flipped}
                  onClick={() => setFlipped((prev) => !prev)}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-accent/40 bg-accent/10 px-4 text-xs font-semibold text-accent hover:bg-accent/20"
                >
                  <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
                  {flipped
                    ? "Exam answer mode (tap to explain simply)"
                    : "Simple mode (tap to flip to exam answer)"}
                </button>
                <span className="text-xs text-text-muted">Source: {card.sourceLabel}</span>
              </div>
            </div>

            <div className="mt-4 rounded-2xl border border-border bg-surface p-4 sm:p-5">
              {!flipped ? (
                <div className="space-y-3">
                  <p className="text-xs font-semibold uppercase tracking-wide text-text-muted">
                    {card.simpleTitle}
                  </p>
                  <p className="text-sm leading-relaxed text-text sm:text-base">
                    {card.simpleBody}
                  </p>
                  <div className="rounded-xl border border-border bg-bg px-3.5 py-2.5 text-xs font-semibold text-text">
                    Remember: {card.keyTakeaway}
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <p className="text-xs font-semibold uppercase tracking-wide text-accent">
                    Exam-ready bullet answer
                  </p>
                  <ul className="space-y-2 text-sm leading-relaxed text-text">
                    {card.examPoints.map((pt) => (
                      <li key={pt} className="flex items-start gap-2">
                        <CheckCircle2
                          className="mt-0.5 h-4 w-4 shrink-0 text-accent"
                          aria-hidden="true"
                        />
                        <span>{pt}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>

            <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={cardIndex === 0}
                  onClick={() => goToCard(cardIndex - 1)}
                  className="inline-flex min-h-[44px] items-center gap-1 rounded-xl border border-border bg-surface px-3.5 text-xs font-semibold text-text disabled:opacity-40"
                >
                  <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                  Previous card
                </button>
                <button
                  type="button"
                  disabled={cardIndex === DEMO_LESSON_CARDS.length - 1}
                  onClick={() => goToCard(cardIndex + 1)}
                  className="inline-flex min-h-[44px] items-center gap-1 rounded-xl border border-border bg-surface px-3.5 text-xs font-semibold text-text disabled:opacity-40"
                >
                  Next card
                  <ChevronRight className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>

              <button
                type="button"
                onClick={() => setMode("quiz")}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-accent px-4 text-xs font-semibold text-accent-fg hover:opacity-95"
              >
                <HelpCircle className="h-4 w-4" aria-hidden="true" />
                Try sample quiz
              </button>
            </div>
          </div>
        ) : (
          <div
            id="demo-panel-quiz"
            role="tabpanel"
            aria-labelledby="demo-tab-quiz"
            className="mt-6 rounded-2xl border border-border bg-bg p-5 sm:p-6"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-text-muted">
              <span>
                Question {quizIndex + 1} of {DEMO_QUIZ_QUESTIONS.length}
              </span>
              <span aria-live="polite">
                Score so far: {correctCount}/{DEMO_QUIZ_QUESTIONS.length}
              </span>
            </div>

            <h3 className="mt-3 text-base font-semibold text-text sm:text-lg">
              {question.prompt}
            </h3>

            <div className="mt-4 space-y-2.5">
              {question.options.map((opt, idx) => {
                const isSelected = selectedChoice === idx;
                const isCorrect = idx === question.correctIndex;
                const hasAnswered = typeof selectedChoice === "number";

                let optionStyle =
                  "border-border bg-surface text-text hover:border-accent/60";
                if (hasAnswered) {
                  if (isCorrect) {
                    optionStyle = "border-green-500/60 bg-green-500/10 text-text";
                  } else if (isSelected) {
                    optionStyle = "border-red-500/60 bg-red-500/10 text-text";
                  }
                }

                return (
                  <button
                    key={opt}
                    type="button"
                    disabled={hasAnswered}
                    aria-pressed={isSelected}
                    onClick={() =>
                      setSelectedAnswers((prev) => ({
                        ...prev,
                        [question.id]: idx,
                      }))
                    }
                    className={`flex min-h-[48px] w-full items-center justify-between gap-3 rounded-xl border px-4 py-2.5 text-left text-sm transition-colors ${optionStyle}`}
                  >
                    <span>{opt}</span>
                    {hasAnswered && isCorrect && (
                      <CheckCircle2
                        className="h-4 w-4 shrink-0 text-green-500"
                        aria-hidden="true"
                      />
                    )}
                    {hasAnswered && isSelected && !isCorrect && (
                      <XCircle
                        className="h-4 w-4 shrink-0 text-red-500"
                        aria-hidden="true"
                      />
                    )}
                  </button>
                );
              })}
            </div>

            {typeof selectedChoice === "number" && (
              <div
                role="status"
                aria-live="polite"
                className="mt-4 rounded-xl border border-border bg-surface p-3.5 text-xs leading-relaxed text-text-muted"
              >
                <span className="font-semibold text-text">
                  {selectedChoice === question.correctIndex
                    ? "Correct: "
                    : "Not quite: "}
                </span>
                {question.explanation}
              </div>
            )}

            <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={quizIndex === 0}
                  onClick={() => setQuizIndex((i) => Math.max(0, i - 1))}
                  className="inline-flex min-h-[44px] items-center gap-1 rounded-xl border border-border bg-surface px-3.5 text-xs font-semibold text-text disabled:opacity-40"
                >
                  <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                  Previous
                </button>
                {quizIndex < DEMO_QUIZ_QUESTIONS.length - 1 ? (
                  <button
                    type="button"
                    onClick={() =>
                      setQuizIndex((i) =>
                        Math.min(DEMO_QUIZ_QUESTIONS.length - 1, i + 1)
                      )
                    }
                    className="inline-flex min-h-[44px] items-center gap-1 rounded-xl border border-border bg-surface px-3.5 text-xs font-semibold text-text"
                  >
                    Next question
                    <ChevronRight className="h-4 w-4" aria-hidden="true" />
                  </button>
                ) : (
                  answeredCount > 0 && (
                    <button
                      type="button"
                      onClick={resetQuiz}
                      className="inline-flex min-h-[44px] items-center gap-1 rounded-xl border border-border bg-surface px-3.5 text-xs font-semibold text-text"
                    >
                      Try quiz again
                    </button>
                  )
                )}
              </div>

              <Link
                href={isSignedIn ? "/dashboard" : "/register"}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-accent px-4 text-xs font-semibold text-accent-fg hover:opacity-95"
              >
                {isSignedIn ? "Open your subjects" : "Create free account"}
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
