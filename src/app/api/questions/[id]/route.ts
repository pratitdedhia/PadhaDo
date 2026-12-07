import { NextResponse, type NextRequest } from "next/server";
import { withApiErrorHandler } from "@/lib/security/api-error";
import {
  isValidFirestoreId,
  requireAuthenticatedContext,
} from "@/lib/security/api-helpers";
import { remapQuestionSchema } from "@/lib/validation/phase2-3";
import { recomputeSubjectScoresAndInvalidateCaches } from "@/lib/analytics/recompute-server";

export const PATCH = withApiErrorHandler(async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id: questionId } = await context.params;
  if (!isValidFirestoreId(questionId)) {
    return NextResponse.json({ error: "Question not found." }, { status: 404 });
  }

  const ctx = await requireAuthenticatedContext(request, {
    scope: "question_remap",
    maxPerIp: 60,
    maxPerUser: 40,
    windowSeconds: 60,
  });
  if ("errorResponse" in ctx) return ctx.errorResponse;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = remapQuestionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid remap payload." },
      { status: 400 }
    );
  }

  const { subjectId, topicId } = parsed.data;
  const subjectRef = ctx.db
    .collection("users")
    .doc(ctx.user.uid)
    .collection("subjects")
    .doc(subjectId);

  const subjSnap = await subjectRef.get();
  if (subjSnap.exists && subjSnap.data()?.sourceType === "linked") {
    return NextResponse.json(
      { error: "Linked library subjects are read-only." },
      { status: 403 }
    );
  }

  const qRef = subjectRef.collection("questions").doc(questionId);
  const qSnap = await qRef.get();
  if (!qSnap.exists) {
    return NextResponse.json({ error: "Question not found." }, { status: 404 });
  }

  const previousTopicId =
    typeof qSnap.data()?.topicId === "string" ? String(qSnap.data()?.topicId) : null;

  if (topicId) {
    const tSnap = await subjectRef.collection("topics").doc(topicId).get();
    if (!tSnap.exists) {
      return NextResponse.json({ error: "Target topic not found." }, { status: 404 });
    }
  }

  await qRef.update({
    topicId,
    confidence: 1,
    isUserVerified: true,
  });

  const invalidateTopicIds = [previousTopicId, topicId].filter(
    (v): v is string => Boolean(v)
  );

  await recomputeSubjectScoresAndInvalidateCaches({
    db: ctx.db,
    uid: ctx.user.uid,
    subjectId,
    invalidateTopicIds,
  });

  return NextResponse.json({ ok: true });
}, "/api/questions/[id]");
