import { describe, expect, it } from "vitest";
import { buildCramPlaylist } from "@/lib/analytics/cram-planner";
import type { TopicNode } from "@/lib/analytics/filters";

function makeTopic(
  id: string,
  importanceScore: number,
  estimatedMinutes: number,
  studyStatus: TopicNode["studyStatus"] = "unseen"
): TopicNode {
  return {
    id,
    parentId: "chap1",
    level: "topic",
    title: `Topic ${id}`,
    sortOrder: 1,
    estimatedMinutes,
    importanceScore,
    frequency: 1,
    totalMarks: 10,
    yearsAppeared: [2024],
    recencyScore: 1,
    studyStatus,
    masteryPct: studyStatus === "known" ? 100 : 0,
  };
}

describe("Night-Before-Exam playlist planner", () => {
  it("packs highest-importance topics within the time budget and lists excluded topics", () => {
    const topics = [
      makeTopic("low", 2, 20),
      makeTopic("high", 30, 25),
      makeTopic("mid", 15, 20),
      makeTopic("knownHigh", 30, 20, "known"),
    ];

    // 1 hour = 60 min budget -> high (25m) + knownHigh (20m) or mid (20m) = 45m, low excluded
    const plan = buildCramPlaylist(topics, 1);
    expect(plan.totalMinutesBudget).toBe(60);
    expect(plan.usedMinutes).toBeLessThanOrEqual(60);
    expect(plan.included[0].id).toBe("high");
    expect(plan.excluded.some((t) => t.id === "low")).toBe(true);
  });
});
