import { NextResponse, type NextRequest } from "next/server";
import { FieldValue, type WriteBatch } from "firebase-admin/firestore";
import { withApiErrorHandler } from "@/lib/security/api-error";
import {
  isValidFirestoreId,
  requireAuthenticatedContext,
} from "@/lib/security/api-helpers";
import {
  commitQuotaReservation,
  getEffectiveDailyCaps,
  quotaExceededResponse,
  refundQuotaReservation,
  reserveDailyQuota,
  type QuotaReservation,
} from "@/lib/security/rate-limit";
import { getAIProvider, isGeminiConfigured } from "@/lib/ai/gemini";
import { searchSubjectChunks, VectorIndexNotReadyError } from "@/lib/vector/search";
import {
  aiBatchTopicMatchSchema,
  aiExtractedPyqSchema,
} from "@/lib/validation/phase2-3";
import { sanitizePlainText } from "@/lib/security/sanitize";
import {
  commitChunkedBatch,
  recomputeSubjectScoresAndInvalidateCaches,
} from "@/lib/analytics/recompute-server";
import { detectPaperYearFromText } from "@/lib/ingestion/year-detector";
import {
  dedupeExtractedQuestions,
  segmentPyqText,
  type ExtractedPyqQuestion,
} from "@/lib/ingestion/pyq-segments";

