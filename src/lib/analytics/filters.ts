export type MarksBand = "all" | "1-4" | "5-8" | "9+";
export type ImportanceBand = "all" | "high" | "medium" | "low";
export type SortMode = "importance" | "most_repeated" | "marks";

export interface TopicFilterState {
  unit: string;
  chapter: string;
  topic: string;
  year: string;
  marks: MarksBand;
  importance: ImportanceBand;
  notStudied: boolean;
  sort: SortMode;
}

export const DEFAULT_TOPIC_FILTERS: TopicFilterState = {
  unit: "",
  chapter: "",
  topic: "",
  year: "",
  marks: "all",
  importance: "all",
  notStudied: false,
  sort: "importance",
};

export function parseTopicFilters(params: URLSearchParams): TopicFilterState {
  const marksRaw = params.get("marks");
  const impRaw = params.get("importance");
  const sortRaw = params.get("sort");

  return {
    unit: params.get("unit") || "",
    chapter: params.get("chapter") || "",
    topic: params.get("topic") || "",
    year: params.get("year") || "",
    marks:
      marksRaw === "1-4" || marksRaw === "5-8" || marksRaw === "9+"
        ? marksRaw
        : "all",
    importance:
      impRaw === "high" || impRaw === "medium" || impRaw === "low"
        ? impRaw
        : "all",
    notStudied: params.get("notStudied") === "1",
    sort:
      sortRaw === "most_repeated" || sortRaw === "marks"
        ? sortRaw
        : "importance",
  };
}

export function serializeTopicFilters(filters: TopicFilterState): string {
  const sp = new URLSearchParams();
  if (filters.unit) sp.set("unit", filters.unit);
  if (filters.chapter) sp.set("chapter", filters.chapter);
  if (filters.topic) sp.set("topic", filters.topic);
  if (filters.year) sp.set("year", filters.year);
  if (filters.marks !== "all") sp.set("marks", filters.marks);
  if (filters.importance !== "all") sp.set("importance", filters.importance);
  if (filters.notStudied) sp.set("notStudied", "1");
  if (filters.sort !== "importance") sp.set("sort", filters.sort);
  return sp.toString();
}

export interface TopicNode {
  id: string;
  parentId: string | null;
  level: "unit" | "chapter" | "topic";
  title: string;
  sortOrder: number;
  estimatedMinutes: number;
  importanceScore: number;
  frequency: number;
  totalMarks: number;
  yearsAppeared: number[];
  recencyScore: number;
  studyStatus: "unseen" | "known" | "needs_revision";
  masteryPct: number;
  liked?: boolean;
  saved?: boolean;
  leitnerBox?: number;
  nextReviewAt?: string | null;
}

export interface QuestionItem {
  id: string;
  paperId: string;
  year: number | null;
  questionNumber: string;
  marks: number;
  questionText: string;
  topicId: string | null;
  confidence: number;
  isUserVerified: boolean;
}

export function classifyImportance(
  score: number,
  maxScore: number
): "high" | "medium" | "low" {
  if (score <= 0 || maxScore <= 0) return "low";
  const ratio = score / maxScore;
  if (ratio >= 0.6) return "high";
  if (ratio >= 0.25) return "medium";
  return "low";
}

function matchesMarksBand(marks: number, band: MarksBand): boolean {
  if (band === "all") return true;
  if (band === "1-4") return marks >= 1 && marks <= 4;
  if (band === "5-8") return marks >= 5 && marks <= 8;
  if (band === "9+") return marks >= 9;
  return true;
}

export function filterAndSortLeafTopics(params: {
  allTopics: TopicNode[];
  questions: QuestionItem[];
  filters: TopicFilterState;
}): TopicNode[] {
  const { allTopics, questions, filters } = params;
  const byId = new Map(allTopics.map((t) => [t.id, t]));
  const leafTopics = allTopics.filter((t) => t.level === "topic");
  const maxScore = Math.max(0, ...leafTopics.map((t) => t.importanceScore));

  const yearNum = filters.year ? Number(filters.year) : null;

  const filtered = leafTopics.filter((topic) => {
    if (filters.topic && topic.id !== filters.topic) return false;

    const chapter = topic.parentId ? byId.get(topic.parentId) : undefined;
    const unit = chapter?.parentId ? byId.get(chapter.parentId) : undefined;

    if (filters.chapter && chapter?.id !== filters.chapter) return false;
    if (filters.unit && unit?.id !== filters.unit) return false;

    if (filters.notStudied && topic.studyStatus !== "unseen") return false;

    if (filters.importance !== "all") {
      const band = classifyImportance(topic.importanceScore, maxScore);
      if (band !== filters.importance) return false;
    }

    if (yearNum) {
      const hasYear =
        topic.yearsAppeared.includes(yearNum) ||
        questions.some((q) => q.topicId === topic.id && q.year === yearNum);
      if (!hasYear) return false;
    }

    if (filters.marks !== "all") {
      const topicQuestions = questions.filter((q) => q.topicId === topic.id);
      const matchesAny = topicQuestions.some((q) =>
        matchesMarksBand(q.marks, filters.marks)
      );
      if (!matchesAny) return false;
    }

    return true;
  });

  return filtered.sort((a, b) => {
    if (filters.sort === "most_repeated") {
      return b.frequency - a.frequency || b.importanceScore - a.importanceScore;
    }
    if (filters.sort === "marks") {
      return b.totalMarks - a.totalMarks || b.importanceScore - a.importanceScore;
    }
    return b.importanceScore - a.importanceScore || b.frequency - a.frequency;
  });
}
