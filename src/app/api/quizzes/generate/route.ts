import { NextResponse, type NextRequest } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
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
import { aiQuizOutputSchema, quizGenerateSchema } from "@/lib/validation/phase4-5";
import { resolveAccessibleSubject } from "@/lib/library/resolve-subject";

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
  let chargedGeneration = false;

  try {
    const ai = getAIProvider();
    let contextText = "";

    if (isLinked && packData?.includeNoteText === false) {
      const lessonSnaps = await Promise.all(
        validTopics.map((t) => contentRef.collection("lessons").doc(t.id).get())
      );
      contextText = lessonSnaps
        .filter((s) => s.exists)
        .map((s) => {
          const d = s.data() || {};
          return `[Topic: ${String(d.title ?? "")}]\n${String(d.simpleExplanation ?? "")}\n${String(d.examAnswer ?? "")}`;
        })
        .join("\n\n---\n\n");
    } else {
      const queryText = validTopics.map((t) => t.title).join(", ");
      const [qVec] = await ai.embedText([queryText]);
      await consumeDailyQuota(
        ctx.user.uid,
        "embeddingCalls",
        1,
        dailyCaps.embeddingCalls
      );
      chargedEmbedding = true;

      const chunks = await searchSubjectChunks({
        db: ctx.db,
        uid: ctx.user.uid,
        subjectId,
        packId: resolved.packId,
        packVersion: resolved.packVersion,
        queryEmbedding: qVec,
        limit: 6,
      });

      contextText = chunks
        .map(
          (c) =>
            `[Source: ${isLinked ? "Shared Notes" : c.documentName}, p.${c.pageNumber}]\n${c.text.slice(0, 600)}`
        )
        .join("\n\n---\n\n");
    }

    if (!contextText) {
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
        `Return JSON: { "questions": [ { "topicId": string (from list), "prompt": string, "options": [4 short strings], "correctIndex": 0..3, "explanation": string, "sourceLabel": "filename, p. N" } ] }`,
      ].join("\n"),
      untrustedContext: contextText,
      schema: aiQuizOutputSchema,
    });

    await consumeDailyQuota(
      ctx.user.uid,
      "lessonGenerations",
      1,
      dailyCaps.lessonGenerations
    );
    chargedGeneration = true;

    const validSet = new Set(validTopics.map((t) => t.id));
    const normalizedQuestions = generated.questions.map((q) => ({
      ...q,
      topicId: validSet.has(q.topicId) ? q.topicId : validTopics[0].id,
    }));

    const quizRef = subjectRef.collection("quizzes").doc();
    await quizRef.set({
      topicIds: validTopics.map((t) => t.id),
      questions: normalizedQuestions,
      createdAt: FieldValue.serverTimestamp(),
    });

    // Return quiz WITHOUT exposing correctIndex? Wait: client needs to submit answers to /api/quizzes/attempt for authoritative grading,
    // or show immediate explanation after grading! Sending options + prompt only keeps grading server-authoritative.
    return NextResponse.json({
      quiz: {
        id: quizRef.id,
        topicIds: validTopics.map((t) => t.id),
        questions: normalizedQuestions.map((q) => ({
          topicId: q.topicId,
          prompt: q.prompt,
          options: q.options,
          sourceLabel: q.sourceLabel,
        })),
      },
    });
  } catch (err) {
    await Promise.all([
      chargedEmbedding
        ? refundDailyQuota(ctx.user.uid, "embeddingCalls", 1)
        : Promise.resolve(0),
      chargedGeneration
        ? refundDailyQuota(ctx.user.uid, "lessonGenerations", 1)
        : Promise.resolve(0),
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
