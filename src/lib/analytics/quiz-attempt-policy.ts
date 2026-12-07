import { advanceLeitnerBox } from "@/lib/analytics/leitner";

/**
 * Minimum cooldown (6 hours) before another correct quiz on the same topic
 * advances its Leitner box again, preventing rapid quiz-spam mastery inflation.
 */
export const QUIZ_LEITNER_COOLDOWN_MS = 6 * 60 * 60 * 1000;

function resolveMillis(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (value instanceof Date) return value.getTime();
  if (typeof value === "string") {
    const parsed = Date.parse(value);
    return Number.isNaN(parsed) ? null : parsed;
  }
  if (value && typeof value === "object") {
    const ts = value as { toMillis?: () => number; seconds?: number; _seconds?: number };
    if (typeof ts.toMillis === "function") return ts.toMillis();
    const secs = typeof ts.seconds === "number" ? ts.seconds : ts._seconds;
    if (typeof secs === "number" && Number.isFinite(secs)) return secs * 1000;
  }
  return null;
}

export interface QuizProgressUpdate {
  status: "known" | "needs_revision";
  leitnerBox: number;
  masteryPct: number;
  nextReviewAt: Date;
  creditApplied: boolean;
  cooldownActive: boolean;
}

/**
 * Computes the server-authoritative Leitner progression for a topic during a quiz attempt.
 * Honest incorrect answers always reset the topic to Box 1 for revision; positive
 * advancements are gated by a 6-hour per-topic cooldown across newly generated quizzes.
 */
export function computeTopicProgressOnQuizAttempt(params: {
  existingData: Record<string, unknown> | undefined;
  outcome: "correct" | "wrong";
  now?: Date;
}): QuizProgressUpdate {
  const { existingData, outcome, now = new Date() } = params;
  const curBox = Math.max(1, Math.min(5, Math.round(Number(existingData?.leitnerBox ?? 1) || 1)));
  const curMastery = Number(existingData?.masteryPct ?? 0);

  if (outcome === "wrong") {
    const reset = advanceLeitnerBox(curBox, "wrong", now);
    return {
      status: "needs_revision",
      leitnerBox: reset.leitnerBox,
      masteryPct: reset.masteryPct,
      nextReviewAt: reset.nextReviewAt,
      creditApplied: true,
      cooldownActive: false,
    };
  }

  const lastCreditMs = resolveMillis(existingData?.lastQuizCreditAt);
  const withinCooldown =
    lastCreditMs !== null && now.getTime() - lastCreditMs < QUIZ_LEITNER_COOLDOWN_MS;

  if (withinCooldown) {
    const existingNextMs = resolveMillis(existingData?.nextReviewAt);
    return {
      status: existingData?.status === "needs_revision" ? "needs_revision" : "known",
      leitnerBox: curBox,
      masteryPct: curMastery > 0 ? curMastery : 20,
      nextReviewAt:
        existingNextMs !== null ? new Date(existingNextMs) : new Date(now.getTime() + QUIZ_LEITNER_COOLDOWN_MS),
      creditApplied: false,
      cooldownActive: true,
    };
  }

  const next = advanceLeitnerBox(curBox, "correct", now);
  return {
    status: "known",
    leitnerBox: next.leitnerBox,
    masteryPct: next.masteryPct,
    nextReviewAt: next.nextReviewAt,
    creditApplied: true,
    cooldownActive: false,
  };
}
