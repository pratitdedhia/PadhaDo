import { NextResponse, type NextRequest } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import {
  isValidFirestoreId,
  requireAuthenticatedContext,
} from "@/lib/security/api-helpers";
import { consumeDailyQuota, DAILY_CAPS } from "@/lib/security/rate-limit";
import { getAIProvider, isGeminiConfigured } from "@/lib/ai/gemini";
import { searchSubjectChunks } from "@/lib/vector/search";
import {
  aiBatchTopicMatchSchema,
  aiExtractedPyqSchema,
} from "@/lib/validation/phase2-3";
import { sanitizePlainText } from "@/lib/security/sanitize";
import { recomputeSubjectScoresAndInvalidateCaches } from "@/lib/analytics/recompute-server";
import { detectPaperYearFromText } from "@/lib/ingestion/year-detector";

export async function POST(request: NextRequest) {
  const ctx = await requireAuthenticatedContext(request, {
    scope: "pyqs_analyze",
    maxPerIp: 30,
    maxPerUser: 20,
    windowSeconds: 60,
  });
  if ("errorResponse" in ctx) return ctx.errorResponse;

  if (!isGeminiConfigured()) {
    return NextResponse.json(
      { error: "AI processing is not available right now. Please try again later." },
      { status: 503 }
    );
  }

  let body: { subjectId?: string; documentId?: string } = {};
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const subjectId = body.subjectId || "";
  if (!isValidFirestoreId(subjectId)) {
    return NextResponse.json({ error: "Invalid subject." }, { status: 400 });
  }

  const subjectRef = ctx.db
    .collection("users")
    .doc(ctx.user.uid)
    .collection("subjects")
    .doc(subjectId);

  const [docsSnap, topicsSnap] = await Promise.all([
    subjectRef.collection("documents").where("kind", "==", "pyq").get(),
    subjectRef.collection("topics").where("level", "==", "topic").get(),
  ]);

  const readyPyqDocs = docsSnap.docs.filter((d) => {
    if (d.data().status !== "ready") return false;
    if (body.documentId && d.id !== body.documentId) return false;
    return true;
  });

  if (readyPyqDocs.length === 0) {
    return NextResponse.json(
      { error: "Process at least one PYQ paper first before analysing." },
      { status: 400 }
    );
  }

  if (topicsSnap.empty) {
    return NextResponse.json(
      { error: "Generate or add syllabus topics first so questions can be mapped." },
      { status: 400 }
    );
  }

  const topicList = topicsSnap.docs.map((t) => ({
    id: t.id,
    title: String(t.data().title ?? "Topic"),
  }));
  const validTopicIds = new Set(topicList.map((t) => t.id));
  const topicCatalogText = topicList
    .map((t) => `- ${t.id}: ${t.title}`)
    .join("\n");

  const ai = getAIProvider();
  let totalQuestionsSaved = 0;

  try {
    for (const pyqDoc of readyPyqDocs) {
      const pyqData = pyqDoc.data();
      const paperTitle = String(pyqData.originalName ?? "Past Paper");
      const docYear = typeof pyqData.paperYear === "number" ? pyqData.paperYear : null;

      const pyqChunksSnap = await subjectRef
        .collection("chunks")
        .where("documentId", "==", pyqDoc.id)
        .get();

      if (pyqChunksSnap.empty) continue;

      const sortedChunks = pyqChunksSnap.docs
        .map((c) => c.data())
        .sort((a, b) => Number(a.chunkIndex ?? 0) - Number(b.chunkIndex ?? 0));

      const paperText = sortedChunks
        .map((c) => `[Page ${c.pageNumber}]\n${String(c.text)}`)
        .join("\n\n")
        .slice(0, 28000);

      const qQuota = await consumeDailyQuota(
        ctx.user.uid,
        "aiCalls",
        1,
        DAILY_CAPS.aiCalls
      );
      if (!qQuota.allowed) {
        return NextResponse.json(
          { error: "Daily AI limit reached. Please try again tomorrow." },
          { status: 429 }
        );
      }

      const extracted = await ai.generateJSON({
        systemInstruction:
          "You extract exam metadata and questions strictly from the uploaded past-year question paper text. NEVER invent questions, years, or marks.",
        userPrompt: [
          `Extract the exam year (if printed on the paper header) and each distinct exam question from this paper.`,
          `Return JSON: { "paperYear": number | null (only if explicitly printed on the paper, otherwise null), "questions": [ { "questionNumber": string, "marks": number (0 if marks are not printed), "year": number | null (only if explicitly printed, otherwise null), "questionText": string } ] }`,
        ].join("\n"),
        untrustedContext: paperText,
        schema: aiExtractedPyqSchema,
      });

      const resolvedPaperYear =
        extracted.paperYear ??
        docYear ??
        detectPaperYearFromText(paperText, paperTitle);

      const paperRef = subjectRef.collection("papers").doc(pyqDoc.id);
      const batch = ctx.db.batch();
      batch.set(paperRef, {
        documentId: pyqDoc.id,
        year: resolvedPaperYear,
        title: paperTitle,
        createdAt: FieldValue.serverTimestamp(),
      });
      if (resolvedPaperYear !== null && pyqData.paperYear !== resolvedPaperYear) {
        batch.update(pyqDoc.ref, {
          paperYear: resolvedPaperYear,
          updatedAt: FieldValue.serverTimestamp(),
        });
      }

      const oldQuestionsSnap = await subjectRef
        .collection("questions")
        .where("paperId", "==", pyqDoc.id)
        .get();
      oldQuestionsSnap.docs.forEach((oldQ) => batch.delete(oldQ.ref));

      if (extracted.questions.length > 0) {
        const embedQuota = await consumeDailyQuota(
          ctx.user.uid,
          "aiCalls",
          1,
          DAILY_CAPS.aiCalls
        );
        if (!embedQuota.allowed) {
          return NextResponse.json(
            { error: "Daily AI limit reached. Please try again tomorrow." },
            { status: 429 }
          );
        }

        const qTexts = extracted.questions.map((q) => q.questionText);
        const qVectors = await ai.embedText(qTexts);

        // Vector search per question in parallel (strictly scoped to this user's subject)
        const hintsPerQuestion = await Promise.all(
          qVectors.map(async (qVec) => {
            const nearest = await searchSubjectChunks({
              db: ctx.db,
              uid: ctx.user.uid,
              subjectId,
              queryEmbedding: qVec,
              limit: 3,
              kindFilter: "notes",
            });
            return nearest
              .map(
                (c) =>
                  `${c.headingPath || "Notes"} (p.${c.pageNumber}): ${c.text.slice(0, 140)}`
              )
              .join(" | ");
          })
        );

        // Confirm all question-to-topic matches in one batched LLM call
        const matchByIndex = new Map<
          number,
          { topicId: string | null; confidence: number }
        >();

        const mQuota = await consumeDailyQuota(
          ctx.user.uid,
          "aiCalls",
          1,
          DAILY_CAPS.aiCalls
        );
        if (mQuota.allowed) {
          try {
            const questionListPrompt = extracted.questions
              .map((q, idx) => {
                const hint = hintsPerQuestion[idx]
                  ? `\n  Related notes: ${hintsPerQuestion[idx]}`
                  : "";
                return `[${idx}] (${q.questionNumber}): ${q.questionText.slice(0, 350)}${hint}`;
              })
              .join("\n\n");

            const batchMatches = await ai.generateJSON({
              systemInstruction:
                "You match each numbered exam question to the closest topic ID from the provided list ONLY. Use null if none fit.",
              userPrompt: [
                `Available Topic IDs:\n${topicCatalogText}`,
                `\nReturn JSON: { "matches": [ { "index": number, "topicId": string | null, "confidence": number (0 to 1) } ] }`,
              ].join("\n"),
              untrustedContext: questionListPrompt,
              schema: aiBatchTopicMatchSchema,
              maxRetries: 1,
            });

            for (const m of batchMatches.matches) {
              const validId =
                m.topicId && validTopicIds.has(m.topicId) ? m.topicId : null;
              matchByIndex.set(m.index, {
                topicId: validId,
                confidence: validId ? Number(m.confidence.toFixed(2)) : 0,
              });
            }
          } catch {
            // Leave unmapped if batch confirmation fails; user can remap with one tap
          }
        }

        for (let i = 0; i < extracted.questions.length; i++) {
          const item = extracted.questions[i];
          const matched = matchByIndex.get(i) ?? { topicId: null, confidence: 0 };
          const qRef = subjectRef.collection("questions").doc(`${pyqDoc.id}_${i}`);
          batch.set(qRef, {
            paperId: pyqDoc.id,
            year: resolvedPaperYear ?? item.year ?? null,
            questionNumber: sanitizePlainText(item.questionNumber, 40),
            marks: Math.max(0, Number(item.marks || 0)),
            questionText: sanitizePlainText(item.questionText, 2000),
            topicId: matched.topicId,
            confidence: matched.confidence,
            isUserVerified: false,
            embedding: FieldValue.vector(qVectors[i]),
            createdAt: FieldValue.serverTimestamp(),
          });
          totalQuestionsSaved++;
        }
      }

      await batch.commit();
    }

    await recomputeSubjectScoresAndInvalidateCaches({
      db: ctx.db,
      uid: ctx.user.uid,
      subjectId,
      invalidateAllLessons: true,
    });

    return NextResponse.json({
      ok: true,
      questionsAnalyzed: totalQuestionsSaved,
    });
  } catch {
    return NextResponse.json(
      { error: "Could not finish analysing past-year papers. Please try again." },
      { status: 500 }
    );
  }
}
