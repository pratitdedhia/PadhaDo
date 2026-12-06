export interface LeitnerState {
  leitnerBox: number; // 1..5
  masteryPct: number; // 0..100
  nextReviewAt: Date;
}

const BOX_INTERVAL_HOURS: Record<number, number> = {
  1: 6, // Weak topics return in 6 hours
  2: 24, // 1 day
  3: 72, // 3 days
  4: 168, // 7 days
  5: 360, // 15 days
};

const MASTERY_BY_BOX: Record<number, number> = {
  1: 20,
  2: 40,
  3: 65,
  4: 85,
  5: 100,
};

/**
 * Updates a topic's Leitner spaced-repetition box, mastery %, and next review timestamp.
 */
export function advanceLeitnerBox(
  currentBox: number,
  outcome: "correct" | "known" | "wrong" | "needs_revision",
  now = new Date()
): LeitnerState {
  const clampedCurrent = Math.max(1, Math.min(5, Math.round(currentBox || 1)));
  let nextBox: number;

  if (outcome === "wrong" || outcome === "needs_revision") {
    nextBox = 1;
  } else if (outcome === "known") {
    nextBox = Math.min(5, Math.max(3, clampedCurrent + 1));
  } else {
    nextBox = Math.min(5, clampedCurrent + 1);
  }

  const hours = BOX_INTERVAL_HOURS[nextBox] ?? 24;
  const nextReviewAt = new Date(now.getTime() + hours * 60 * 60 * 1000);
  const masteryPct =
    outcome === "needs_revision" || outcome === "wrong"
      ? 15
      : (MASTERY_BY_BOX[nextBox] ?? 40);

  return {
    leitnerBox: nextBox,
    masteryPct,
    nextReviewAt,
  };
}
