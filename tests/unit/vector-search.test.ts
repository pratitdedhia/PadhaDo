import { afterEach, describe, expect, it, vi } from "vitest";
import {
  searchSubjectChunks,
  VectorIndexNotReadyError,
} from "@/lib/vector/search";

describe("Vector search error handling and emulator fallback", () => {
  const originalEmulator = process.env.FIRESTORE_EMULATOR_HOST;
  const originalAllowFallback = process.env.ALLOW_EMULATOR_VECTOR_FALLBACK;

  afterEach(() => {
    vi.restoreAllMocks();
    if (originalEmulator === undefined) {
      delete process.env.FIRESTORE_EMULATOR_HOST;
    } else {
      process.env.FIRESTORE_EMULATOR_HOST = originalEmulator;
    }
    if (originalAllowFallback === undefined) {
      delete process.env.ALLOW_EMULATOR_VECTOR_FALLBACK;
    } else {
      process.env.ALLOW_EMULATOR_VECTOR_FALLBACK = originalAllowFallback;
    }
  });

  it("logs server error and throws VectorIndexNotReadyError when findNearest fails outside emulator", async () => {
    delete process.env.FIRESTORE_EMULATOR_HOST;
    delete process.env.ALLOW_EMULATOR_VECTOR_FALLBACK;

    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const mockChunksCol = {
      where: vi.fn().mockReturnThis(),
      findNearest: vi.fn(() => ({
        get: vi.fn().mockRejectedValue(new Error("Missing Firestore vector index")),
      })),
    };
    const mockDb = {
      collection: () => ({
        doc: () => ({
          collection: () => ({
            doc: () => ({
              collection: () => mockChunksCol,
            }),
          }),
        }),
      }),
    };

    await expect(
      searchSubjectChunks({
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        db: mockDb as any,
        uid: "u1",
        subjectId: "subj1",
        queryEmbedding: [1, 0, 0],
        limit: 5,
      })
    ).rejects.toThrowError(VectorIndexNotReadyError);

    try {
      await searchSubjectChunks({
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        db: mockDb as any,
        uid: "u1",
        subjectId: "subj1",
        queryEmbedding: [1, 0, 0],
        limit: 5,
      });
    } catch (err) {
      expect(err).toBeInstanceOf(VectorIndexNotReadyError);
      expect((err as VectorIndexNotReadyError).publicMessage).toBe(
        "Search index is not ready"
      );
    }

    expect(consoleSpy).toHaveBeenCalled();
  });

  it("uses pre-limit documentKind filter and paginates only when emulator fallback is enabled", async () => {
    process.env.FIRESTORE_EMULATOR_HOST = "127.0.0.1:8080";
    vi.spyOn(console, "error").mockImplementation(() => {});

    const trace: string[] = [];
    const page1Docs = Array.from({ length: 200 }, (_, i) => ({
      id: `doc_p1_${i}`,
      data: () => ({
        documentId: "d1",
        documentName: "Notes.pdf",
        documentKind: "notes",
        pageNumber: i + 1,
        headingPath: null,
        text: `Chunk ${i}`,
        embedding: [0.1, 0.9, 0],
      }),
    }));
    const page2Docs = [
      {
        id: "doc_p2_best",
        data: () => ({
          documentId: "d1",
          documentName: "Notes.pdf",
          documentKind: "notes",
          pageNumber: 201,
          headingPath: "Best match",
          text: "Exact vector match on page 2",
          embedding: [1, 0, 0],
        }),
      },
    ];

    let pageFetchCount = 0;
    const queryChain: Record<string, unknown> = {
      where: vi.fn((field: string, op: string, val: unknown) => {
        trace.push(`where:${field}${op}${String(val)}`);
        return queryChain;
      }),
      findNearest: vi.fn(() => ({
        get: vi.fn().mockRejectedValue(new Error("Vector index unsupported in emulator")),
      })),
      limit: vi.fn((n: number) => {
        trace.push(`limit:${n}`);
        return queryChain;
      }),
      startAfter: vi.fn((cursor: { id?: string }) => {
        trace.push(`startAfter:${cursor?.id ?? ""}`);
        return queryChain;
      }),
      get: vi.fn().mockImplementation(async () => {
        pageFetchCount += 1;
        return {
          empty: false,
          docs: pageFetchCount === 1 ? page1Docs : page2Docs,
        };
      }),
    };

    const mockDb = {
      collection: () => ({
        doc: () => ({
          collection: () => ({
            doc: () => ({
              collection: () => queryChain,
            }),
          }),
        }),
      }),
    };

    const results = await searchSubjectChunks({
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      db: mockDb as any,
      uid: "u1",
      subjectId: "subj1",
      queryEmbedding: [1, 0, 0],
      limit: 3,
      kindFilter: "notes",
    });

    // Ensure documentKind filter is applied before limit and pagination continues after 200 docs
    const whereIdx = trace.indexOf("where:documentKind==notes");
    const limitIdx = trace.indexOf("limit:200");
    expect(whereIdx).toBeGreaterThanOrEqual(0);
    expect(limitIdx).toBeGreaterThan(whereIdx);
    expect(trace).toContain("startAfter:doc_p1_199");
    expect(pageFetchCount).toBe(2);
    expect(results[0].id).toBe("doc_p2_best");
    expect(results[0].similarity).toBeCloseTo(1, 5);
  });
});
