import { NextResponse, type NextRequest } from "next/server";
import { FieldValue, Timestamp } from "firebase-admin/firestore";
import { withApiErrorHandler } from "@/lib/security/api-error";
import { requireAuthenticatedContext } from "@/lib/security/api-helpers";
import { quizAttemptSchema } from "@/lib/validation/phase4-5";
import { touchDailyStreak } from "@/lib/analytics/streak-server";
import { computeTopicProgressOnQuizAttempt } from "@/lib/analytics/quiz-attempt-policy";
import { UNGROUNDED_SOURCE_LABEL } from "@/lib/learn/quiz-grounding";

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

  const { subjectId, quizId, answers, idempotencyKey } = parsed.data;
  const headerIdemKey =
    request.headers.get("x-idempotency-key") ||
    request.headers.get("idempotency-key") ||
    idempotencyKey ||
    null;

  const subjectRef = ctx.db
    .collection("users")
    .doc(ctx.user.uid)
    .collection("subjects")
    .doc(subjectId);
  const quizRef = subjectRef.collection("quizzes").doc(quizId);
  const attemptRef = subjectRef.collection("quizAttempts").doc(quizId);

  const txOutcome = await ctx.db.runTransaction(async (tx) => {
    const [quizSnap, existingAttemptSnap] = await Promise.all([
      tx.get(quizRef),
      tx.get(attemptRef),
    ]);

    if (!quizSnap.exists) {
      return { kind: "not_found" as const };
    }

    const quizQuestions: Array<{
      topicId: string;
      correctIndex: number;
      explanation: string;
      sourceLabel: string;
      isGrounded?: boolean;
    }> = Array.isArray(quizSnap.data()?.questions) ? quizSnap.data()?.questions : [];

    if (quizQuestions.length === 0) {
      return { kind: "no_questions" as const };
    }

    if (existingAttemptSnap.exists || Boolean(quizSnap.data()?.attemptedAt)) {
      const prev = existingAttemptSnap.data() || {};
      const prevAnswers = Array.isArray(prev.answers) ? prev.answers : [];
      const prevScore = Number(prev.score ?? 0);
      const prevTotal = Number(prev.total ?? quizQuestions.length);
      const prevResults = Array.isArray(prev.results)
        ? prev.results
        : quizQuestions.map((q, idx) => {
            const chosen = Number(prevAnswers[idx] ?? -1);
            return {
              index: idx,
              topicId: q.topicId,
              chosenIndex: chosen,
              correctIndex: q.correctIndex,
              isCorrect: chosen === q.correctIndex,
              explanation: q.explanation,
              sourceLabel: q.sourceLabel || UNGROUNDED_SOURCE_LABEL,
              isGrounded: q.isGrounded !== false,
            };
          });

      const isIdempotentRetry =
        Boolean(headerIdemKey && prev.idempotencyKey === headerIdemKey);

      return {
        kind: isIdempotentRetry ? ("idempotent_replay" as const) : ("already_submitted" as const),
        score: prevScore,
        total: prevTotal,
        results: prevResults,
      };
    }

    if (answers.length !== quizQuestions.length) {
      return {
        kind: "answer_length_mismatch" as const,
        expected: quizQuestions.length,
      };
    }

    let score = 0;
    const results = quizQuestions.map((q, idx) => {
      const chosen = answers[idx];
      const isCorrect = chosen === q.correctIndex;
      if (isCorrect) score++;
      return {
        index: idx,
        topicId: q.topicId,
        chosenIndex: chosen,
        correctIndex: q.correctIndex,
        isCorrect,
        explanation: q.explanation,
        sourceLabel: q.sourceLabel || UNGROUNDED_SOURCE_LABEL,
        isGrounded: q.isGrounded !== false,
      };
    });

    const outcomeByTopic = new Map<string, "correct" | "wrong">();
    for (const r of results) {
      const prev = outcomeByTopic.get(r.topicId);
      if (!r.isCorrect) {
        outcomeByTopic.set(r.topicId, "wrong");
      } else if (!prev) {
        outcomeByTopic.set(r.topicId, "correct");
      }
    }

    const topicIdsList = Array.from(outcomeByTopic.keys());
    const progRefs = topicIdsList.map((tId) =>
      subjectRef.collection("progress").doc(tId)
    );
    const progSnaps = await Promise.all(progRefs.map((ref) => tx.get(ref)));

    let anyCreditApplied = false;
    let cooldownTopicsCount = 0;
    const now = new Date();

    for (let i = 0; i < topicIdsList.length; i++) {
      const tId = topicIdsList[i];
      const outcome = outcomeByTopic.get(tId)!;
      const progSnap = progSnaps[i];
      const existingData = progSnap.exists
        ? (progSnap.data() as Record<string, unknown>)
        : undefined;
      const computed = computeTopicProgressOnQuizAttempt({
        existingData,
        outcome,
        now,
      });

      if (computed.creditApplied) anyCreditApplied = true;
      if (computed.cooldownActive) cooldownTopicsCount += 1;

      const progPayload: Record<string, unknown> = {
        status: computed.status,
        leitnerBox: computed.leitnerBox,
        masteryPct: computed.masteryPct,
        nextReviewAt: Timestamp.fromDate(computed.nextReviewAt),
        lastReviewedAt: FieldValue.serverTimestamp(),
      };
      if (outcome === "correct" && computed.creditApplied) {
        progPayload.lastQuizCreditAt = FieldValue.serverTimestamp();
      }

      tx.set(progRefs[i], progPayload, { merge: true });
    }

    tx.set(attemptRef, {
      quizId,
      score,
      total: quizQuestions.length,
      answers,
      results,
      creditApplied: anyCreditApplied,
      cooldownTopicsCount,
      idempotencyKey: headerIdemKey,
      createdAt: FieldValue.serverTimestamp(),
    });

    tx.update(quizRef, {
      attemptedAt: FieldValue.serverTimestamp(),
      lastAttemptScore: score,
    });

    return {
      kind: "graded" as const,
      score,
      total: quizQuestions.length,
      results,
      creditApplied: anyCreditApplied,
      cooldownActive: cooldownTopicsCount > 0,
    };
  });

  if (txOutcome.kind === "not_found") {
    return NextResponse.json({ error: "Quiz not found." }, { status: 404 });
  }
  if (txOutcome.kind === "no_questions") {
    return NextResponse.json({ error: "Quiz has no questions." }, { status: 400 });
  }
  if (txOutcome.kind === "answer_length_mismatch") {
    return NextResponse.json(
      { error: `Answer all ${txOutcome.expected} questions before submitting.` },
      { status: 400 }
    );
  }
  if (txOutcome.kind === "idempotent_replay") {
    return NextResponse.json({
      ok: true,
      alreadySubmitted: true,
      creditApplied: false,
      score: txOutcome.score,
      total: txOutcome.total,
      results: txOutcome.results,
    });
  }
  if (txOutcome.kind === "already_submitted") {
    return NextResponse.json(
      {
        error:
          "This quiz has already been submitted. Generate a new check-in quiz later to continue revising.",
        code: "QUIZ_ALREADY_SUBMITTED",
        alreadySubmitted: true,
        creditApplied: false,
        score: txOutcome.score,
        total: txOutcome.total,
        results: txOutcome.results,
      },
      { status: 409 }
    );
  }

  const streakCount = await touchDailyStreak(ctx.db, ctx.user.uid);

  return NextResponse.json({
    ok: true,
    alreadySubmitted: false,
    creditApplied: txOutcome.creditApplied,
    cooldownActive: txOutcome.cooldownActive,
    score: txOutcome.score,
    total: txOutcome.total,
    streakCount,
    results: txOutcome.results,
  });
}, "/api/quizzes/attempt");
