import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mockState = vi.hoisted(() => ({
  db: null as unknown,
  ai: {
    embedText: vi.fn(),
    generateJSON: vi.fn(),
    ocrImage: vi.fn(),
  },
  searchSubjectChunks: vi.fn(),
  checkDailyQuota: vi.fn(),
  consumeDailyQuota: vi.fn(),
  refundDailyQuota: vi.fn(),
  reserveDailyQuota: vi.fn(),
  reserveMultipleDailyQuotas: vi.fn(),
  commitQuotaReservation: vi.fn(),
  refundQuotaReservation: vi.fn(),
}));

vi.mock("@/lib/security/api-helpers", () => ({
  isValidFirestoreId: (id: string) => /^[A-Za-z0-9_-]{6,128}$/.test(id),
  requireAuthenticatedContext: vi.fn(async () => ({
    user: { uid: "student-1" },
    db: mockState.db,
  })),
}));

vi.mock("@/lib/ai/gemini", () => ({
  isGeminiConfigured: () => true,
  getAIProvider: () => mockState.ai,
}));

vi.mock("@/lib/vector/search", () => {
  class VectorIndexNotReadyError extends Error {
    public readonly publicMessage = "Search index is not ready";
    constructor() {
      super("Search index is not ready");
      this.name = "VectorIndexNotReadyError";
    }
  }
  return {
    VectorIndexNotReadyError,
    searchSubjectChunks: mockState.searchSubjectChunks,
  };
});

vi.mock("@/lib/security/rate-limit", () => {
  const DAILY_CAPS = {
    uploadsCount: 60,
    ocrPages: 400,
    embeddingCalls: 600,
    lessonGenerations: 100,
    publishesCount: 3,
  };
  const UNVERIFIED_DAILY_CAPS = {
    uploadsCount: 30,
    ocrPages: 200,
    embeddingCalls: 300,
    lessonGenerations: 50,
    publishesCount: 0,
  };
  return {
    DAILY_CAPS,
    UNVERIFIED_DAILY_CAPS,
    getEffectiveDailyCaps: (emailVerified: boolean) =>
      emailVerified ? DAILY_CAPS : UNVERIFIED_DAILY_CAPS,
    checkDailyQuota: mockState.checkDailyQuota,
    consumeDailyQuota: mockState.consumeDailyQuota,
    refundDailyQuota: mockState.refundDailyQuota,
    reserveDailyQuota: mockState.reserveDailyQuota,
    reserveMultipleDailyQuotas: mockState.reserveMultipleDailyQuotas,
    commitQuotaReservation: mockState.commitQuotaReservation,
    refundQuotaReservation: mockState.refundQuotaReservation,
    QUOTA_EXCEEDED_CODE: "QUOTA_EXCEEDED",
    quotaExceededResponse: (msg = "Daily limit reached") =>
      new Response(JSON.stringify({ error: msg, code: "QUOTA_EXCEEDED" }), {
        status: 429,
        headers: { "Content-Type": "application/json" },
      }),
  };
});

import { POST as lessonPost } from "@/app/api/learn/lesson/route";
import { POST as processBatchPost } from "@/app/api/documents/[id]/process-batch/route";
import { POST as documentsPost } from "@/app/api/documents/route";
import { isCachedLessonExpired } from "@/lib/learn/lesson-helpers";
import { segmentPyqText } from "@/lib/ingestion/pyq-segments";
import { commitChunkedBatch } from "@/lib/analytics/recompute-server";

