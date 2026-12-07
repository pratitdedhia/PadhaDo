import { NextResponse, type NextRequest } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { withApiErrorHandler } from "@/lib/security/api-error";
import { requireAuthenticatedContext } from "@/lib/security/api-helpers";
import { feedbackReportSchema } from "@/lib/validation/phase4-5";
import { sanitizePlainText } from "@/lib/security/sanitize";

export const POST = withApiErrorHandler(async function POST(request: NextRequest) {
  const ctx = await requireAuthenticatedContext(request, {
    scope: "feedback_report",
    maxPerIp: 20,
    maxPerUser: 15,
    windowSeconds: 60,
  });
  if ("errorResponse" in ctx) return ctx.errorResponse;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = feedbackReportSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid feedback details." },
      { status: 400 }
    );
  }

  const { subjectId, lessonId, questionId, reason, details } = parsed.data;
  const subjectRef = ctx.db
    .collection("users")
    .doc(ctx.user.uid)
    .collection("subjects")
    .doc(subjectId);

  const subjSnap = await subjectRef.get();
  if (!subjSnap.exists) {
    return NextResponse.json({ error: "Subject not found." }, { status: 404 });
  }

  const reportRef = subjectRef.collection("feedbackReports").doc();
  await reportRef.set({
    lessonId: lessonId ?? null,
    questionId: questionId ?? null,
    reason: sanitizePlainText(reason, 120),
    details: details ? sanitizePlainText(details, 1000) : null,
    createdAt: FieldValue.serverTimestamp(),
  });

  return NextResponse.json({ ok: true, id: reportRef.id }, { status: 201 });
}, "/api/feedback");
