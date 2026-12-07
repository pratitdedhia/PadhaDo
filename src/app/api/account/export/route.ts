import { NextResponse, type NextRequest } from "next/server";
import { withApiErrorHandler } from "@/lib/security/api-error";
import { requireAuthenticatedContext } from "@/lib/security/api-helpers";

export const GET = withApiErrorHandler(async function GET(request: NextRequest) {
  const ctx = await requireAuthenticatedContext(request, {
    scope: "account_export",
    maxPerIp: 10,
    maxPerUser: 5,
    windowSeconds: 300,
  });
  if ("errorResponse" in ctx) return ctx.errorResponse;

  const userRef = ctx.db.collection("users").doc(ctx.user.uid);
  const [userSnap, subjectsSnap, usageSnap] = await Promise.all([
    userRef.get(),
    userRef.collection("subjects").get(),
    userRef.collection("usage").get(),
  ]);

  const subjects = await Promise.all(
    subjectsSnap.docs.map(async (sDoc) => {
      const [docs, topics, papers, questions, lessons, quizzes, attempts, progress, feedback] =
        await Promise.all([
          sDoc.ref.collection("documents").get(),
          sDoc.ref.collection("topics").get(),
          sDoc.ref.collection("papers").get(),
          sDoc.ref.collection("questions").get(),
          sDoc.ref.collection("lessons").get(),
          sDoc.ref.collection("quizzes").get(),
          sDoc.ref.collection("quizAttempts").get(),
          sDoc.ref.collection("progress").get(),
          sDoc.ref.collection("feedbackReports").get(),
        ]);

      const mapSnap = (snap: FirebaseFirestore.QuerySnapshot) =>
        snap.docs.map((d) => ({ id: d.id, ...d.data() }));

      return {
        id: sDoc.id,
        ...sDoc.data(),
        documents: mapSnap(docs),
        topics: mapSnap(topics),
        papers: mapSnap(papers),
        questions: mapSnap(questions),
        lessons: mapSnap(lessons),
        quizzes: mapSnap(quizzes),
        quizAttempts: mapSnap(attempts),
        progress: mapSnap(progress),
        feedbackReports: mapSnap(feedback),
      };
    })
  );

  const exportBundle = {
    exportedAt: new Date().toISOString(),
    profile: userSnap.exists ? { uid: ctx.user.uid, ...userSnap.data() } : null,
    usage: usageSnap.docs.map((d) => ({ date: d.id, ...d.data() })),
    subjects,
  };

  return new NextResponse(JSON.stringify(exportBundle, null, 2), {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": 'attachment; filename="padhado-data-export.json"',
    },
  });
}, "/api/account/export");
