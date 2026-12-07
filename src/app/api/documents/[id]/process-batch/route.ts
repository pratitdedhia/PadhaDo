import { NextResponse, type NextRequest } from "next/server";
import { FieldValue, type WriteBatch } from "firebase-admin/firestore";
import { withApiErrorHandler } from "@/lib/security/api-error";
import {
  isValidFirestoreId,
  requireAuthenticatedContext,
} from "@/lib/security/api-helpers";
import {
  commitQuotaReservation,
  getEffectiveDailyCaps,
  quotaExceededResponse,
  refundQuotaReservation,
  reserveDailyQuota,
  type QuotaReservation,
} from "@/lib/security/rate-limit";
import { getAIProvider, isGeminiConfigured } from "@/lib/ai/gemini";
import { chunkExtractedPages, type ExtractedPageInput } from "@/lib/ingestion/chunker";
import { detectPaperYearFromText } from "@/lib/ingestion/year-detector";
import { processBatchSchema } from "@/lib/validation/phase2-3";
import { MAX_PROCESS_BATCH_BODY_BYTES } from "@/lib/ingestion/batch-limits";
import { sanitizePlainText } from "@/lib/security/sanitize";
import {
  commitChunkedBatch,
  invalidateSubjectStudyCaches,
} from "@/lib/analytics/recompute-server";

