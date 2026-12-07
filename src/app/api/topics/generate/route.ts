import { NextResponse, type NextRequest } from "next/server";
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
} from "@/lib/security/rate-limit";
import { getAIProvider, isGeminiConfigured } from "@/lib/ai/gemini";
import { aiTopicOutlineSchema } from "@/lib/validation/phase2-3";
import { recomputeSubjectScoresAndInvalidateCaches } from "@/lib/analytics/recompute-server";
import { persistGeneratedTopicsSafely } from "@/lib/topics/persist-topics";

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

  const idempotencyKey =
    request.headers.get("x-idempotency-key") ||
    request.headers.get("idempotency-key") ||
    undefined;

  const dailyCaps = getEffectiveDailyCaps(ctx.user.emailVerified);
  const topicReservation = await reserveDailyQuota(
    ctx.user.uid,
    "lessonGenerations",
    1,
    dailyCaps.lessonGenerations,
    { idempotencyKey }
  );
  if (!topicReservation.allowed) {
    return quotaExceededResponse(
      "Daily AI lesson limit reached. Limits reset at 00:00 UTC."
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

    const persistence = await persistGeneratedTopicsSafely({
      db: ctx.db,
      subjectRef,
      outline,
    });

    await recomputeSubjectScoresAndInvalidateCaches({
      db: ctx.db,
      uid: ctx.user.uid,
      subjectId,
      invalidateAllLessons: true,
    });

    await commitQuotaReservation(topicReservation);
    return NextResponse.json({
      ok: true,
      unitsCreated: outline.units.length,
      preservedMappings: persistence.preservedMappings,
    });
  } catch {
    await refundQuotaReservation(topicReservation).catch(() => undefined);
    return NextResponse.json(
      { error: "Could not build your topic map right now. Please try again." },
      { status: 500 }
    );
  }
}, "/api/topics/generate");