export const POST = withApiErrorHandler(async function POST(request: NextRequest) {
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

  const subjSnap = await subjectRef.get();
  if (!subjSnap.exists) {
    return NextResponse.json({ error: "Subject not found." }, { status: 404 });
  }
  if (subjSnap.data()?.sourceType === "linked") {
    return NextResponse.json(
      { error: "Linked library subjects are read-only." },
      { status: 403 }
    );
  }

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
  let totalQuestionsMapped = 0;
  let totalSegmentsProcessed = 0;
  let mappingFailed = false;
  let mappingSkipped = false;
  const warnings: string[] = [];
  const uncommittedReservations: QuotaReservation[] = [];
  const dailyCaps = getEffectiveDailyCaps(ctx.user.emailVerified);

  async function refundAllUncommitted() {
    if (uncommittedReservations.length === 0) return;
    await Promise.all(
      uncommittedReservations.map((r) => refundQuotaReservation(r))
    ).catch(() => undefined);
    uncommittedReservations.length = 0;
  }

  async function commitPaperReservations(list: QuotaReservation[]) {
    await Promise.all(list.map((r) => commitQuotaReservation(r)));
    for (const r of list) {
      const idx = uncommittedReservations.indexOf(r);
      if (idx >= 0) uncommittedReservations.splice(idx, 1);
    }
  }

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

      const fullPaperText = sortedChunks
        .map((c) => `[Page ${c.pageNumber}]\n${String(c.text)}`)
        .join("\n\n");

      const segments = segmentPyqText(fullPaperText);
      const rawQuestions: ExtractedPyqQuestion[] = [];
      let extractedPaperYear: number | null = null;
      const paperReservations: QuotaReservation[] = [];

      for (let segIdx = 0; segIdx < segments.length; segIdx++) {
        const segText = segments[segIdx];
        const qQuota = await reserveDailyQuota(
          ctx.user.uid,
          "lessonGenerations",
          1,
          dailyCaps.lessonGenerations
        );
        if (!qQuota.allowed) {
          await refundAllUncommitted();
          return quotaExceededResponse(
            "Daily AI study limit reached. Limits reset at 00:00 UTC."
          );
        }
        paperReservations.push(qQuota);
        uncommittedReservations.push(qQuota);

        const extracted = await ai.generateJSON({
          systemInstruction:
            "You extract exam metadata and questions strictly from the uploaded past-year question paper text. NEVER invent questions, years, or marks.",
          userPrompt: [
            `Segment ${segIdx + 1} of ${segments.length} from this past-year question paper.`,
            `Extract the exam year (if printed on the paper header) and each distinct exam question from this segment.`,
            `Return JSON: { "paperYear": number | null (only if explicitly printed on the paper, otherwise null), "questions": [ { "questionNumber": string, "marks": number (0 if marks are not printed), "year": number | null (only if explicitly printed, otherwise null), "questionText": string } ] }`,
          ].join("\n"),
          untrustedContext: segText,
          schema: aiExtractedPyqSchema,
        });

        totalSegmentsProcessed += 1;

        if (extractedPaperYear === null && typeof extracted.paperYear === "number") {
          extractedPaperYear = extracted.paperYear;
        }
        rawQuestions.push(...extracted.questions);
      }

      const extractedQuestions = dedupeExtractedQuestions(rawQuestions);

      const resolvedPaperYear =
        extractedPaperYear ??
        docYear ??
        detectPaperYearFromText(fullPaperText.slice(0, 12000), paperTitle);

      const paperRef = subjectRef.collection("papers").doc(pyqDoc.id);
      const writeOps: Array<(batch: WriteBatch) => void> = [];
      writeOps.push((batch) =>
        batch.set(paperRef, {
          documentId: pyqDoc.id,
          year: resolvedPaperYear,
          title: paperTitle,
          createdAt: FieldValue.serverTimestamp(),
        })
      );
      if (resolvedPaperYear !== null && pyqData.paperYear !== resolvedPaperYear) {
        writeOps.push((batch) =>
          batch.update(pyqDoc.ref, {
            paperYear: resolvedPaperYear,
            updatedAt: FieldValue.serverTimestamp(),
          })
        );
      }

      const oldQuestionsSnap = await subjectRef
        .collection("questions")
        .where("paperId", "==", pyqDoc.id)
        .get();
      oldQuestionsSnap.docs.forEach((oldQ) => {
        writeOps.push((batch) => batch.delete(oldQ.ref));
      });

      if (extractedQuestions.length > 0) {
        const embedQuota = await reserveDailyQuota(
          ctx.user.uid,
          "embeddingCalls",
          1,
          dailyCaps.embeddingCalls
        );
        if (!embedQuota.allowed) {
          await refundAllUncommitted();
          return quotaExceededResponse(
            "Daily indexing limit reached. Limits reset at 00:00 UTC."
          );
        }
        paperReservations.push(embedQuota);
        uncommittedReservations.push(embedQuota);

        const qTexts = extractedQuestions.map((q) => q.questionText);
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

        const matchByIndex = new Map<
          number,
          { topicId: string | null; confidence: number }
        >();

        if (validTopicIds.size === 0) {
          mappingSkipped = true;
          warnings.push(
            `Topic mapping was skipped for "${paperTitle}" because no syllabus topics exist yet.`
          );
        } else {
          try {
            const MATCH_SLICE = 25;
            for (let start = 0; start < extractedQuestions.length; start += MATCH_SLICE) {
              const mQuota = await reserveDailyQuota(
                ctx.user.uid,
                "lessonGenerations",
                1,
                dailyCaps.lessonGenerations
              );
              if (!mQuota.allowed) {
                mappingSkipped = true;
                warnings.push(
                  `Topic mapping was skipped for "${paperTitle}" because your daily AI limit was reached.`
                );
                break;
              }
              let sliceCommittedOrFailed = false;
              try {
                const slice = extractedQuestions.slice(start, start + MATCH_SLICE);
                const questionListPrompt = slice
                  .map((q, localIdx) => {
                    const globalIdx = start + localIdx;
                    const hint = hintsPerQuestion[globalIdx]
                      ? `\n  Related notes: ${hintsPerQuestion[globalIdx]}`
                      : "";
                    return `[${globalIdx}] (${q.questionNumber}): ${q.questionText.slice(0, 350)}${hint}`;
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

                paperReservations.push(mQuota);
                uncommittedReservations.push(mQuota);
                sliceCommittedOrFailed = true;

                for (const m of batchMatches.matches) {
                  const validId =
                    m.topicId && validTopicIds.has(m.topicId) ? m.topicId : null;
                  matchByIndex.set(m.index, {
                    topicId: validId,
                    confidence: validId ? Number(m.confidence.toFixed(2)) : 0,
                  });
                }
              } finally {
                if (!sliceCommittedOrFailed) {
                  await refundQuotaReservation(mQuota).catch(() => undefined);
                }
              }
            }
          } catch {
            mappingFailed = true;
            warnings.push(
              `Topic mapping could not finish for "${paperTitle}". Unmapped questions were saved so you can assign them manually.`
            );
          }
        }

        for (let i = 0; i < extractedQuestions.length; i++) {
          const item = extractedQuestions[i];
          const matched = matchByIndex.get(i) ?? { topicId: null, confidence: 0 };
          if (matched.topicId) {
            totalQuestionsMapped += 1;
          }
          const qRef = subjectRef.collection("questions").doc(`${pyqDoc.id}_${i}`);
          writeOps.push((batch) =>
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
            })
          );
          totalQuestionsSaved++;
        }
      }

      await commitChunkedBatch(ctx.db, writeOps);
      await commitPaperReservations(paperReservations);
    }

    await recomputeSubjectScoresAndInvalidateCaches({
      db: ctx.db,
      uid: ctx.user.uid,
      subjectId,
      invalidateAllLessons: true,
    });

    const mappedLabel = `${totalQuestionsMapped} of ${totalQuestionsSaved} questions mapped`;

    return NextResponse.json({
      ok: true,
      questionsAnalyzed: totalQuestionsSaved,
      questionsMapped: totalQuestionsMapped,
      mappedLabel,
      mappingSkipped,
      mappingFailed,
      segmentsProcessed: totalSegmentsProcessed,
      warning: warnings.length > 0 ? warnings.join(" ") : null,
    });
  } catch (err) {
    await refundAllUncommitted();

    if (err instanceof VectorIndexNotReadyError) {
      return NextResponse.json({ error: err.publicMessage }, { status: 503 });
    }
    return NextResponse.json(
      { error: "Could not finish analysing past-year papers. Please try again." },
      { status: 500 }
    );
  }
}, "/api/pyqs/analyze");