export const POST = withApiErrorHandler(async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id: documentId } = await context.params;
  if (!isValidFirestoreId(documentId)) {
    return NextResponse.json({ error: "Document not found." }, { status: 404 });
  }

  const ctx = await requireAuthenticatedContext(request, {
    scope: "doc_process_batch",
    maxPerIp: 60,
    maxPerUser: 45,
    windowSeconds: 60,
  });
  if ("errorResponse" in ctx) return ctx.errorResponse;
  const dailyCaps = getEffectiveDailyCaps(ctx.user.emailVerified);

  if (!isGeminiConfigured()) {
    return NextResponse.json(
      { error: "AI processing is not available right now. Please try again later." },
      { status: 503 }
    );
  }

  const declaredLength = Number(request.headers.get("content-length") || "0");
  if (Number.isFinite(declaredLength) && declaredLength > MAX_PROCESS_BATCH_BODY_BYTES) {
    return NextResponse.json(
      {
        error:
          "This upload batch is too large for a single request. Please retry with fewer scanned pages per batch.",
        code: "PAYLOAD_TOO_LARGE",
      },
      { status: 413 }
    );
  }

  let rawBody = "";
  let body: unknown;

  try {
    rawBody = await request.text();
  } catch {
    return NextResponse.json({ error: "Invalid request payload." }, { status: 400 });
  }

  if (Buffer.byteLength(rawBody, "utf8") > MAX_PROCESS_BATCH_BODY_BYTES) {
    return NextResponse.json(
      {
        error:
          "This upload batch is too large for a single request. Please retry with fewer scanned pages per batch.",
        code: "PAYLOAD_TOO_LARGE",
      },
      { status: 413 }
    );
  }

  try {
    body = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: "Invalid request payload." }, { status: 400 });
  }

  const parsed = processBatchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid batch payload." },
      { status: 400 }
    );
  }

  const {
    subjectId,
    batchIndex,
    totalBatches,
    totalPages,
    chunkOffset,
    isFinalBatch,
    pages,
  } = parsed.data;

  const subjectRef = ctx.db
    .collection("users")
    .doc(ctx.user.uid)
    .collection("subjects")
    .doc(subjectId);
  const docRef = subjectRef.collection("documents").doc(documentId);
  const jobRef = subjectRef.collection("jobs").doc(`doc_${documentId}_init`);

  const docSnap = await docRef.get();
  if (!docSnap.exists) {
    return NextResponse.json({ error: "Document not found." }, { status: 404 });
  }
  if (typeof subjectRef.get === "function") {
    const subjSnap = await subjectRef.get();
    if (subjSnap.exists && subjSnap.data()?.sourceType === "linked") {
      return NextResponse.json(
        { error: "Linked library subjects are read-only." },
        { status: 403 }
      );
    }
  }
  const docData = docSnap.data() || {};
  const documentName = String(docData.originalName ?? "document");
  const documentKind = (docData.kind === "pyq" ? "pyq" : "notes") as "notes" | "pyq";

  const idempotencyKey =
    request.headers.get("x-idempotency-key") ||
    request.headers.get("idempotency-key") ||
    undefined;

  const ocrNeededCount = pages.reduce((acc, p) => {
    const clean = sanitizePlainText(p.text, 40000);
    return clean.replace(/\s+/g, "").length < 25 && p.ocrImageBase64 && p.ocrMimeType
      ? acc + 1
      : acc;
  }, 0);

  let ocrReservation: QuotaReservation | null = null;
  let embedReservation: QuotaReservation | null = null;

  try {
    // On first batch, clear any prior chunks from an earlier interrupted run
    if (batchIndex === 0) {
      const staleSnap = await subjectRef
        .collection("chunks")
        .where("documentId", "==", documentId)
        .get();
      if (!staleSnap.empty) {
        await commitChunkedBatch(
          ctx.db,
          staleSnap.docs.map((d) => (b: WriteBatch) => b.delete(d.ref))
        );
      }
      await docRef.update({
        status: "processing",
        errorMessage: null,
        updatedAt: FieldValue.serverTimestamp(),
      });
    }

    if (ocrNeededCount > 0) {
      ocrReservation = await reserveDailyQuota(
        ctx.user.uid,
        "ocrPages",
        ocrNeededCount,
        dailyCaps.ocrPages,
        { idempotencyKey: idempotencyKey ? `${idempotencyKey}:ocr` : undefined }
      );
      if (!ocrReservation.allowed) {
        throw new Error("DAILY_OCR_LIMIT");
      }
    }

    const ai = getAIProvider();
    const resolvedPages: ExtractedPageInput[] = [];

    for (const p of pages) {
      let pageText = sanitizePlainText(p.text, 40000);
      if (pageText.replace(/\s+/g, "").length < 25 && p.ocrImageBase64 && p.ocrMimeType) {
        const ocrText = await ai.ocrImage(p.ocrImageBase64, p.ocrMimeType);
        pageText = sanitizePlainText(ocrText, 40000);
      }
      if (pageText.length > 0) {
        resolvedPages.push({
          pageNumber: p.pageNumber,
          text: pageText,
          headingHint: p.headingHint ? sanitizePlainText(p.headingHint, 140) : null,
        });
      }
    }

    const chunks = chunkExtractedPages(resolvedPages, chunkOffset);
    let vectors: number[][] = [];

    if (chunks.length > 0) {
      embedReservation = await reserveDailyQuota(
        ctx.user.uid,
        "embeddingCalls",
        1,
        dailyCaps.embeddingCalls,
        { idempotencyKey: idempotencyKey ? `${idempotencyKey}:embed` : undefined }
      );
      if (!embedReservation.allowed) {
        throw new Error("DAILY_EMBEDDING_LIMIT");
      }
      vectors = await ai.embedText(chunks.map((c) => c.text));
    }

    let detectedPaperYear: number | null =
      typeof docData.paperYear === "number" ? docData.paperYear : null;

    if (documentKind === "pyq" && detectedPaperYear === null && resolvedPages.length > 0) {
      const combinedHeader = resolvedPages
        .slice(0, 2)
        .map((p) => p.text)
        .join("\n");
      detectedPaperYear = detectPaperYearFromText(combinedHeader, documentName);
    }

    const writeBatch = ctx.db.batch();
    chunks.forEach((chunk, idx) => {
      const chunkRef = subjectRef
        .collection("chunks")
        .doc(`${documentId}_${chunk.chunkIndex}`);
      writeBatch.set(chunkRef, {
        documentId,
        documentName,
        documentKind,
        chunkIndex: chunk.chunkIndex,
        pageNumber: chunk.pageNumber,
        headingPath: chunk.headingPath,
        text: chunk.text,
        tokenCount: chunk.tokenCount,
        embedding: FieldValue.vector(vectors[idx]),
        createdAt: FieldValue.serverTimestamp(),
      });
    });

    const progressPct = isFinalBatch
      ? 100
      : Math.min(95, Math.round(((batchIndex + 1) / totalBatches) * 100));

    writeBatch.set(
      jobRef,
      {
        documentId,
        stage: isFinalBatch ? "completed" : "embedding",
        cursor: batchIndex + 1,
        totalUnits: totalBatches,
        progressPct,
        status: isFinalBatch ? "completed" : "processing",
        lastError: null,
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );

    if (detectedPaperYear !== null && docData.paperYear !== detectedPaperYear) {
      writeBatch.update(docRef, {
        paperYear: detectedPaperYear,
        updatedAt: FieldValue.serverTimestamp(),
      });
    }

    if (isFinalBatch) {
      writeBatch.update(docRef, {
        status: "ready",
        pageCount: totalPages,
        errorMessage: null,
        updatedAt: FieldValue.serverTimestamp(),
      });
    }

    await writeBatch.commit();

    await Promise.all([
      commitQuotaReservation(ocrReservation),
      commitQuotaReservation(embedReservation),
    ]);

    if (isFinalBatch && documentKind === "notes") {
      await invalidateSubjectStudyCaches({
        db: ctx.db,
        uid: ctx.user.uid,
        subjectId,
      });
    }

    return NextResponse.json({
      ok: true,
      chunksWritten: chunks.length,
      nextChunkOffset: chunkOffset + chunks.length,
      progressPct,
      paperYear: detectedPaperYear,
      status: isFinalBatch ? "ready" : "processing",
    });
  } catch (err) {
    await Promise.all([
      refundQuotaReservation(ocrReservation),
      refundQuotaReservation(embedReservation),
    ]).catch(() => undefined);

    const isQuotaError =
      err instanceof Error &&
      (err.message === "DAILY_OCR_LIMIT" || err.message === "DAILY_EMBEDDING_LIMIT");
    const publicError = isQuotaError
      ? "Daily processing limit reached for your account. Limits reset at 00:00 UTC."
      : "Could not finish reading this file. Tap Retry to try again.";

    await Promise.all([
      docRef.update({
        status: "failed",
        errorMessage: publicError,
        updatedAt: FieldValue.serverTimestamp(),
      }),
      jobRef.set(
        {
          status: "failed",
          lastError: publicError,
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      ),
    ]).catch(() => undefined);

    if (isQuotaError) {
      return quotaExceededResponse(publicError);
    }
    return NextResponse.json({ error: publicError }, { status: 500 });
  }
}, "/api/documents/[id]/process-batch");
