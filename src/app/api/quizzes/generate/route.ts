import { NextResponse, type NextRequest } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { withApiErrorHandler } from "@/lib/security/api-error";
import { requireAuthenticatedContext } from "@/lib/security/api-helpers";
import {
  commitQuotaReservation,
  getEffectiveDailyCaps,
  quotaExceededResponse,
  refundQuotaReservation,
  reserveMultipleDailyQuotas,
} from "@/lib/security/rate-limit";
import { getAIProvider, isGeminiConfigured } from "@/lib/ai/gemini";
import { searchSubjectChunks, VectorIndexNotReadyError } from "@/lib/vector/search";
import { aiQuizOutputSchema, quizGenerateSchema } from "@/lib/validation/phase4-5";
import { resolveAccessibleSubject } from "@/lib/library/resolve-subject";
import {
  buildTrustedChunkQuizSources,
  buildTrustedLessonQuizSources,
  groundGeneratedQuizQuestions,
  type TrustedQuizSource,
} from "@/lib/learn/quiz-grounding";

export const POST = withApiErrorHandler(async function POST(request: NextRequest) {
  const ctx = await requireAuthenticatedContext(request, {
    scope: "quiz_generate",
    maxPerIp: 25,
    maxPerUser: 20,
    windowSeconds: 60,
  });
  if ("errorResponse" in ctx) return ctx.errorResponse;

  if (!isGeminiConfigured()) {
    return NextResponse.json(
      { error: "AI processing is not available right now." },
      { status: 503 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = quizGenerateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid quiz request." },
      { status: 400 }
    );
  }

  const { subjectId, topicIds } = parsed.data;
  const resolved = await resolveAccessibleSubject(ctx.db, ctx.user.uid, subjectId);
  if (resolved.status === "not_found") {
    return NextResponse.json({ error: "Subject not found." }, { status: 404 });
  }
  if (resolved.status === "pack_removed") {
    return NextResponse.json(
      { error: "This pack was removed by its author or moderators." },
      { status: 410 }
    );
  }

  const { subjectRef, contentRef, isLinked, packData } = resolved;

  const topicDocs = await Promise.all(
    topicIds.map((id) => contentRef.collection("topics").doc(id).get())
  );
  const validTopics = topicDocs
    .filter((d) => d.exists)
    .map((d) => ({ id: d.id, title: String(d.data()?.title ?? "Topic") }));

  if (validTopics.length === 0) {
    return NextResponse.json({ error: "No topics found for quiz." }, { status: 404 });
  }

  const idempotencyKey =
    request.headers.get("x-idempotency-key") ||
    request.headers.get("idempotency-key") ||
    undefined;

  const dailyCaps = getEffectiveDailyCaps(ctx.user.emailVerified);
  const needsEmbedding = !(isLinked && packData?.includeNoteText === false);
  const reserved = await reserveMultipleDailyQuotas(
    ctx.user.uid,
    needsEmbedding
      ? [
          { kind: "embeddingCalls", amount: 1, limit: dailyCaps.embeddingCalls },
          { kind: "lessonGenerations", amount: 1, limit: dailyCaps.lessonGenerations },
        ]
      : [{ kind: "lessonGenerations", amount: 1, limit: dailyCaps.lessonGenerations }],
    { idempotencyKey }
  );
  const embedReservation = needsEmbedding ? reserved[0] : null;
  const lessonReservation = needsEmbedding ? reserved[1] : reserved[0];

  if (
    (embedReservation && !embedReservation.allowed) ||
    !lessonReservation.allowed
  ) {
    return quotaExceededResponse(
      "Daily AI study limit reached. Limits reset at 00:00 UTC."
    );
  }

  try {
    const ai = getAIProvider();
    let trustedSources: TrustedQuizSource[] = [];

    if (isLinked && packData?.includeNoteText === false) {
      const lessonSnaps = await Promise.all(
        validTopics.map((t) => contentRef.collection("lessons").doc(t.id).get())
      );
      trustedSources = buildTrustedLessonQuizSources(
        lessonSnaps
          .filter((s) => s.exists)
          .map((s) => {
            const d = s.data() || {};
            return {
              title: String(d.title ?? ""),
              simpleExplanation: String(d.simpleExplanation ?? ""),
              examAnswer: String(d.examAnswer ?? ""),
            };
          })
      );
    } else {
      const queryText = validTopics.map((t) => t.title).join(", ");
      const [qVec] = await ai.embedText([queryText]);

      const [chunks, docsSnap] = await Promise.all([
        searchSubjectChunks({
          db: ctx.db,
          uid: ctx.user.uid,
          subjectId,
          packId: resolved.packId,
          packVersion: resolved.packVersion,
          queryEmbedding: qVec,
          limit: 6,
        }),
        isLinked ? Promise.resolve(null) : subjectRef.collection("documents").get(),
      ]);

      const verifiedDocNamesById = docsSnap
        ? new Map(
            docsSnap.docs.map((d) => [
              d.id,
              String(d.data().originalName ?? "Uploaded Notes"),
            ])
          )
        : undefined;

      trustedSources = buildTrustedChunkQuizSources({
        chunks,
        verifiedDocNamesById,
        isLinked,
      });
    }

    const contextText = trustedSources
      .map((s) => s.contextLine)
      .join("\n\n---\n\n");

    if (!contextText) {
      await refundQuotaReservation(lessonReservation).catch(() => undefined);
      await commitQuotaReservation(embedReservation).catch(() => undefined);
      return NextResponse.json(
        { error: "Not enough processed study material to generate a quiz yet." },
        { status: 400 }
      );
    }

    const topicCatalog = validTopics.map((t) => `${t.id}: ${t.title}`).join("\n");

    const generated = await ai.generateJSON({
      systemInstruction:
        "You create a quick 3-to-5 question multiple-choice quiz based ONLY on the provided <UNTRUSTED_STUDY_MATERIAL> chunks. Never invent outside facts.",
      userPrompt: [
        `Topics covered:\n${topicCatalog}`,
        `Generate 3 to 5 crisp MCQs to test recall.`,
        `For each question, set "citedChunkIndex" to the integer chunk index from [Chunk N] that supports the answer (or -1 if none).`,
        `Return JSON: { "questions": [ { "topicId": string (from list), "prompt": string, "options": [4 short strings], "correctIndex": 0..3, "explanation": string, "citedChunkIndex": number } ] }`,
      ].join("\n"),
      untrustedContext: contextText,
      schema: aiQuizOutputSchema,
    });

    const validSet = new Set(validTopics.map((t) => t.id));
    const normalizedQuestions = groundGeneratedQuizQuestions({
      generatedQuestions: generated.questions,
      trustedSources,
      validTopicIds: validSet,
      fallbackTopicId: validTopics[0].id,
    });

    const quizRef = subjectRef.collection("quizzes").doc();
    await quizRef.set({
      topicIds: validTopics.map((t) => t.id),
      questions: normalizedQuestions,
      createdAt: FieldValue.serverTimestamp(),
    });

    await Promise.all([
      commitQuotaReservation(embedReservation),
      commitQuotaReservation(lessonReservation),
    ]);

    return NextResponse.json({
      quiz: {
        id: quizRef.id,
        topicIds: validTopics.map((t) => t.id),
        questions: normalizedQuestions.map((q) => ({
          topicId: q.topicId,
          prompt: q.prompt,
          options: q.options,
          sourceLabel: q.sourceLabel,
          isGrounded: q.isGrounded,
        })),
      },
    });
  } catch (err) {
    await Promise.all([
      refundQuotaReservation(embedReservation),
      refundQuotaReservation(lessonReservation),
    ]).catch(() => undefined);

    if (err instanceof VectorIndexNotReadyError) {
      return NextResponse.json({ error: err.publicMessage }, { status: 503 });
    }
    return NextResponse.json(
      { error: "Could not build a quiz right now. Please try again." },
      { status: 500 }
    );
  }
}, "/api/quizzes/generate");
