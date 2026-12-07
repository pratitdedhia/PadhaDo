import { describe, expect, it, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import {
  buildTrustedChunkQuizSources,
  groundGeneratedQuizQuestions,
  UNGROUNDED_SOURCE_LABEL,
} from "@/lib/learn/quiz-grounding";
import {
  computeTopicProgressOnQuizAttempt,
  QUIZ_LEITNER_COOLDOWN_MS,
} from "@/lib/analytics/quiz-attempt-policy";

const quizAttemptMock = vi.hoisted(() => {
  const docs = new Map<string, Record<string, unknown>>();
  let queue = Promise.resolve();

  function makeRef(docPath: string): {
    path: string;
    id: string;
    collection: (sub: string) => { doc: (id?: string) => ReturnType<typeof makeRef> };
  } {
    return {
      path: docPath,
      id: docPath.split("/").pop() || "",
      collection(sub: string) {
        return {
          doc(id = `auto_${Math.random().toString(36).slice(2)}`) {
            return makeRef(`${docPath}/${sub}/${id}`);
          },
        };
      },
    };
  }

  return {
    docs,
    reset() {
      docs.clear();
      queue = Promise.resolve();
    },
    db: {
      collection(name: string) {
        return {
          doc(id: string) {
            return makeRef(`${name}/${id}`);
          },
        };
      },
      async runTransaction<T>(fn: (tx: unknown) => Promise<T>): Promise<T> {
        const run = queue.then(async () => {
          const staged = new Map<string, Record<string, unknown>>();
          const tx = {
            async get(ref: { path: string }) {
              const d = docs.get(ref.path);
              return {
                exists: Boolean(d),
                data: () => (d ? { ...d } : undefined),
              };
            },
            set(
              ref: { path: string },
              val: Record<string, unknown>,
              opts?: { merge?: boolean }
            ) {
              const prev = opts?.merge ? docs.get(ref.path) || {} : {};
              staged.set(ref.path, { ...prev, ...val });
            },
            update(ref: { path: string }, val: Record<string, unknown>) {
              const prev = docs.get(ref.path) || {};
              staged.set(ref.path, { ...prev, ...val });
            },
          };
          const out = await fn(tx);
          for (const [k, v] of staged.entries()) {
            docs.set(k, v);
          }
          return out;
        });
        queue = run.then(
          () => undefined,
          () => undefined
        );
        return run;
      },
    },
  };
});

vi.mock("@/lib/security/api-helpers", () => ({
  requireAuthenticatedContext: vi.fn(async () => ({
    user: { uid: "student_1", emailVerified: true },
    db: quizAttemptMock.db,
  })),
}));

vi.mock("@/lib/analytics/streak-server", () => ({
  touchDailyStreak: vi.fn(async () => 1),
}));

import { POST as quizAttemptPost } from "@/app/api/quizzes/attempt/route";

describe("Items 6 & 7: Quiz mastery anti-inflation & trusted citation grounding", () => {
  beforeEach(() => {
    quizAttemptMock.reset();
  });

  it("Item 7: ignores hallucinated filenames/pages, blocks cross-document chunks, and flags missing citations", () => {
    const verifiedDocNamesById = new Map<string, string>([
      ["doc_owned_1", "DBMS_Unit3.pdf"],
    ]);

    const trusted = buildTrustedChunkQuizSources({
      chunks: [
        {
          id: "c0",
          documentId: "doc_owned_1",
          documentName: "FakeNameAttempt.pdf",
          pageNumber: 14,
          headingPath: "Normalization",
          text: "BCNF requires every determinant to be a superkey.",
          similarity: 0.9,
        },
        {
          id: "c_foreign",
          documentId: "doc_other_user_or_subject",
          documentName: "SecretOtherSubject.pdf",
          pageNumber: 99,
          headingPath: "Private",
          text: "Foreign subject text.",
          similarity: 0.9,
        },
      ],
      verifiedDocNamesById,
      isLinked: false,
    });

    // Cross-document/foreign chunk must be excluded completely
    expect(trusted).toHaveLength(1);
    expect(trusted[0].sourceLabel).toBe("DBMS_Unit3.pdf, p. 14");

    const grounded = groundGeneratedQuizQuestions({
      generatedQuestions: [
        {
          topicId: "topic_1",
          prompt: "What is BCNF?",
          options: ["A", "B", "C", "D"],
          correctIndex: 0,
          explanation: "From chunk 0.",
          citedChunkIndex: 0,
        },
        {
          topicId: "topic_1",
          prompt: "Hallucinated citation index",
          options: ["A", "B", "C", "D"],
          correctIndex: 1,
          explanation: "Claims out-of-range chunk.",
          citedChunkIndex: 99,
        },
        {
          topicId: "topic_1",
          prompt: "Missing citation index",
          options: ["A", "B", "C", "D"],
          correctIndex: 2,
          explanation: "No chunk cited.",
          citedChunkIndex: -1,
        },
      ],
      trustedSources: trusted,
      validTopicIds: new Set(["topic_1"]),
      fallbackTopicId: "topic_1",
    });

    expect(grounded[0].isGrounded).toBe(true);
    expect(grounded[0].sourceLabel).toBe("DBMS_Unit3.pdf, p. 14");
    expect(grounded[1].isGrounded).toBe(false);
    expect(grounded[1].sourceLabel).toBe(UNGROUNDED_SOURCE_LABEL);
    expect(grounded[2].isGrounded).toBe(false);
    expect(grounded[2].sourceLabel).toBe(UNGROUNDED_SOURCE_LABEL);
  });

  it("Item 6: computes score server-side, handles idempotent retries vs duplicate 409 retakes, and enforces topic cooldown", async () => {
    quizAttemptMock.docs.set("users/student_1/subjects/subject_1/quizzes/quiz_111", {
      topicIds: ["topic_1", "topic_2"],
      questions: [
        {
          topicId: "topic_1",
          correctIndex: 1,
          explanation: "Option B is right",
          sourceLabel: "DBMS.pdf, p. 2",
          isGrounded: true,
        },
        {
          topicId: "topic_2",
          correctIndex: 2,
          explanation: "Option C is right",
          sourceLabel: "DBMS.pdf, p. 5",
          isGrounded: true,
        },
      ],
    });

    // Mixed right/wrong submission (score = 1/2)
    const firstReq = new NextRequest("http://localhost/api/quizzes/attempt", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Idempotency-Key": "sub-1" },
      body: JSON.stringify({
        subjectId: "subject_1",
        quizId: "quiz_111",
        answers: [1, 0], // Q1 correct, Q2 wrong
      }),
    });
    const firstRes = await quizAttemptPost(firstReq);
    expect(firstRes?.status).toBe(200);
    const firstJson = await firstRes!.json();
    expect(firstJson.score).toBe(1);
    expect(firstJson.total).toBe(2);
    expect(firstJson.alreadySubmitted).toBe(false);

    // topic_1 advanced Box 1 -> Box 2 (mastery 40%); topic_2 reset to Box 1 (mastery 15%)
    const prog1 = quizAttemptMock.docs.get(
      "users/student_1/subjects/subject_1/progress/topic_1"
    );
    const prog2 = quizAttemptMock.docs.get(
      "users/student_1/subjects/subject_1/progress/topic_2"
    );
    expect(prog1?.leitnerBox).toBe(2);
    expect(prog1?.masteryPct).toBe(40);
    expect(prog2?.leitnerBox).toBe(1);
    expect(prog2?.masteryPct).toBe(15);

    // Network retry with same idempotencyKey returns cached 200 without inflating leitnerBox
    const retryReq = new NextRequest("http://localhost/api/quizzes/attempt", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Idempotency-Key": "sub-1" },
      body: JSON.stringify({
        subjectId: "subject_1",
        quizId: "quiz_111",
        answers: [1, 0],
      }),
    });
    const retryRes = await quizAttemptPost(retryReq);
    expect(retryRes?.status).toBe(200);
    const retryJson = await retryRes!.json();
    expect(retryJson.alreadySubmitted).toBe(true);
    expect(retryJson.creditApplied).toBe(false);
    expect(
      quizAttemptMock.docs.get("users/student_1/subjects/subject_1/progress/topic_1")
        ?.leitnerBox
    ).toBe(2);

    // Replay/retake with perfect answers on the same quizId is blocked with 409
    const spoofReq = new NextRequest("http://localhost/api/quizzes/attempt", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Idempotency-Key": "sub-2" },
      body: JSON.stringify({
        subjectId: "subject_1",
        quizId: "quiz_111",
        answers: [1, 2],
      }),
    });
    const spoofRes = await quizAttemptPost(spoofReq);
    expect(spoofRes?.status).toBe(409);
    const spoofJson = await spoofRes!.json();
    expect(spoofJson.code).toBe("QUIZ_ALREADY_SUBMITTED");
    expect(spoofJson.score).toBe(1);

    // Rapid retake across a fresh quiz within 6-hour cooldown cannot raise Box 2 -> 3
    const now = new Date();
    const cooldownOutcome = computeTopicProgressOnQuizAttempt({
      existingData: {
        leitnerBox: 2,
        masteryPct: 40,
        lastQuizCreditAt: now.getTime() - 5 * 60 * 1000, // 5 min ago
      },
      outcome: "correct",
      now,
    });
    expect(cooldownOutcome.cooldownActive).toBe(true);
    expect(cooldownOutcome.creditApplied).toBe(false);
    expect(cooldownOutcome.leitnerBox).toBe(2);

    // Once cooldown has elapsed, correct answer legitimately advances Box 2 -> 3
    const elapsedOutcome = computeTopicProgressOnQuizAttempt({
      existingData: {
        leitnerBox: 2,
        masteryPct: 40,
        lastQuizCreditAt: now.getTime() - QUIZ_LEITNER_COOLDOWN_MS - 1000,
      },
      outcome: "correct",
      now,
    });
    expect(elapsedOutcome.cooldownActive).toBe(false);
    expect(elapsedOutcome.creditApplied).toBe(true);
    expect(elapsedOutcome.leitnerBox).toBe(3);
  });
});
