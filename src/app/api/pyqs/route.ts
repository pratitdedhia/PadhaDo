import { NextResponse, type NextRequest } from "next/server";
import { withApiErrorHandler } from "@/lib/security/api-error";
import {
  isValidFirestoreId,
  requireAuthenticatedContext,
} from "@/lib/security/api-helpers";
import { resolveAccessibleSubject } from "@/lib/library/resolve-subject";

export const GET = withApiErrorHandler(async function GET(request: NextRequest) {
  const ctx = await requireAuthenticatedContext(request, {
    scope: "pyqs_read",
    maxPerIp: 120,
    maxPerUser: 90,
    windowSeconds: 60,
  });
  if ("errorResponse" in ctx) return ctx.errorResponse;

  const subjectId = request.nextUrl.searchParams.get("subjectId") || "";
  if (!isValidFirestoreId(subjectId)) {
    return NextResponse.json({ error: "Invalid subject." }, { status: 400 });
  }

  const resolved = await resolveAccessibleSubject(ctx.db, ctx.user.uid, subjectId);
  if (resolved.status === "not_found") {
    return NextResponse.json({ error: "Subject not found." }, { status: 404 });
  }
  if (resolved.status === "pack_removed") {
    return NextResponse.json({ papers: [], questions: [], packRemoved: true });
  }

  const [papersSnap, questionsSnap] = await Promise.all([
    resolved.isLinked
      ? Promise.resolve(null)
      : resolved.contentRef.collection("papers").get(),
    resolved.contentRef.collection("questions").get(),
  ]);

  const papers = papersSnap
    ? papersSnap.docs.map((p) => {
        const d = p.data();
        return {
          id: p.id,
          documentId: String(d.documentId ?? p.id),
          year: typeof d.year === "number" ? d.year : null,
          title: String(d.title ?? "Past Paper"),
        };
      })
    : [];

  const questions = questionsSnap.docs.map((q) => {
    const d = q.data();
    return {
      id: q.id,
      paperId: String(d.paperId ?? ""),
      year: typeof d.year === "number" ? d.year : null,
      questionNumber: String(d.questionNumber ?? "Q"),
      marks: Number(d.marks ?? 0),
      questionText: String(d.questionText ?? ""),
      topicId: typeof d.topicId === "string" ? d.topicId : null,
      confidence: Number(d.confidence ?? 0),
      isUserVerified: Boolean(d.isUserVerified),
    };
  });

  return NextResponse.json({ papers, questions });
}, "/api/pyqs");
