import { NextResponse, type NextRequest } from "next/server";
import { withApiErrorHandler } from "@/lib/security/api-error";
import {
  isValidFirestoreId,
  requireAuthenticatedContext,
} from "@/lib/security/api-helpers";
import { scanPackContentForPii } from "@/lib/library/pii-scan";
import { LIBRARY_LIMITS } from "@/lib/validation/library";

export const GET = withApiErrorHandler(async function GET(request: NextRequest) {
  const ctx = await requireAuthenticatedContext(
    request,
    {
      scope: "library_preview",
      maxPerIp: 40,
      maxPerUser: 30,
      windowSeconds: 60,
    },
    { requireVerifiedEmail: true }
  );
  if ("errorResponse" in ctx) return ctx.errorResponse;

  const subjectId = request.nextUrl.searchParams.get("subjectId") || "";
  if (!isValidFirestoreId(subjectId)) {
    return NextResponse.json({ error: "Invalid subject." }, { status: 400 });
  }

  const subjectRef = ctx.db
    .collection("users")
    .doc(ctx.user.uid)
    .collection("subjects")
    .doc(subjectId);

  const subjectSnap = await subjectRef.get();
  if (!subjectSnap.exists) {
    return NextResponse.json({ error: "Subject not found." }, { status: 404 });
  }

  const sData = subjectSnap.data() || {};
  if (sData.sourceType === "linked") {
    return NextResponse.json(
      { error: "Linked library subjects cannot be re-published." },
      { status: 403 }
    );
  }

  const [topicsSnap, chunksSnap, questionsSnap, lessonsSnap] = await Promise.all([
    subjectRef.collection("topics").orderBy("sortOrder", "asc").get(),
    subjectRef.collection("chunks").where("documentKind", "==", "notes").get(),
    subjectRef.collection("questions").get(),
    subjectRef.collection("lessons").get(),
  ]);

  const leafTopicTitles = topicsSnap.docs
    .filter((d) => d.data().level === "topic")
    .slice(0, 10)
    .map((d) => String(d.data().title ?? "Topic"));

  const existingPackId =
    typeof sData.publishedPackId === "string" && sData.publishedPackId
      ? sData.publishedPackId
      : null;

  let existingPack: Record<string, unknown> | null = null;
  if (existingPackId) {
    const pSnap = await ctx.db.collection("publicPacks").doc(existingPackId).get();
    if (pSnap.exists && pSnap.data()?.visibilityStatus === "active") {
      const p = pSnap.data() || {};
      existingPack = {
        id: pSnap.id,
        title: String(p.title ?? ""),
        description: String(p.description ?? ""),
        subjectName: String(p.subjectName ?? sData.name ?? ""),
        university: p.university ? String(p.university) : "",
        branch: String(p.branch ?? ""),
        semester: String(p.semester ?? ""),
        license: String(p.license ?? "CC-BY-NC-SA-4.0"),
        includeNoteText: Boolean(p.includeNoteText ?? true),
        authorName: p.authorName ? String(p.authorName) : "",
        version: Number(p.version ?? 1),
      };
    }
  }

  const topicData = topicsSnap.docs.map((d) => d.data());
  const chunkData = chunksSnap.docs.map((d) => d.data());
  const questionData = questionsSnap.docs.map((d) => d.data());
  const lessonData = lessonsSnap.docs
    .filter((d) => !d.data()?.insufficientMaterial)
    .map((d) => d.data());

  const piiFindings = scanPackContentForPii({
    includeNoteText: true,
    topics: topicData,
    chunks: chunkData,
    questions: questionData,
    lessons: lessonData,
  });

  const piiFindingsWithoutNotes = scanPackContentForPii({
    includeNoteText: false,
    topics: topicData,
    chunks: [],
    questions: questionData,
    lessons: lessonData,
  });

  return NextResponse.json({
    preview: {
      subjectId,
      subjectName: String(sData.name ?? "Subject"),
      topicCount: topicsSnap.size,
      noteChunkCount: chunksSnap.size,
      pyqCount: questionsSnap.size,
      lessonCount: lessonsSnap.size,
      sampleTopicTitles: leafTopicTitles,
      limits: {
        maxTopics: LIBRARY_LIMITS.MAX_TOPICS_PER_PACK,
        maxChunks: LIBRARY_LIMITS.MAX_CHUNKS_PER_PACK,
        maxQuestions: LIBRARY_LIMITS.MAX_QUESTIONS_PER_PACK,
      },
      piiFindings,
      piiFindingsWithoutNotes,
      existingPack,
    },
  });
}, "/api/library/publish/preview");
