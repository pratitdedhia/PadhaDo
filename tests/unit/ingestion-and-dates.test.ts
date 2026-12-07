import JSZip from "jszip";
import { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";
import {
  extractPptxBuffer,
  PptxExtractionError,
} from "@/lib/ingestion/pptx-extract";
import {
  PPTX_MAX_SLIDES,
} from "@/lib/ingestion/pptx-limits";
import {
  buildUploadPageBatches,
  MAX_OCR_IMAGE_BASE64_CHARS,
  MAX_PROCESS_BATCH_BODY_BYTES,
} from "@/lib/ingestion/batch-limits";
import { processBatchSchema } from "@/lib/validation/phase2-3";
import { createSubjectSchema } from "@/lib/validation/schemas";
import { validateOptionalExamDate } from "@/lib/validation/dates";

const mockProcessCtx = vi.hoisted(() => ({
  ocrSpy: vi.fn(async () => "OCR result"),
}));

vi.mock("@/lib/security/api-helpers", async (importOriginal) => {
  const orig = await importOriginal<typeof import("@/lib/security/api-helpers")>();
  return {
    ...orig,
    requireAuthenticatedContext: vi.fn(async () => ({
      user: { uid: "student_ocr", emailVerified: true },
      db: {},
    })),
  };
});

vi.mock("@/lib/ai/gemini", () => ({
  isGeminiConfigured: () => true,
  getAIProvider: () => ({
    ocrImage: mockProcessCtx.ocrSpy,
    embedText: vi.fn(async () => [[0.1, 0.2]]),
    generateJSON: vi.fn(async () => ({})),
  }),
}));

import { POST as processBatchPost } from "@/app/api/documents/[id]/process-batch/route";

describe("Items 8, 9 & 10: PPTX safety, OCR body-size limits, and calendar date validation", () => {
  it("Item 8: extracts valid PPTX slides cleanly", async () => {
    const zip = new JSZip();
    zip.file(
      "ppt/slides/slide1.xml",
      `<p:sld xmlns:p="urn:p" xmlns:a="urn:a"><p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>Unit 1 Intro</a:t></a:r></a:p><a:p><a:r><a:t>BCNF rule &amp; keys</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>`
    );
    zip.file(
      "ppt/slides/slide2.xml",
      `<p:sld xmlns:p="urn:p" xmlns:a="urn:a"><p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>Slide Two</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>`
    );
    const buf = await zip.generateAsync({ type: "arraybuffer" });
    const slides = await extractPptxBuffer(buf);

    expect(slides).toHaveLength(2);
    expect(slides[0].pageNumber).toBe(1);
    expect(slides[0].headingHint).toBe("Unit 1 Intro");
    expect(slides[0].text).toContain("BCNF rule & keys");
    expect(slides[1].text).toBe("Slide Two");
  });

  it("Item 8: rejects malformed ZIPs, slide-count bombs, oversized expanded XML, and aborts cleanly", async () => {
    // 1. Malformed ZIP
    await expect(
      extractPptxBuffer(new TextEncoder().encode("not a valid zip file").buffer)
    ).rejects.toThrow(PptxExtractionError);

    // 2. Oversized single slide (> 1 MB uncompressed XML)
    const bombZip = new JSZip();
    bombZip.file(
      "ppt/slides/slide1.xml",
      `<p:sld><a:t>${"A".repeat(1_200_000)}</a:t></p:sld>`,
      { compression: "DEFLATE" }
    );
    const bombBuf = await bombZip.generateAsync({ type: "arraybuffer" });
    await expect(extractPptxBuffer(bombBuf)).rejects.toThrow(/safety limit/i);

    // 3. Too many slides (> PPTX_MAX_SLIDES)
    const manySlidesZip = new JSZip();
    for (let i = 1; i <= PPTX_MAX_SLIDES + 1; i++) {
      manySlidesZip.file(`ppt/slides/slide${i}.xml`, `<a:t>S${i}</a:t>`);
    }
    const manyBuf = await manySlidesZip.generateAsync({ type: "arraybuffer" });
    await expect(extractPptxBuffer(manyBuf)).rejects.toThrow(/maximum supported/i);

    // 4. Caller AbortSignal cancellation
    const controller = new AbortController();
    controller.abort();
    await expect(
      extractPptxBuffer(new ArrayBuffer(8), { signal: controller.signal })
    ).rejects.toMatchObject({ name: "AbortError" });
  });

  it("Item 9: enforces total OCR batch budget and rejects oversized requests with 413 before base64 decoding", async () => {
    // Client batcher keeps each batch safely below server cap for multiple large scanned pages
    const fakePages = Array.from({ length: 5 }, (_, idx) => ({
      pageNumber: idx + 1,
      text: "",
      ocrImageBase64: "A".repeat(1_600_000), // ~1.2 MB each
      ocrMimeType: "image/jpeg" as const,
    }));
    const batches = buildUploadPageBatches(fakePages);
    expect(batches.length).toBe(5); // Splits into 1-page batches under 2.8 MB target

    // Schema accepts a single page up to MAX_OCR_IMAGE_BASE64_CHARS
    const validSingle = processBatchSchema.safeParse({
      subjectId: "subj_1234",
      batchIndex: 0,
      totalBatches: 1,
      totalPages: 1,
      chunkOffset: 0,
      isFinalBatch: true,
      pages: [
        {
          pageNumber: 1,
          text: "",
          ocrImageBase64: "A".repeat(MAX_OCR_IMAGE_BASE64_CHARS),
          ocrMimeType: "image/jpeg",
        },
      ],
    });
    expect(validSingle.success).toBe(true);

    // Schema rejects cumulative OCR payload > MAX_OCR_BATCH_BASE64_CHARS even when each page fits alone
    const tooLargeCombined = processBatchSchema.safeParse({
      subjectId: "subj_1234",
      batchIndex: 0,
      totalBatches: 1,
      totalPages: 2,
      chunkOffset: 0,
      isFinalBatch: true,
      pages: [
        {
          pageNumber: 1,
          text: "",
          ocrImageBase64: "A".repeat(2_000_000),
          ocrMimeType: "image/jpeg",
        },
        {
          pageNumber: 2,
          text: "",
          ocrImageBase64: "A".repeat(2_000_000),
          ocrMimeType: "image/jpeg",
        },
      ],
    });
    expect(tooLargeCombined.success).toBe(false);

    // Route rejects raw HTTP body > MAX_PROCESS_BATCH_BODY_BYTES with 413 before JSON/OCR
    const hugeBody = JSON.stringify({
      subjectId: "subj_1234",
      batchIndex: 0,
      totalBatches: 1,
      totalPages: 1,
      chunkOffset: 0,
      isFinalBatch: true,
      pages: [
        {
          pageNumber: 1,
          text: "x".repeat(MAX_PROCESS_BATCH_BODY_BYTES + 10_000),
        },
      ],
    });
    const req = new NextRequest("http://localhost/api/documents/doc_1234/process-batch", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: hugeBody,
    });
    const res = await processBatchPost(req, {
      params: Promise.resolve({ id: "doc_1234" }),
    });
    expect(res?.status).toBe(413);
    const json = await res!.json();
    expect(json.code).toBe("PAYLOAD_TOO_LARGE");
    expect(mockProcessCtx.ocrSpy).not.toHaveBeenCalled();
  });

  it("Item 10: rejects impossible calendar dates and accepts real leap days across server schema & client helper", () => {
    const validDates = ["2024-02-29", "2000-02-29", "2000-01-01", "2100-12-31", "2026-11-30"];
    const invalidDates = [
      "2025-02-29", // Non-leap year
      "2100-02-29", // 2100 is not a leap year
      "2026-02-30", // Feb 30 impossible
      "2026-04-31", // April has 30 days
      "2026-13-01", // Month 13 impossible
      "1999-12-31", // Below supported range
      "2101-01-01", // Above supported range
      "2026/05/12", // Wrong format
    ];

    for (const d of validDates) {
      expect(
        createSubjectSchema.safeParse({ name: "DBMS", examDate: d }).success,
        `Expected ${d} to be valid`
      ).toBe(true);
      expect(validateOptionalExamDate(d)).toBeNull();
    }

    for (const d of invalidDates) {
      const serverCheck = createSubjectSchema.safeParse({ name: "DBMS", examDate: d });
      expect(serverCheck.success, `Expected ${d} to fail`).toBe(false);
      const clientMsg = validateOptionalExamDate(d);
      expect(clientMsg).toBeTruthy();
      expect(serverCheck.error?.issues[0]?.message).toBe(clientMsg);
    }
  });
});
