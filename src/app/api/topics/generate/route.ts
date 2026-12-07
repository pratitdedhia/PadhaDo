import { NextResponse, type NextRequest } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { withApiErrorHandler } from "@/lib/security/api-error";
import {
  isValidFirestoreId,
  requireAuthenticatedContext,
} from "@/lib/security/api-helpers";
import {
  checkDailyQuota,
  consumeDailyQuota,
  getEffectiveDailyCaps,
  refundDailyQuota,
} from "@/lib/security/rate-limit";
import { getAIProvider, isGeminiConfigured } from "@/lib/ai/gemini";
import { aiTopicOutlineSchema } from "@/lib/validation/phase2-3";
import { sanitizePlainText } from "@/lib/security/sanitize";
import { recomputeSubjectScoresAndInvalidateCaches } from "@/lib/analytics/recompute-server";

export const POST = withApiErrorHandler(async function POST(request: NextRequest) {
  const ctx = await requireAuthenticatedContext(request, {
    scope: "topics_generate",
    maxPerIp: 15,
    maxPerUser: 10,
    windowSeconds: 60,
  });
  if ("errorResponse" in ctx) return ctx.errorResponse;

  if (!isGeminiConfigured()) {
    return NextResponse.json(
      { error: "AI processing is not available right now. Please try again later." },
      { status: 503 }
    );
  }

  let body: { subjectId?: string } = {};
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
  const subjectName = String(subjSnap.data()?.name ?? "Subject");

  const chunksSnap = await subjectRef.collection("chunks").limit(120).get();
  if (chunksSnap.empty) {
    return NextResponse.json(
      { error: "Upload and process at least one study file first." },
      { status: 400 }
    );
  }

  const dailyCaps = getEffectiveDailyCaps(ctx.user.emailVerified);
  const quota = await checkDailyQuota(
    ctx.user.uid,
    "lessonGenerations",
    1,
    dailyCaps.lessonGenerations
  );
  if (!quota.allowed) {
    return NextResponse.json(
      { error: "Daily AI lesson limit reached. Please try again tomorrow." },
      { status: 429 }
    );
  }

  // Prefer notes chunks, fall back to all chunks
  const allDocs = chunksSnap.docs.map((d) => d.data());
  const notesDocs = allDocs.filter((d) => d.documentKind === "notes");
  const sourceDocs = notesDocs.length > 0 ? notesDocs : allDocs;

  const sampleContext = sourceDocs
    .slice(0, 45)
    .map(
      (d) =>
        `[File: ${d.documentName}, Page ${d.pageNumber}${
          d.headingPath ? `, Heading: ${d.headingPath}` : ""
        }]\n${String(d.text).slice(0, 700)}`
    )
    .join("\n\n---\n\n");

  let chargedGeneration = false;

  try {
    const ai = getAIProvider();
    const outline = await ai.generateJSON({
      systemInstruction:
        "You organize a college student's uploaded study notes into a clean Unit -> Chapter -> Topic syllabus outline using ONLY the provided material.",
      userPrompt: [
        `Subject: ${subjectName}`,
        `Build a practical Unit -> Chapter -> Topic syllabus outline from the uploaded excerpts below.`,
        `Return JSON: { "units": [ { "title": string, "chapters": [ { "title": string, "topics": [ { "title": string, "estimatedMinutes": number (2..10) } ] } ] } ] }`,
        `Keep titles concise and student-friendly. Do not invent topics absent from the excerpts.`,
      ].join("\n"),
      untrustedContext: sampleContext,
      schema: aiTopicOutlineSchema,
    });

    await consumeDailyQuota(
      ctx.user.uid,
      "lessonGenerations",
      1,
      dailyCaps.lessonGenerations
    );
    chargedGeneration = true;

    // Replace previous outline & unlink stale question mappings before recompute
    const [existingTopics, existingQuestions] = await Promise.all([
      subjectRef.collection("topics").get(),
      subjectRef.collection("questions").get(),
    ]);

    const batch = ctx.db.batch();
    existingTopics.docs.forEach((d) => batch.delete(d.ref));
    existingQuestions.docs.forEach((q) => batch.update(q.ref, { topicId: null }));

    let order = 1;
    const topicsCol = subjectRef.collection("topics");
    for (const unit of outline.units) {
      const unitRef = topicsCol.doc();
      batch.set(unitRef, {
        parentId: null,
        level: "unit",
        title: sanitizePlainText(unit.title, 180),
        sortOrder: order++,
        estimatedMinutes: 5,
        importanceScore: 0,
        frequency: 0,
        totalMarks: 0,
        yearsAppeared: [],
        recencyScore: 0,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });

      for (const chapter of unit.chapters) {
        const chapRef = topicsCol.doc();
        batch.set(chapRef, {
          parentId: unitRef.id,
          level: "chapter",
          title: sanitizePlainText(chapter.title, 180),
          sortOrder: order++,
          estimatedMinutes: 4,
          importanceScore: 0,
          frequency: 0,
          totalMarks: 0,
          yearsAppeared: [],
          recencyScore: 0,
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });

        for (const topic of chapter.topics) {
          const topicRef = topicsCol.doc();
          batch.set(topicRef, {
            parentId: chapRef.id,
            level: "topic",
            title: sanitizePlainText(topic.title, 180),
            sortOrder: order++,
            estimatedMinutes: topic.estimatedMinutes,
            importanceScore: 0,
            frequency: 0,
            totalMarks: 0,
            yearsAppeared: [],
            recencyScore: 0,
            createdAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
          });
        }
      }
    }

    await batch.commit();
    await recomputeSubjectScoresAndInvalidateCaches({
      db: ctx.db,
      uid: ctx.user.uid,
      subjectId,
      invalidateAllLessons: true,
    });

    return NextResponse.json({ ok: true, unitsCreated: outline.units.length });
  } catch {
    if (chargedGeneration) {
      await refundDailyQuota(ctx.user.uid, "lessonGenerations", 1).catch(
        () => undefined
      );
    }
    return NextResponse.json(
      { error: "Could not build your topic map right now. Please try again." },
      { status: 500 }
    );
  }
}, "/api/topics/generate");
