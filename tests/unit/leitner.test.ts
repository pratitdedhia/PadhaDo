import { describe, expect, it } from "vitest";
import { advanceLeitnerBox } from "@/lib/analytics/leitner";

describe("Leitner spaced repetition scheduler", () => {
  const now = new Date("2026-12-06T12:00:00Z");

  it("advances box and increases review interval on correct answers", () => {
    const b2 = advanceLeitnerBox(1, "correct", now);
    expect(b2.leitnerBox).toBe(2);
    expect(b2.masteryPct).toBe(40);
    expect(b2.nextReviewAt.getTime() - now.getTime()).toBe(24 * 60 * 60 * 1000);

    const b5 = advanceLeitnerBox(5, "correct", now);
    expect(b5.leitnerBox).toBe(5);
    expect(b5.masteryPct).toBe(100);
  });

  it("resets to box 1 with a short 6-hour interval when wrong or needing revision", () => {
    const reset = advanceLeitnerBox(4, "needs_revision", now);
    expect(reset.leitnerBox).toBe(1);
    expect(reset.masteryPct).toBe(15);
    expect(reset.nextReviewAt.getTime() - now.getTime()).toBe(6 * 60 * 60 * 1000);

    const wrong = advanceLeitnerBox(3, "wrong", now);
    expect(wrong.leitnerBox).toBe(1);
    expect(wrong.masteryPct).toBe(15);
  });
});