describe("Review finding integrations & routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockState.checkDailyQuota.mockResolvedValue({ allowed: true, used: 0, limit: 100 });
    mockState.consumeDailyQuota.mockResolvedValue({ allowed: true, used: 1 });
    mockState.refundDailyQuota.mockResolvedValue(0);
    mockState.reserveDailyQuota.mockImplementation(
      async (uid: string, kind: string, amount: number, limit = 100) => ({
        id: `res_${kind}`,
        uid,
        dateKey: "2026-12-07",
        kind,
        amount,
        limit,
        used: amount,
        allowed: true,
        charged: true,
      })
    );
    mockState.reserveMultipleDailyQuotas.mockImplementation(
      async (uid: string, items: Array<{ kind: string; amount: number; limit?: number }>) =>
        items.map((it) => ({
          id: `res_${it.kind}`,
          uid,
          dateKey: "2026-12-07",
          kind: it.kind,
          amount: it.amount,
          limit: it.limit ?? 100,
          used: it.amount,
          allowed: true,
          charged: true,
        }))
    );
    mockState.commitQuotaReservation.mockResolvedValue(undefined);
    mockState.refundQuotaReservation.mockResolvedValue(0);
  });

  it("Item 3: skips AI when no chunk meets minimum similarity threshold", async () => {
    mockState.ai.embedText.mockResolvedValue([[1, 0, 0]]);
    mockState.searchSubjectChunks.mockResolvedValue([
      {
        id: "c1",
        documentId: "d1",
        documentName: "Notes.pdf",
        documentKind: "notes",
        pageNumber: 3,
        headingPath: "Other topic",
        text: "Unrelated text",
        similarity: 0.12,
      },
    ]);

    const lessonSetSpy = vi.fn().mockResolvedValue(undefined);
    const subjectRef = {
      get: vi.fn().mockResolvedValue({ exists: true, data: () => ({ name: "DBMS" }) }),
      collection: (name: string) => {
        if (name === "topics") {
          return {
            doc: () => ({
              get: vi.fn().mockResolvedValue({
                exists: true,
                data: () => ({ title: "BCNF Normalization" }),
              }),
            }),
          };
        }
        if (name === "lessons") {
          return {
            doc: () => ({
              get: vi.fn().mockResolvedValue({ exists: false }),
              set: lessonSetSpy,
            }),
          };
        }
        if (name === "questions") {
          return {
            where: () => ({ get: vi.fn().mockResolvedValue({ docs: [] }) }),
          };
        }
        return {};
      },
    };
    mockState.db = {
      collection: () => ({
        doc: () => ({
          collection: () => ({
            doc: () => subjectRef,
          }),
        }),
      }),
    };

    const req = new NextRequest("http://localhost:3000/api/learn/lesson", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ subjectId: "subject_1", topicId: "topic_1" }),
    });

    const res = await lessonPost(req);
    expect(res).toBeDefined();
    if (!res) throw new Error("Expected response");
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.lesson.insufficientMaterial).toBe(true);
    expect(json.lesson.sourceCitations).toEqual([]);
    expect(mockState.ai.generateJSON).not.toHaveBeenCalled();
    expect(lessonSetSpy).toHaveBeenCalledTimes(1);
    expect(lessonSetSpy.mock.calls[0][0].expiresAt).toBeDefined();
  });

  it("Item 3: returns no citations instead of defaulting to chunk 0 when AI cites nothing", async () => {
    mockState.ai.embedText.mockResolvedValue([[1, 0, 0]]);
    mockState.searchSubjectChunks.mockResolvedValue([
      {
        id: "c1",
        documentId: "d1",
        documentName: "Notes.pdf",
        documentKind: "notes",
        pageNumber: 5,
        headingPath: "BCNF",
        text: "Every determinant in BCNF is a superkey.",
        similarity: 0.89,
      },
    ]);
    mockState.ai.generateJSON.mockResolvedValue({
      title: "BCNF Normalization",
      insufficientMaterial: false,
      simpleExplanation:
        "A relation is in BCNF when every non-trivial dependency has a superkey determinant.",
      examAnswer: "For X -> Y, X must be a superkey.",
      visualAid: { kind: "none", label: "", content: "" },
      citedChunkIndexes: [],
    });

    const lessonSetSpy = vi.fn().mockResolvedValue(undefined);
    const subjectRef = {
      get: vi.fn().mockResolvedValue({ exists: true, data: () => ({ name: "DBMS" }) }),
      collection: (name: string) => {
        if (name === "topics") {
          return {
            doc: () => ({
              get: vi.fn().mockResolvedValue({
                exists: true,
                data: () => ({ title: "BCNF Normalization" }),
              }),
            }),
          };
        }
        if (name === "lessons") {
          return {
            doc: () => ({
              get: vi.fn().mockResolvedValue({ exists: false }),
              set: lessonSetSpy,
            }),
          };
        }
        if (name === "questions") {
          return {
            where: () => ({ get: vi.fn().mockResolvedValue({ docs: [] }) }),
          };
        }
        return {};
      },
    };
    mockState.db = {
      collection: () => ({
        doc: () => ({
          collection: () => ({
            doc: () => subjectRef,
          }),
        }),
      }),
    };

    const req = new NextRequest("http://localhost:3000/api/learn/lesson", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ subjectId: "subject_1", topicId: "topic_1" }),
    });

    const res = await lessonPost(req);
    expect(res).toBeDefined();
    if (!res) throw new Error("Expected response");
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(mockState.ai.generateJSON).toHaveBeenCalledTimes(1);
    expect(json.lesson.sourceCitations).toEqual([]);
  });

  it("Item 2: expires cached insufficientMaterial lessons quickly and invalidates caches when notes become ready", async () => {
    expect(
      isCachedLessonExpired({
        insufficientMaterial: true,
        expiresAt: Date.now() - 1000,
      })
    ).toBe(true);
    expect(
      isCachedLessonExpired({
        insufficientMaterial: true,
        expiresAt: Date.now() + 60_000,
      })
    ).toBe(false);
    expect(
      isCachedLessonExpired({
        insufficientMaterial: false,
      })
    ).toBe(false);

    const deletedRefs: string[] = [];
    const makeBatch = () => ({
      set: vi.fn(),
      update: vi.fn(),
      delete: vi.fn((ref: { id?: string }) => {
        deletedRefs.push(ref.id ?? "unknown");
      }),
      commit: vi.fn().mockResolvedValue(undefined),
    });

    mockState.ai.embedText.mockResolvedValue([[0.5, 0.5, 0]]);
    const subjectRef = {
      collection: (name: string) => {
        if (name === "documents") {
          return {
            doc: () => ({
              get: vi.fn().mockResolvedValue({
                exists: true,
                data: () => ({
                  kind: "notes",
                  originalName: "Unit3.pdf",
                  paperYear: null,
                }),
              }),
            }),
          };
        }
        if (name === "jobs") {
          return { doc: () => ({}) };
        }
        if (name === "chunks") {
          return { doc: (id: string) => ({ id }) };
        }
        if (name === "lessons") {
          return {
            get: vi.fn().mockResolvedValue({
              docs: [{ ref: { id: "lesson_insufficient_1" } }],
            }),
          };
        }
        if (name === "quizzes") {
          return {
            get: vi.fn().mockResolvedValue({
              docs: [{ ref: { id: "quiz_1" } }],
            }),
          };
        }
        return {};
      },
    };
    mockState.db = {
      batch: () => makeBatch(),
      collection: () => ({
        doc: () => ({
          collection: () => ({
            doc: () => subjectRef,
          }),
        }),
      }),
    };

    const req = new NextRequest(
      "http://localhost:3000/api/documents/doc_notes_1/process-batch",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          subjectId: "subject_1",
          batchIndex: 1,
          totalBatches: 2,
          totalPages: 2,
          chunkOffset: 1,
          isFinalBatch: true,
          pages: [
            {
              pageNumber: 2,
              text: "BCNF requires every determinant to be a superkey in relational schemas.",
              headingHint: "Normalization",
            },
          ],
        }),
      }
    );

    const res = await processBatchPost(req, {
      params: Promise.resolve({ id: "doc_notes_1" }),
    });
    expect(res).toBeDefined();
    if (!res) throw new Error("Expected response");
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.status).toBe("ready");
    expect(deletedRefs).toContain("lesson_insufficient_1");
    expect(deletedRefs).toContain("quiz_1");
  });

  it("Item 5: registers a 25 MB PDF upload using only a 16 KB header payload", async () => {
    const headerBytes = new Uint8Array(16 * 1024);
    headerBytes.set(Buffer.from("%PDF-1.7\n1 0 obj\n", "ascii"), 0);
    const headerBase64 = Buffer.from(headerBytes).toString("base64");

    const docSet = vi.fn();
    const subjectRef = {
      get: vi.fn().mockResolvedValue({ exists: true, data: () => ({ name: "OS" }) }),
      collection: (name: string) => {
        if (name === "documents") {
          return {
            doc: () => ({ id: "doc_25mb" }),
          };
        }
        if (name === "jobs") {
          return { doc: () => ({ id: "job_25mb" }) };
        }
        return {};
      },
    };

    mockState.db = {
      collection: () => ({
        doc: () => ({
          get: vi.fn().mockResolvedValue({
            exists: true,
            data: () => ({ rightsAcceptedAt: true }),
          }),
          set: vi.fn(),
          collection: () => ({
            doc: () => subjectRef,
          }),
        }),
      }),
      runTransaction: async (
        fn: (tx: {
          get: () => Promise<{ size: number }>;
          set: (ref: unknown, data: unknown) => void;
          update: () => void;
        }) => Promise<void>
      ) => {
        await fn({
          get: async () => ({ size: 0 }),
          set: docSet,
          update: vi.fn(),
        });
      },
    };

    const body = JSON.stringify({
      subjectId: "subject_1",
      kind: "notes",
      originalName: "LargeTextbook.pdf",
      sizeBytes: 25 * 1024 * 1024,
      declaredKind: "pdf",
      rightsConfirmed: true,
      headerBase64,
    });
    // Ensure request body stays tiny (~22 KB) for a 25 MB file
    expect(Buffer.byteLength(body, "utf8")).toBeLessThan(32 * 1024);

    const req = new NextRequest("http://localhost:3000/api/documents", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
    });

    const res = await documentsPost(req);
    expect(res).toBeDefined();
    if (!res) throw new Error("Expected response");
    const json = await res.json();

    expect(res.status).toBe(201);
    expect(json.document.sizeBytes).toBe(25 * 1024 * 1024);
    expect(docSet).toHaveBeenCalled();
  });

  it("Items 7 & 8: segments PYQ papers > 28,000 chars and chunks batch commits <= 400 ops", async () => {
    const longPaper = Array.from({ length: 10 }, (_, i) =>
      `[Page ${i + 1}]\n${"Q".repeat(3500)}`
    ).join("\n\n");
    expect(longPaper.length).toBeGreaterThan(28000);
    const segments = segmentPyqText(longPaper, 24000);
    expect(segments.length).toBeGreaterThan(1);
    expect(segments.every((s) => s.length <= 24000)).toBe(true);

    const commitCounts: number[] = [];
    const fakeDb = {
      batch: () => {
        let count = 0;
        return {
          delete: () => {
            count += 1;
          },
          commit: async () => {
            commitCounts.push(count);
          },
        };
      },
    };

    const ops = Array.from({ length: 850 }, () => (b: { delete: (ref: unknown) => void }) => {
      b.delete({});
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await commitChunkedBatch(fakeDb as any, ops as any);
    expect(commitCounts).toEqual([400, 400, 50]);
  });
});
