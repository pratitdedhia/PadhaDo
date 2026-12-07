import { NextResponse, type NextRequest } from "next/server";
import { FieldValue, Timestamp } from "firebase-admin/firestore";
import { withApiErrorHandler } from "@/lib/security/api-error";
import { requireAuthenticatedContext } from "@/lib/security/api-helpers";
import { quizAttemptSchema } from "@/lib/validation/phase4-5";
import { advanceLeitnerBox } from "@/lib/analytics/leitner";
import { touchDailyStreak } from "@/lib/analytics/streak-server";

export const POST = withApiErrorHandler(async function POST(request: NextRequest) {
  const ctx = await requireAuthenticatedContext(request, {
    scope: "quiz_attempt",
    maxPerIp: 40,
    maxPerUser: 30,
    windowSeconds: 60,
  });
  if ("errorResponse" in ctx) return ctx.errorResponse;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = quizAttemptSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid quiz submission." },
      { status: 400 }
    );
  }

  const { subjectId, quizId, answers } = parsed.data;
  const subjectRef = ctx.db
    .collection("users")
    .doc(ctx.user.uid)
    .collection("subjects")
    .doc(subjectId);

  const quizSnap = await subjectRef.collection("quizzes").doc(quizId).get();
  if (!quizSnap.exists) {
    return NextResponse.json({ error: "Quiz not found." }, { status: 404 });
  }

  const quizQuestions: Array<{
    topicId: string;
    correctIndex: number;
    explanation: string;
    sourceLabel: string;
  }> = Array.isArray(quizSnap.data()?.questions) ? quizSnap.data()?.questions : [];

  if (quizQuestions.length === 0) {
    return NextResponse.json({ error: "Quiz has no questions." }, { status: 400 });
  }

  let score = 0;
  const results = quizQuestions.map((q, idx) => {
    const chosen = answers[idx] ?? -1;
    const isCorrect = chosen === q.correctIndex;
    if (isCorrect) score++;
    return {
      index: idx,
      topicId: q.topicId,
      chosenIndex: chosen,
      correctIndex: q.correctIndex,
      isCorrect,
      explanation: q.explanation,
      sourceLabel: q.sourceLabel,
    };
  });

  // Update Leitner spaced repetition per tested topic
  const outcomeByTopic = new Map<string, "correct" | "wrong">();
  for (const r of results) {
    const prev = outcomeByTopic.get(r.topicId);
    if (!r.isCorrect) {
      outcomeByTopic.set(r.topicId, "wrong");
    } else if (!prev) {
      outcomeByTopic.set(r.topicId, "correct");
    }
  }

  await Promise.all(
    Array.from(outcomeByTopic.entries()).map(async ([tId, outcome]) => {
      const progRef = subjectRef.collection("progress").doc(tId);
      await ctx.db.runTransaction(async (tx) => {
        const snap = await tx.get(progRef);
        const curBox = Number(snap.data()?.leitnerBox ?? 1);
        const nextLeitner = advanceLeitnerBox(curBox, outcome);
        tx.set(
          progRef,
          {
            status: outcome === "wrong" ? "needs_revision" : "known",
            leitnerBox: nextLeitner.leitnerBox,
            masteryPct: nextLeitner.masteryPct,
            nextReviewAt: Timestamp.fromDate(nextLeitner.nextReviewAt),
            lastReviewedAt: FieldValue.serverTimestamp(),
          },
          { merge: true }
        );
      });
    })
  );

  const attemptRef = subjectRef.collection("quizAttempts").doc();
  await attemptRef.set({
    quizId,
    score,
    total: quizQuestions.length,
    answers,
    createdAt: FieldValue.serverTimestamp(),
  });

  const streakCount = await touchDailyStreak(ctx.db, ctx.user.uid);

  return NextResponse.json({
    ok: true,
    score,
    total: quizQuestions.length,
    streakCount,
    results,
  });
}, "/api/quizzes/attempt");
