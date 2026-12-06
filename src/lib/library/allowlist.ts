import { sanitizePlainText } from "@/lib/security/sanitize";
import { stripExternalUrls } from "@/lib/learn/lesson-helpers";
import { LIBRARY_LIMITS } from "@/lib/validation/library";

export interface PublicPackDto {
  id: string;
  title: string;
  description: string;
  subjectName: string;
  university: string | null;
  branch: string;
  semester: string;
  license: string;
  includeNoteText: boolean;
  authorName: string | null;
  version: number;
  topicCount: number;
  chunkCount: number;
  questionCount: number;
  lessonCount: number;
  usersCount: number;
  visibilityStatus: "active" | "hidden_by_reports" | "taken_down" | "unpublished";
  takedownReason: string | null;
  publishedAt: string;
  updatedAt: string;
}

function serializeIso(val: unknown): string {
  if (val && typeof val === "object" && "toDate" in val) {
    return (val as { toDate: () => Date }).toDate().toISOString();
  }
  if (typeof val === "string") return val;
  return new Date(0).toISOString();
}

/**
 * Strictly maps a `publicPacks/{packId}` document using an explicit allowlist.
 * Never spreads the document and never exposes ownerUid, emails, original filenames,
 * progress, feedback, or usage fields.
 */
export function buildPublicPackMetadataDto(
  packId: string,
  raw: Record<string, unknown>
): PublicPackDto {
  return {
    id: packId,
    title: sanitizePlainText(String(raw.title ?? "Untitled Pack"), 120),
    description: sanitizePlainText(String(raw.description ?? ""), 800),
    subjectName: sanitizePlainText(String(raw.subjectName ?? "Subject"), 80),
    university: raw.university ? sanitizePlainText(String(raw.university), 120) : null,
    branch: sanitizePlainText(String(raw.branch ?? ""), 80),
    semester: sanitizePlainText(String(raw.semester ?? ""), 40),
    license: sanitizePlainText(String(raw.license ?? "CC-BY-NC-SA-4.0"), 40),
    includeNoteText: Boolean(raw.includeNoteText),
    authorName: raw.authorName ? sanitizePlainText(String(raw.authorName), 60) : null,
    version: Math.max(1, Number(raw.version ?? 1)),
    topicCount: Math.max(0, Number(raw.topicCount ?? 0)),
    chunkCount: Math.max(0, Number(raw.chunkCount ?? 0)),
    questionCount: Math.max(0, Number(raw.questionCount ?? 0)),
    lessonCount: Math.max(0, Number(raw.lessonCount ?? 0)),
    usersCount: Math.max(0, Number(raw.usersCount ?? 0)),
    visibilityStatus: (
      raw.visibilityStatus === "hidden_by_reports" ||
      raw.visibilityStatus === "taken_down" ||
      raw.visibilityStatus === "unpublished"
        ? raw.visibilityStatus
        : "active"
    ),
    takedownReason: raw.takedownReason
      ? sanitizePlainText(String(raw.takedownReason), 240)
      : null,
    publishedAt: serializeIso(raw.publishedAt),
    updatedAt: serializeIso(raw.updatedAt),
  };
}

export function pickPublicTopicSnapshot(raw: Record<string, unknown>) {
  return {
    parentId: typeof raw.parentId === "string" ? raw.parentId : null,
    level:
      raw.level === "unit" || raw.level === "chapter" || raw.level === "topic"
        ? raw.level
        : "topic",
    title: stripExternalUrls(sanitizePlainText(String(raw.title ?? "Topic"), 200)),
    sortOrder: Number(raw.sortOrder ?? 0),
    estimatedMinutes: Math.max(1, Math.min(30, Number(raw.estimatedMinutes ?? 3))),
    importanceScore: Number(raw.importanceScore ?? 0),
    frequency: Number(raw.frequency ?? 0),
    totalMarks: Number(raw.totalMarks ?? 0),
    yearsAppeared: Array.isArray(raw.yearsAppeared)
      ? raw.yearsAppeared.map(Number).filter(Number.isFinite)
      : [],
    recencyScore: Number(raw.recencyScore ?? 0),
  };
}

/**
 * Copies only chunk vector + study text, deliberately stripping private `documentId` and
 * original filename (`documentName`) so private filenames never appear in public snapshots.
 */
export function pickPublicChunkSnapshot(raw: Record<string, unknown>) {
  return {
    chunkIndex: Number(raw.chunkIndex ?? 0),
    documentKind: raw.documentKind === "pyq" ? "pyq" : "notes",
    pageNumber: Math.max(1, Number(raw.pageNumber ?? 1)),
    headingPath: raw.headingPath
      ? stripExternalUrls(sanitizePlainText(String(raw.headingPath), 140))
      : null,
    text: stripExternalUrls(sanitizePlainText(String(raw.text ?? ""), 8000)),
    tokenCount: Math.max(0, Number(raw.tokenCount ?? 0)),
    embedding: raw.embedding,
  };
}

export function pickPublicQuestionSnapshot(raw: Record<string, unknown>) {
  return {
    year: typeof raw.year === "number" ? raw.year : null,
    questionNumber: sanitizePlainText(String(raw.questionNumber ?? "Q"), 40),
    marks: Math.max(0, Number(raw.marks ?? 0)),
    questionText: stripExternalUrls(
      sanitizePlainText(String(raw.questionText ?? ""), 2000)
    ),
    topicId: typeof raw.topicId === "string" ? raw.topicId : null,
    confidence: Number(raw.confidence ?? 0),
  };
}

