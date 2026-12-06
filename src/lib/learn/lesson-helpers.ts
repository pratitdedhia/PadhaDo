import type { RetrievedChunk } from "@/lib/vector/search";

/**
 * Minimum cosine similarity required before passing chunks to lesson generation.
 * Chunks below this score are too off-topic to ground an accurate lesson.
 */
export const MIN_LESSON_SIMILARITY = 0.35;

/**
 * Short cache TTL (10 minutes) for insufficient-material lessons so newly
 * uploaded notes or short cooldowns do not leave stale warnings stuck.
 */
export const INSUFFICIENT_LESSON_TTL_MS = 10 * 60 * 1000;

export interface LessonSourceCitation {
  fileName: string;
  pageNumber: number;
  excerpt: string;
}

function resolveMillis(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (value instanceof Date) return value.getTime();
  if (typeof value === "string") {
    const parsed = Date.parse(value);
    return Number.isNaN(parsed) ? null : parsed;
  }
  if (value && typeof value === "object") {
    const maybeTs = value as { toMillis?: () => number; seconds?: number; _seconds?: number };
    if (typeof maybeTs.toMillis === "function") {
      return maybeTs.toMillis();
    }
    const secs = typeof maybeTs.seconds === "number" ? maybeTs.seconds : maybeTs._seconds;
    if (typeof secs === "number" && Number.isFinite(secs)) {
      return secs * 1000;
    }
  }
  return null;
}

/**
 * Returns true when a cached lesson is an expired insufficient-material entry.
 * Normal lessons remain cached until notes change; insufficient-material lessons
 * without an expiresAt or whose expiresAt has passed are bypassed.
 */
export function isCachedLessonExpired(
  cached: Record<string, unknown>,
  nowMs = Date.now()
): boolean {
  if (!cached.insufficientMaterial) {
    return false;
  }
  const expiresAtMs = resolveMillis(cached.expiresAt);
  if (expiresAtMs === null) {
    return true;
  }
  return expiresAtMs <= nowMs;
}

/**
 * Filters retrieved chunks to those meeting the minimum similarity threshold.
 */
export function filterRelevantLessonChunks(
  chunks: RetrievedChunk[],
  minSimilarity = MIN_LESSON_SIMILARITY
): RetrievedChunk[] {
  return chunks.filter(
    (chunk) => typeof chunk.similarity === "number" && chunk.similarity >= minSimilarity
  );
}

/**
 * Builds the fallback insufficient-material lesson without invoking generative AI.
 */
export function buildInsufficientMaterialLesson(topicId: string, topicTitle: string) {
  return {
    topicId,
    title: topicTitle,
    insufficientMaterial: true,
    simpleExplanation:
      "Your uploaded files do not have enough material on this topic yet. Upload relevant lecture notes for this chapter and try again.",
    examAnswer:
      "Not enough information in your uploaded study material to write a grounded exam answer.",
    visualAid: { kind: "none" as const, label: "", content: "" },
    sourceCitations: [] as LessonSourceCitation[],
  };
}

/**
 * Strips external HTTP(S) or www URLs from generated lesson text so untrusted
 * source material cannot inject clickable or phishing links into lesson cards.
 */
export function stripExternalUrls(text: string): string {
  return text
    .replace(/https?:\/\/[^\s<>)\]]+/gi, "[link removed]")
    .replace(/\bwww\.[a-z0-9-]+(?:\.[a-z0-9-]+)+[^\s<>)\]]*/gi, "[link removed]");
}

/**
 * Resolves verified chunk citations returned by the AI model.
 * Never falls back to chunk 0 when the model cited nothing.
 */
export function buildSourceCitations(
  citedChunkIndexes: number[],
  retrieved: RetrievedChunk[],
  fallbackSourceLabel?: string
): LessonSourceCitation[] {
  const validIndexes = citedChunkIndexes.filter(
    (idx) => Number.isInteger(idx) && idx >= 0 && idx < retrieved.length
  );
  const uniqueCited = Array.from(new Set(validIndexes)).slice(0, 3);
  return uniqueCited.map((idx) => ({
    fileName: fallbackSourceLabel || retrieved[idx].documentName,
    pageNumber: retrieved[idx].pageNumber,
    excerpt: stripExternalUrls(retrieved[idx].text.slice(0, 140)),
  }));
}
