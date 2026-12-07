import { stripExternalUrls } from "@/lib/learn/lesson-helpers";
import type { RetrievedChunk } from "@/lib/vector/search";

export const UNGROUNDED_SOURCE_LABEL = "Not matched to uploaded notes";

export interface TrustedQuizSource {
  sourceIndex: number;
  sourceLabel: string;
  sourceDocumentId: string | null;
  sourcePageNumber: number | null;
  contextLine: string;
}

export interface GroundedQuizQuestion {
  topicId: string;
  prompt: string;
  options: string[];
  correctIndex: number;
  explanation: string;
  sourceLabel: string;
  isGrounded: boolean;
  sourceDocumentId: string | null;
  sourcePageNumber: number | null;
}

/**
 * Builds verified quiz citation sources from retrieved chunks belonging exclusively
 * to the authenticated user's subject (or linked Public Library pack).
 * For owned subjects, filters out any chunk whose documentId cannot be verified
 * inside the subject's documents collection.
 */
export function buildTrustedChunkQuizSources(params: {
  chunks: RetrievedChunk[];
  verifiedDocNamesById?: Map<string, string>;
  isLinked: boolean;
}): TrustedQuizSource[] {
  const { chunks, verifiedDocNamesById, isLinked } = params;
  const trusted: TrustedQuizSource[] = [];

  for (const chunk of chunks) {
    if (!isLinked && verifiedDocNamesById) {
      if (!chunk.documentId || !verifiedDocNamesById.has(chunk.documentId)) {
        continue;
      }
    }

    const docLabel = isLinked
      ? "Shared Notes"
      : verifiedDocNamesById?.get(chunk.documentId) || chunk.documentName;
    const pageNum = Math.max(1, Math.round(Number(chunk.pageNumber) || 1));
    const sourceIndex = trusted.length;

    trusted.push({
      sourceIndex,
      sourceLabel: isLinked ? `Shared Notes, p. ${pageNum}` : `${docLabel}, p. ${pageNum}`,
      sourceDocumentId: isLinked ? null : chunk.documentId,
      sourcePageNumber: pageNum,
      contextLine: `[Chunk ${sourceIndex} | File: ${docLabel} | p.${pageNum}]\n${chunk.text.slice(0, 600)}`,
    });
  }

  return trusted;
}

export function buildTrustedLessonQuizSources(
  lessons: Array<{ title: string; simpleExplanation: string; examAnswer: string }>
): TrustedQuizSource[] {
  return lessons.map((lesson, idx) => {
    const safeTitle = stripExternalUrls(lesson.title || "Lesson");
    return {
      sourceIndex: idx,
      sourceLabel: `Lesson summary: ${safeTitle}`,
      sourceDocumentId: null,
      sourcePageNumber: null,
      contextLine: `[Chunk ${idx} | Topic: ${safeTitle}]\n${lesson.simpleExplanation}\n${lesson.examAnswer}`,
    };
  });
}

/**
 * Grounds AI-generated quiz questions strictly against server-verified `trustedSources`.
 * Never trusts model-supplied filename strings (`sourceLabel`); binds citations only via
 * valid integer `citedChunkIndex` references.
 */
export function groundGeneratedQuizQuestions(params: {
  generatedQuestions: Array<{
    topicId: string;
    prompt: string;
    options: string[];
    correctIndex: number;
    explanation: string;
    citedChunkIndex?: number;
  }>;
  trustedSources: TrustedQuizSource[];
  validTopicIds: Set<string>;
  fallbackTopicId: string;
}): GroundedQuizQuestion[] {
  const { generatedQuestions, trustedSources, validTopicIds, fallbackTopicId } = params;

  const mapped: GroundedQuizQuestion[] = generatedQuestions.map((q) => {
    const idx =
      typeof q.citedChunkIndex === "number" && Number.isInteger(q.citedChunkIndex)
        ? q.citedChunkIndex
        : -1;
    const matched = idx >= 0 && idx < trustedSources.length ? trustedSources[idx] : null;

    return {
      topicId: validTopicIds.has(q.topicId) ? q.topicId : fallbackTopicId,
      prompt: stripExternalUrls(q.prompt),
      options: q.options.map((opt) => stripExternalUrls(opt)),
      correctIndex: q.correctIndex,
      explanation: stripExternalUrls(q.explanation),
      sourceLabel: matched ? matched.sourceLabel : UNGROUNDED_SOURCE_LABEL,
      isGrounded: Boolean(matched),
      sourceDocumentId: matched ? matched.sourceDocumentId : null,
      sourcePageNumber: matched ? matched.sourcePageNumber : null,
    };
  });

  // Drop ungrounded questions whenever at least 3 verified grounded questions remain
  const groundedOnly = mapped.filter((q) => q.isGrounded);
  if (groundedOnly.length >= 3) {
    return groundedOnly;
  }
  return mapped;
}