export function pickPublicLessonSnapshot(
  topicId: string,
  raw: Record<string, unknown>,
  includeNoteText = true
) {
  const visual = (raw.visualAid as Record<string, unknown> | undefined) ?? {};
  const rawCitations = Array.isArray(raw.sourceCitations) ? raw.sourceCitations : [];
  return {
    topicId,
    title: stripExternalUrls(sanitizePlainText(String(raw.title ?? "Lesson"), 180)),
    insufficientMaterial: Boolean(raw.insufficientMaterial),
    simpleExplanation: stripExternalUrls(
      sanitizePlainText(String(raw.simpleExplanation ?? ""), 2000)
    ),
    examAnswer: stripExternalUrls(sanitizePlainText(String(raw.examAnswer ?? ""), 2500)),
    visualAid: {
      kind:
        visual.kind === "formula" ||
        visual.kind === "example" ||
        visual.kind === "diagram" ||
        visual.kind === "none"
          ? visual.kind
          : "none",
      label: stripExternalUrls(sanitizePlainText(String(visual.label ?? ""), 120)),
      content: stripExternalUrls(sanitizePlainText(String(visual.content ?? ""), 1500)),
    },
    // When "Include my note text" is off, strip all verbatim note excerpts & citations
    sourceCitations: includeNoteText
      ? rawCitations.slice(0, 3).map((c) => {
          const cit = (c as Record<string, unknown>) || {};
          return {
            fileName: "Shared Pack Notes",
            pageNumber: Math.max(1, Number(cit.pageNumber ?? 1)),
            excerpt: stripExternalUrls(sanitizePlainText(String(cit.excerpt ?? ""), 140)),
          };
        })
      : [],
  };
}

/**
 * Rejects empty, oversized, or low-quality/spam content before publishing.
 */
export function validatePackContentQuality(params: {
  topics: Array<Record<string, unknown>>;
  chunks: Array<Record<string, unknown>>;
  questions: Array<Record<string, unknown>>;
  lessons: Array<Record<string, unknown>>;
  includeNoteText: boolean;
}): { ok: true } | { ok: false; reason: string } {
  const { topics, chunks, questions, lessons, includeNoteText } = params;

  if (topics.length === 0) {
    return { ok: false, reason: "Generate or add syllabus topics before publishing." };
  }
  if (topics.length > LIBRARY_LIMITS.MAX_TOPICS_PER_PACK) {
    return {
      ok: false,
      reason: `This subject exceeds the ${LIBRARY_LIMITS.MAX_TOPICS_PER_PACK}-topic limit for public packs.`,
    };
  }
  if (questions.length > LIBRARY_LIMITS.MAX_QUESTIONS_PER_PACK) {
    return {
      ok: false,
      reason: `This subject exceeds the ${LIBRARY_LIMITS.MAX_QUESTIONS_PER_PACK}-question limit for public packs.`,
    };
  }
  if (includeNoteText && chunks.length === 0) {
    return {
      ok: false,
      reason:
        "No study note text is processed yet. Turn off 'Include my note text' or finish uploading notes first.",
    };
  }
  if (includeNoteText && chunks.length > LIBRARY_LIMITS.MAX_CHUNKS_PER_PACK) {
    return {
      ok: false,
      reason: `This pack is too large (${chunks.length} sections). Keep shared packs under ${LIBRARY_LIMITS.MAX_CHUNKS_PER_PACK} sections or publish without raw note text.`,
    };
  }
  if (!includeNoteText && questions.length === 0 && lessons.length === 0 && topics.length < 2) {
    return {
      ok: false,
      reason:
        "Add at least a few topics, questions, or lessons before publishing a metadata-only pack.",
    };
  }

  const corpusParts = [
    ...topics.map((t) => String(t.title ?? "")),
    ...(includeNoteText ? chunks.map((c) => String(c.text ?? "")) : []),
    ...questions.map((q) => String(q.questionText ?? "")),
    ...lessons.map((l) => `${String(l.simpleExplanation ?? "")} ${String(l.examAnswer ?? "")}`),
  ];

  const joined = corpusParts.join("\n").trim();
  const totalBytes = Buffer.byteLength(joined, "utf8");
  if (totalBytes > LIBRARY_LIMITS.MAX_PACK_TEXT_BYTES) {
    return {
      ok: false,
      reason: "Pack text exceeds the 1.5 MB size limit for public sharing.",
    };
  }

  if (joined.length < LIBRARY_LIMITS.MIN_CONTENT_CHARS) {
    return {
      ok: false,
      reason: "Study content is too short to be useful as a shared pack.",
    };
  }

  const tokens = joined
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 2);
  const uniqueTokens = new Set(tokens);
  if (uniqueTokens.size < LIBRARY_LIMITS.MIN_UNIQUE_TOKENS) {
    return {
      ok: false,
      reason: "Pack text does not have enough distinct educational content to publish.",
    };
  }

  const lines = joined
    .split(/\r?\n/)
    .map((l) => l.trim().toLowerCase())
    .filter((l) => l.length > 0);
  if (lines.length >= 10) {
    const uniqueLines = new Set(lines);
    if (uniqueLines.size / lines.length < 0.35) {
      return {
        ok: false,
        reason: "Pack appears to contain excessive repeated text and cannot be published.",
      };
    }
  }

  return { ok: true };
}
