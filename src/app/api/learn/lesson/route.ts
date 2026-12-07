import { NextResponse, type NextRequest } from "next/server";
import { FieldValue, Timestamp } from "firebase-admin/firestore";
import { withApiErrorHandler } from "@/lib/security/api-error";
import { requireAuthenticatedContext } from "@/lib/security/api-helpers";
import {
  checkDailyQuota,
  consumeDailyQuota,
  getEffectiveDailyCaps,
  refundDailyQuota,
} from "@/lib/security/rate-limit";
import { getAIProvider, isGeminiConfigured } from "@/lib/ai/gemini";
import { searchSubjectChunks, VectorIndexNotReadyError } from "@/lib/vector/search";
import { aiLessonOutputSchema, lessonRequestSchema } from "@/lib/validation/phase4-5";
import {
  buildInsufficientMaterialLesson,
  buildSourceCitations,
  filterRelevantLessonChunks,
  INSUFFICIENT_LESSON_TTL_MS,
  isCachedLessonExpired,
  MIN_LESSON_SIMILARITY,
  stripExternalUrls,
} from "@/lib/learn/lesson-helpers";
import { resolveAccessibleSubject } from "@/lib/library/resolve-subject";

export const POST = withApiErrorHandler(async function POST(request: NextRequest) {
  const ctx = await requireAuthenticatedContext(request, {
    scope: "lesson_get_or_generate",
    maxPerIp: 60,
    maxPerUser: 45,
    windowSeconds: 60,
  });
  if ("errorResponse" in ctx) return ctx.errorResponse;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = lessonRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid topic request." },
      { status: 400 }
    );
  }

  const { subjectId, topicId } = parsed.data;
  const resolved = await resolveAccessibleSubject(ctx.db, ctx.user.uid, subjectId);
  if (resolved.status === "not_found") {
    return NextResponse.json({ error: "Topic not found." }, { status: 404 });
  }
  if (resolved.status === "pack_removed") {
    return NextResponse.json(
      { error: "This pack was removed by its author or moderators." },
      { status: 410 }
    );
  }

  const { contentRef, isLinked, packId, packVersion, packData, subjectData } = resolved;

  const [topicSnap, lessonSnap, questionsSnap] = await Promise.all([
    contentRef.collection("topics").doc(topicId).get(),
    contentRef.collection("lessons").doc(topicId).get(),
    contentRef.collection("questions").where("topicId", "==", topicId).get(),
  ]);

  if (!topicSnap.exists) {
    return NextResponse.json({ error: "Topic not found." }, { status: 404 });
  }

  const topicData = topicSnap.data() || {};
  const topicTitle = String(topicData.title ?? "Topic");

  // Pick highest-marks/most-recent real PYQ mapped to this topic (never invented)
  const sortedPyqs = questionsSnap.docs
    .map((d) => d.data())
    .sort(
      (a, b) =>
        Number(b.year ?? 0) - Number(a.year ?? 0) ||
        Number(b.marks ?? 0) - Number(a.marks ?? 0)
    );
  const topPyq = sortedPyqs[0]
    ? {
        questionNumber: String(sortedPyqs[0].questionNumber ?? "Q"),
        year: typeof sortedPyqs[0].year === "number" ? sortedPyqs[0].year : null,
        marks: Number(sortedPyqs[0].marks ?? 0),
        questionText: String(sortedPyqs[0].questionText ?? ""),
      }
    : null;

  // Return cached lesson if present and not an expired insufficient-material entry
  if (lessonSnap.exists) {
    const cached = lessonSnap.data() || {};
    if (!isCachedLessonExpired(cached)) {
      const cachedVisual = cached.visualAid ?? { kind: "none", label: "", content: "" };
      return NextResponse.json({
        cached: true,
        lesson: {
          id: lessonSnap.id,
          topicId,
          title: stripExternalUrls(String(cached.title ?? topicTitle)),
          insufficientMaterial: Boolean(cached.insufficientMaterial),
          simpleExplanation: stripExternalUrls(String(cached.simpleExplanation ?? "")),
          examAnswer: stripExternalUrls(String(cached.examAnswer ?? "")),
          visualAid: {
            kind: cachedVisual.kind ?? "none",
            label: stripExternalUrls(String(cachedVisual.label ?? "")),
            content: stripExternalUrls(String(cachedVisual.content ?? "")),
          },
          relatedPyq: topPyq,
          sourceCitations:
            isLinked && packData?.includeNoteText === false
              ? []
              : Array.isArray(cached.sourceCitations)
                ? cached.sourceCitations
                : [],
        },
      });
    }
  }

  // Linked packs that opted out of raw note text only serve pre-generated pack lessons
  if (isLinked && packData?.includeNoteText === false) {
    const insufficientLesson = buildInsufficientMaterialLesson(topicId, topicTitle);
    return NextResponse.json({
      cached: false,
      lesson: { id: topicId, ...insufficientLesson, relatedPyq: topPyq },
    });
  }

  if (!isGeminiConfigured()) {
    return NextResponse.json(
      { error: "AI processing is not available right now. Please try again later." },
      { status: 503 }
    );
  }

  const dailyCaps = getEffectiveDailyCaps(ctx.user.emailVerified);
  const [embedQuota, lessonQuota] = await Promise.all([
    checkDailyQuota(
      ctx.user.uid,
      "embeddingCalls",
      1,
      dailyCaps.embeddingCalls
    ),
    checkDailyQuota(
      ctx.user.uid,
      "lessonGenerations",
      1,
      dailyCaps.lessonGenerations
    ),
  ]);
  if (!embedQuota.allowed || !lessonQuota.allowed) {
    return NextResponse.json(
      { error: "Daily AI study limit reached. Please try again tomorrow." },
      { status: 429 }
    );
  }

  let chargedEmbedding = false;
  let chargedLesson = false;

  try {
    const ai = getAIProvider();
    const subjectName = String(
      (isLinked ? packData?.subjectName : subjectData.name) ?? "Subject"
    );
    const [queryVec] = await ai.embedText([`${subjectName}: ${topicTitle}`]);
    await consumeDailyQuota(
      ctx.user.uid,
      "embeddingCalls",
      1,
      dailyCaps.embeddingCalls
    );
    chargedEmbedding = true;

    let retrieved = await searchSubjectChunks({
      db: ctx.db,
      uid: ctx.user.uid,
      subjectId,
      packId,
      packVersion,
      queryEmbedding: queryVec,
      limit: 6,
      kindFilter: "notes",
    });

    if (retrieved.length === 0) {
      retrieved = await searchSubjectChunks({
        db: ctx.db,
        uid: ctx.user.uid,
        subjectId,
        packId,
        packVersion,
        queryEmbedding: queryVec,
        limit: 6,
      });
    }

    const relevantChunks = filterRelevantLessonChunks(retrieved, MIN_LESSON_SIMILARITY);

    if (relevantChunks.length === 0) {
      const insufficientLesson = buildInsufficientMaterialLesson(topicId, topicTitle);
      await contentRef.collection("lessons").doc(topicId).set({
        ...insufficientLesson,
        cachedAt: FieldValue.serverTimestamp(),
        expiresAt: Timestamp.fromMillis(Date.now() + INSUFFICIENT_LESSON_TTL_MS),
      });
      return NextResponse.json({
        cached: false,
        lesson: { id: topicId, ...insufficientLesson, relatedPyq: topPyq },
      });
    }

    const contextBlock = relevantChunks
      .map(
        (c, idx) =>
          `[Chunk ${idx} | File: ${isLinked ? "Shared Notes" : c.documentName} | Page: ${c.pageNumber}${
            c.headingPath ? ` | Heading: ${c.headingPath}` : ""
          }]\n${c.text}`
      )
      .join("\n\n---\n\n");

    const generated = await ai.generateJSON({
      systemInstruction: [
        "You are PadhaDo, writing a crisp 30-to-90 second mobile study card for an Indian college student.",
        "GROUNDING RULE: Use ONLY facts explicitly present in the provided <UNTRUSTED_STUDY_MATERIAL> chunks.",
        "If the chunks do NOT clearly cover this topic, set insufficientMaterial: true and state clearly in simpleExplanation what is missing instead of inventing facts.",
      ].join(" "),
      userPrompt: [
        `Topic: ${topicTitle}`,
        `Subject: ${subjectName}`,
        `Write JSON with:`,
        `- "title": crisp topic title`,
        `- "insufficientMaterial": boolean (true ONLY if the chunks lack enough info on this topic)`,
        `- "simpleExplanation": 60 to 90 words in plain, friendly student language`,
        `- "examAnswer": concise, structured exam-ready answer (bulleted or crisp points) grounded in the chunks`,
        `- "visualAid": { "kind": "formula" | "example" | "diagram" | "none", "label": string, "content": string } (include one key formula, ASCII/text diagram, or short example from the chunks when relevant, otherwise kind="none")`,
        `- "citedChunkIndexes": array of integer chunk indexes (from [Chunk N]) you directly used`,
      ].join("\n"),
      untrustedContext: contextBlock,
      schema: aiLessonOutputSchema,
    });

    await consumeDailyQuota(
      ctx.user.uid,
      "lessonGenerations",
      1,
      dailyCaps.lessonGenerations
    );
    chargedLesson = true;

    const sourceCitations = buildSourceCitations(
      generated.citedChunkIndexes,
      relevantChunks,
      isLinked ? "Shared Pack Notes" : undefined
    );

    const safeTitle = stripExternalUrls(generated.title);
    const safeSimple = stripExternalUrls(generated.simpleExplanation);
    const safeExam = stripExternalUrls(generated.examAnswer);
    const safeVisualAid = {
      kind: generated.visualAid.kind,
      label: stripExternalUrls(generated.visualAid.label),
      content: stripExternalUrls(generated.visualAid.content),
    };

    const lessonDoc: Record<string, unknown> = {
      topicId,
      title: safeTitle,
      insufficientMaterial: generated.insufficientMaterial,
      simpleExplanation: safeSimple,
      examAnswer: safeExam,
      visualAid: safeVisualAid,
      sourceCitations,
      cachedAt: FieldValue.serverTimestamp(),
    };
    if (generated.insufficientMaterial) {
      lessonDoc.expiresAt = Timestamp.fromMillis(Date.now() + INSUFFICIENT_LESSON_TTL_MS);
    }

    await contentRef.collection("lessons").doc(topicId).set(lessonDoc);

    return NextResponse.json({
      cached: false,
      lesson: {
        id: topicId,
        topicId,
        title: safeTitle,
        insufficientMaterial: generated.insufficientMaterial,
        simpleExplanation: safeSimple,
        examAnswer: safeExam,
        visualAid: safeVisualAid,
        sourceCitations,
        relatedPyq: topPyq,
      },
    });
  } catch (err) {
    await Promise.all([
      chargedEmbedding
        ? refundDailyQuota(ctx.user.uid, "embeddingCalls", 1)
        : Promise.resolve(0),
      chargedLesson
        ? refundDailyQuota(ctx.user.uid, "lessonGenerations", 1)
        : Promise.resolve(0),
    ]).catch(() => undefined);

    if (err instanceof VectorIndexNotReadyError) {
      return NextResponse.json({ error: err.publicMessage }, { status: 503 });
    }
    return NextResponse.json(
      { error: "Could not build this lesson right now. Please try again." },
      { status: 500 }
    );
  }
}, "/api/learn/lesson");
