import { NextResponse, type NextRequest } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { requireAuthenticatedContext } from "@/lib/security/api-helpers";
import { consumeDailyQuota, DAILY_CAPS } from "@/lib/security/rate-limit";
import { getAIProvider, isGeminiConfigured } from "@/lib/ai/gemini";
import { searchSubjectChunks } from "@/lib/vector/search";
import { aiQuizOutputSchema, quizGenerateSchema } from "@/lib/validation/phase4-5";

export async function POST(request: NextRequest) {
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
  const subjectRef = ctx.db
    .collection("users")
    .doc(ctx.user.uid)
    .collection("subjects")
    .doc(subjectId);

  const topicDocs = await Promise.all(
    topicIds.map((id) => subjectRef.collection("topics").doc(id).get())
  );
  const validTopics = topicDocs
    .filter((d) => d.exists)
    .map((d) => ({ id: d.id, title: String(d.data()?.title ?? "Topic") }));

  if (validTopics.length === 0) {
    return NextResponse.json({ error: "No topics found for quiz." }, { status: 404 });
  }

  const quota = await consumeDailyQuota(
    ctx.user.uid,
    "aiCalls",
    2,
    DAILY_CAPS.aiCalls
  );
  if (!quota.allowed) {
    return NextResponse.json(
      { error: "Daily AI limit reached. Please try again tomorrow." },
      { status: 429 }
    );
  }

  try {
    const ai = getAIProvider();
    const queryText = validTopics.map((t) => t.title).join(", ");
    const [qVec] = await ai.embedText([queryText]);

    const chunks = await searchSubjectChunks({
      db: ctx.db,
      uid: ctx.user.uid,
      subjectId,
      queryEmbedding: qVec,
      limit: 6,
    });

    if (chunks.length === 0) {
      return NextResponse.json(
        { error: "Not enough processed study material to generate a quiz yet." },
        { status: 400 }
      );
    }

    const contextText = chunks
      .map(
        (c) =>
          `[Source: ${c.documentName}, p.${c.pageNumber}]\n${c.text.slice(0, 600)}`
      )
      .join("\n\n---\n\n");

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
  } catch {
    return NextResponse.json(
      { error: "Could not build a quiz right now. Please try again." },
      { status: 500 }
    );
  }
}
