import { NextResponse, type NextRequest } from "next/server";
import {
  isValidFirestoreId,
  requireAuthenticatedContext,
} from "@/lib/security/api-helpers";

export async function GET(request: NextRequest) {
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

  const subjectRef = ctx.db
    .collection("users")
    .doc(ctx.user.uid)
    .collection("subjects")
    .doc(subjectId);

  const [papersSnap, questionsSnap] = await Promise.all([
    subjectRef.collection("papers").get(),
    subjectRef.collection("questions").get(),
  ]);

  const papers = papersSnap.docs.map((p) => {
    const d = p.data();
    return {
      id: p.id,
      documentId: String(d.documentId ?? p.id),
      year: typeof d.year === "number" ? d.year : null,
      title: String(d.title ?? "Past Paper"),
    };
  });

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
}
