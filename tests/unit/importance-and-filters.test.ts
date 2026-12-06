import { describe, expect, it } from "vitest";
import {
  computeRecencyWeight,
  computeTopicMetrics,
} from "@/lib/analytics/importance";
import {
  DEFAULT_TOPIC_FILTERS,
  filterAndSortLeafTopics,
  parseTopicFilters,
  serializeTopicFilters,
  type QuestionItem,
  type TopicNode,
} from "@/lib/analytics/filters";

describe("PYQ importance scoring", () => {
  it("computes frequency × marksWeight × recencyWeight accurately", () => {
    const metrics = computeTopicMetrics(
      [
        { id: "q1", topicId: "t1", marks: 10, year: 2024 },
        { id: "q2", topicId: "t1", marks: 10, year: 2022 },
      ],
      2025
    );

    // frequency=2, avgMarks=10, mostRecent=2024 (age=1 => recency 0.92) => 2 * 10 * 0.92 = 18.4
    expect(metrics.frequency).toBe(2);
    expect(metrics.totalMarks).toBe(20);
    expect(metrics.yearsAppeared).toEqual([2024, 2022]);
    expect(metrics.recencyScore).toBe(0.92);
    expect(metrics.importanceScore).toBe(18.4);
  });

  it("uses minimum marksWeight=1 when paper marks are omitted", () => {
    const metrics = computeTopicMetrics(
      [{ id: "q1", topicId: "t1", marks: 0, year: null }],
      2025
    );
    expect(computeRecencyWeight(null, 2025)).toBe(0.75);
    expect(metrics.importanceScore).toBe(0.75);
  });
});

describe("URL filter serialization & combinable topic filtering", () => {
  const topics: TopicNode[] = [
    {
      id: "u1",
      parentId: null,
      level: "unit",
      title: "Unit 1",
      sortOrder: 1,
      estimatedMinutes: 5,
      importanceScore: 0,
      frequency: 0,
      totalMarks: 0,
      yearsAppeared: [],
      recencyScore: 0,
      studyStatus: "unseen",
      masteryPct: 0,
    },
    {
      id: "c1",
      parentId: "u1",
      level: "chapter",
      title: "Normalisation",
      sortOrder: 2,
      estimatedMinutes: 4,
      importanceScore: 0,
      frequency: 0,
      totalMarks: 0,
      yearsAppeared: [],
      recencyScore: 0,
      studyStatus: "unseen",
      masteryPct: 0,
    },
    {
      id: "t1",
      parentId: "c1",
      level: "topic",
      title: "BCNF",
      sortOrder: 3,
      estimatedMinutes: 3,
      importanceScore: 20,
      frequency: 2,
      totalMarks: 20,
      yearsAppeared: [2024, 2023],
      recencyScore: 1,
      studyStatus: "unseen",
      masteryPct: 0,
    },
    {
      id: "t2",
      parentId: "c1",
      level: "topic",
      title: "1NF",
      sortOrder: 4,
      estimatedMinutes: 2,
      importanceScore: 3,
      frequency: 3,
      totalMarks: 6,
      yearsAppeared: [2021],
      recencyScore: 0.68,
      studyStatus: "known",
      masteryPct: 100,
    },
  ];

  const questions: QuestionItem[] = [
    {
      id: "q1",
      paperId: "p1",
      year: 2024,
      questionNumber: "Q1a",
      marks: 10,
      questionText: "Explain BCNF.",
      topicId: "t1",
      confidence: 0.9,
      isUserVerified: false,
    },
    {
      id: "q2",
      paperId: "p2",
      year: 2021,
      questionNumber: "Q2",
      marks: 2,
      questionText: "Define 1NF.",
      topicId: "t2",
      confidence: 0.9,
      isUserVerified: false,
    },
  ];

  it("round-trips filters cleanly through URLSearchParams", () => {
    const state = {
      ...DEFAULT_TOPIC_FILTERS,
      unit: "u1",
      year: "2024",
      marks: "9+" as const,
      notStudied: true,
      sort: "most_repeated" as const,
    };
    const qs = serializeTopicFilters(state);
    const parsed = parseTopicFilters(new URLSearchParams(qs));
    expect(parsed).toEqual(state);
  });

  it("filters by year, marks band, notStudied, and sorts by most repeated", () => {
    const filtered = filterAndSortLeafTopics({
      allTopics: topics,
      questions,
      filters: {
        ...DEFAULT_TOPIC_FILTERS,
        unit: "u1",
        year: "2024",
        marks: "9+",
        notStudied: true,
      },
    });
    expect(filtered.map((t) => t.id)).toEqual(["t1"]);

    const sortedByRepeat = filterAndSortLeafTopics({
      allTopics: topics,
      questions,
      filters: { ...DEFAULT_TOPIC_FILTERS, sort: "most_repeated" },
    });
    expect(sortedByRepeat.map((t) => t.id)).toEqual(["t2", "t1"]);
  });
});
