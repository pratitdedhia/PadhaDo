import { NextResponse, type NextRequest } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { requireAuthenticatedContext } from "@/lib/security/api-helpers";
import { consumeDailyQuota, DAILY_CAPS } from "@/lib/security/rate-limit";
import { getAIProvider, isGeminiConfigured } from "@/lib/ai/gemini";
import { searchSubjectChunks } from "@/lib/vector/search";
import { aiLessonOutputSchema, lessonRequestSchema } from "@/lib/validation/phase4-5";

export async function POST(request: NextRequest) {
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
  const subjectRef = ctx.db
    .collection("users")
    .doc(ctx.user.uid)
    .collection("subjects")
    .doc(subjectId);

  const [subjectSnap, topicSnap, lessonSnap, questionsSnap] = await Promise.all([
    subjectRef.get(),
    subjectRef.collection("topics").doc(topicId).get(),
    subjectRef.collection("lessons").doc(topicId).get(),
    subjectRef.collection("questions").where("topicId", "==", topicId).get(),
  ]);

  if (!subjectSnap.exists || !topicSnap.exists) {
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

  // Return cached lesson immediately if present
  if (lessonSnap.exists) {
    const cached = lessonSnap.data() || {};
    return NextResponse.json({
      cached: true,
      lesson: {
        id: lessonSnap.id,
        topicId,
        title: String(cached.title ?? topicTitle),
        insufficientMaterial: Boolean(cached.insufficientMaterial),
        simpleExplanation: String(cached.simpleExplanation ?? ""),
        examAnswer: String(cached.examAnswer ?? ""),
        visualAid: cached.visualAid ?? { kind: "none", label: "", content: "" },
        relatedPyq: topPyq,
        sourceCitations: Array.isArray(cached.sourceCitations)
          ? cached.sourceCitations
          : [],
      },
    });
  }

  if (!isGeminiConfigured()) {
    return NextResponse.json(
      { error: "AI processing is not available right now. Please try again later." },
      { status: 503 }
    );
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
    const subjectName = String(subjectSnap.data()?.name ?? "Subject");
    const [queryVec] = await ai.embedText([`${subjectName}: ${topicTitle}`]);

    let retrieved = await searchSubjectChunks({
      db: ctx.db,
      uid: ctx.user.uid,
      subjectId,
      queryEmbedding: queryVec,
      limit: 6,
      kindFilter: "notes",
    });

    if (retrieved.length === 0) {
      retrieved = await searchSubjectChunks({
        db: ctx.db,
        uid: ctx.user.uid,
        subjectId,
        queryEmbedding: queryVec,
        limit: 6,
      });
    }

    if (retrieved.length === 0) {
      const insufficientLesson = {
        topicId,
        title: topicTitle,
        insufficientMaterial: true,
        simpleExplanation:
          "Your uploaded files do not have enough material on this topic yet. Upload relevant lecture notes for this chapter and try again.",
        examAnswer:
          "Not enough information in your uploaded study material to write a grounded exam answer.",
        visualAid: { kind: "none" as const, label: "", content: "" },
        sourceCitations: [],
      };
      return NextResponse.json({ cached: false, lesson: { id: topicId, ...insufficientLesson, relatedPyq: topPyq } });
    }

    const contextBlock = retrieved
      .map(
        (c, idx) =>
          `[Chunk ${idx} | File: ${c.documentName} | Page: ${c.pageNumber}${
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

    const citedIndexes =
      generated.citedChunkIndexes.length > 0
        ? generated.citedChunkIndexes.filter((i) => i >= 0 && i < retrieved.length)
        : [0];

    const uniqueCited = Array.from(new Set(citedIndexes)).slice(0, 3);
    const sourceCitations = uniqueCited.map((idx) => ({
      fileName: retrieved[idx].documentName,
      pageNumber: retrieved[idx].pageNumber,
      excerpt: retrieved[idx].text.slice(0, 140),
    }));

    const lessonDoc = {
      topicId,
      title: generated.title,
      insufficientMaterial: generated.insufficientMaterial,
      simpleExplanation: generated.simpleExplanation,
      examAnswer: generated.examAnswer,
      visualAid: generated.visualAid,
      sourceCitations,
      cachedAt: FieldValue.serverTimestamp(),
    };

    await subjectRef.collection("lessons").doc(topicId).set(lessonDoc);

    return NextResponse.json({
      cached: false,
      lesson: {
        id: topicId,
        ...lessonDoc,
        relatedPyq: topPyq,
      },
    });
  } catch {
    return NextResponse.json(
      { error: "Could not build this lesson right now. Please try again." },
      { status: 500 }
    );
  }
}
