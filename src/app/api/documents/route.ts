import { NextResponse, type NextRequest } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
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
} from "@/lib/security/rate-limit";
import { sanitizeDisplayFilename } from "@/lib/security/sanitize";
import { uploadDocumentHeaderSchema } from "@/lib/validation/schemas";
import {
  isDocumentKindAllowedForPaper,
  MAX_FILE_SIZE_BYTES,
  MAX_FILES_PER_SUBJECT,
  UPLOAD_HEADER_MAX_BYTES,
  verifyUploadedFileHeader,
} from "@/lib/ingestion/file-validation";

function serializeTimestamp(val: unknown): string {
  if (val && typeof val === "object" && "toDate" in val) {
    return (val as { toDate: () => Date }).toDate().toISOString();
  }
  if (typeof val === "string") return val;
  return new Date().toISOString();
}

export const GET = withApiErrorHandler(async function GET(request: NextRequest) {
  const ctx = await requireAuthenticatedContext(request, {
    scope: "documents_read",
    maxPerIp: 120,
    maxPerUser: 90,
    windowSeconds: 60,
  });
  if ("errorResponse" in ctx) return ctx.errorResponse;

  const subjectId = request.nextUrl.searchParams.get("subjectId") || "";
  if (!isValidFirestoreId(subjectId)) {
    return NextResponse.json({ error: "Invalid subject ID." }, { status: 400 });
  }

  const docsSnap = await ctx.db
    .collection("users")
    .doc(ctx.user.uid)
    .collection("subjects")
    .doc(subjectId)
    .collection("documents")
    .orderBy("createdAt", "desc")
    .limit(MAX_FILES_PER_SUBJECT)
    .get();

  const documents = docsSnap.docs.map((doc) => {
    const d = doc.data();
    return {
      id: doc.id,
      subjectId,
      kind: d.kind as "notes" | "pyq",
      originalName: String(d.originalName ?? "document"),
      mimeType: String(d.mimeType ?? ""),
      sizeBytes: Number(d.sizeBytes ?? 0),
      paperYear: typeof d.paperYear === "number" ? d.paperYear : null,
      status: (d.status ?? "uploaded") as
        | "uploaded"
        | "processing"
        | "ready"
        | "failed",
      errorMessage: d.errorMessage ? String(d.errorMessage) : null,
      pageCount: typeof d.pageCount === "number" ? d.pageCount : null,
      createdAt: serializeTimestamp(d.createdAt),
    };
  });

  return NextResponse.json({ documents });
}, "/api/documents");

/**
 * Header-only upload registration & content validation:
 * Browser validates size, type, and magic bytes first, then sends only metadata plus
 * the first 16 KB header slice for server verification — allowing files up to 25 MB
 * to register safely within tight serverless body limits.
 */
export const POST = withApiErrorHandler(async function POST(request: NextRequest) {
  const ctx = await requireAuthenticatedContext(request, {
    scope: "documents_upload",
    maxPerIp: 30,
    maxPerUser: 20,
    windowSeconds: 60,
  });
  if ("errorResponse" in ctx) return ctx.errorResponse;
  const dailyCaps = getEffectiveDailyCaps(ctx.user.emailVerified);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid upload payload. Please select a file and try again." },
      { status: 400 }
    );
  }

  const metaValidation = uploadDocumentHeaderSchema.safeParse(body);
  if (!metaValidation.success) {
    return NextResponse.json(
      {
        error:
          metaValidation.error.issues[0]?.message ||
          "Please fill in all required upload fields.",
      },
      { status: 400 }
    );
  }

  const {
    subjectId,
    kind,
    originalName,
    sizeBytes,
    declaredKind,
    paperYear,
    rightsConfirmed: bodyConfirmed,
    headerBase64,
  } = metaValidation.data;

  if (sizeBytes > MAX_FILE_SIZE_BYTES) {
    return NextResponse.json(
      { error: "File is too large. Maximum allowed size is 25 MB per file." },
      { status: 413 }
    );
  }

  const headerBytes = new Uint8Array(Buffer.from(headerBase64, "base64"));
  if (headerBytes.byteLength < 12 || headerBytes.byteLength > UPLOAD_HEADER_MAX_BYTES) {
    return NextResponse.json(
      { error: "Invalid file header length. Header must be between 12 bytes and 16 KB." },
      { status: 400 }
    );
  }

  const userRef = ctx.db.collection("users").doc(ctx.user.uid);
  const subjectRef = userRef.collection("subjects").doc(subjectId);

  const [userSnap, subjectSnap] = await Promise.all([
    userRef.get(),
    subjectRef.get(),
  ]);
  if (!subjectSnap.exists) {
    return NextResponse.json(
      { error: "Subject not found or inaccessible." },
      { status: 404 }
    );
  }
  if (subjectSnap.data()?.sourceType === "linked") {
    return NextResponse.json(
      { error: "Linked library subjects are read-only." },
      { status: 403 }
    );
  }

  const alreadyAccepted = Boolean(userSnap.data()?.rightsAcceptedAt);
  if (!alreadyAccepted && !bodyConfirmed) {
    return NextResponse.json(
      { error: "Please confirm once that you have the right to use this material." },
      { status: 400 }
    );
  }
  if (!alreadyAccepted && bodyConfirmed) {
    await userRef.set(
      {
        rightsAcceptedAt: FieldValue.serverTimestamp(),
        rightsVersion: "2026-12-07",
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );
  }

  const detected = verifyUploadedFileHeader(headerBytes, declaredKind);
  if (!detected) {
    return NextResponse.json(
      {
        error:
          "Unsupported or invalid file content. Upload a valid PDF, DOCX, PPTX, PNG, JPG, or WEBP file.",
      },
      { status: 400 }
    );
  }

  if (!isDocumentKindAllowedForPaper(kind, detected.kind)) {
    return NextResponse.json(
      {
        error:
          "Past-year question papers (PYQs) must be a PDF or image (PNG, JPG, WEBP).",
      },
      { status: 400 }
    );
  }

  const idempotencyKey =
    request.headers.get("x-idempotency-key") ||
    request.headers.get("idempotency-key") ||
    undefined;

  // Atomically reserve daily upload quota before saving (refunded if transaction fails)
  const uploadReservation = await reserveDailyQuota(
    ctx.user.uid,
    "uploadsCount",
    1,
    dailyCaps.uploadsCount,
    { idempotencyKey }
  );
  if (!uploadReservation.allowed) {
    return quotaExceededResponse(
      "Daily upload limit reached for your account. Limits reset at 00:00 UTC."
    );
  }

  const displayName = sanitizeDisplayFilename(originalName);
  const docRef = subjectRef.collection("documents").doc();
  const jobRef = subjectRef.collection("jobs").doc(`doc_${docRef.id}_init`);

  try {
    await ctx.db.runTransaction(async (tx) => {
      const existingSnap = await tx.get(subjectRef.collection("documents"));
      if (existingSnap.size >= MAX_FILES_PER_SUBJECT) {
        throw new Error("FILE_LIMIT_EXCEEDED");
      }

      tx.set(docRef, {
        kind,
        originalName: displayName,
        mimeType: detected.mimeType,
        detectedKind: detected.kind,
        sizeBytes,
        paperYear: kind === "pyq" ? (paperYear ?? null) : null,
        status: "uploaded",
        errorMessage: null,
        pageCount: null,
        storagePath: null,
        rightsConfirmedAt: FieldValue.serverTimestamp(),
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });

      tx.set(jobRef, {
        documentId: docRef.id,
        jobType: kind === "pyq" ? "extract_pyq" : "extract_page_batch",
        stage: "queued",
        cursor: 0,
        totalUnits: 0,
        progressPct: 0,
        status: "pending",
        attempts: 0,
        lastError: null,
        updatedAt: FieldValue.serverTimestamp(),
      });

      tx.update(subjectRef, {
        documentCount: existingSnap.size + 1,
        updatedAt: FieldValue.serverTimestamp(),
      });
    });

    await commitQuotaReservation(uploadReservation);
  } catch (err) {
    await refundQuotaReservation(uploadReservation).catch(() => undefined);
    if (err instanceof Error && err.message === "FILE_LIMIT_EXCEEDED") {
      return NextResponse.json(
        {
          error:
            "This subject already has 20 files (maximum allowed). Delete an older file first.",
        },
        { status: 400 }
      );
    }
    return NextResponse.json(
      { error: "Could not save document record. Please try again." },
      { status: 500 }
    );
  }

  return NextResponse.json(
    {
      document: {
        id: docRef.id,
        subjectId,
        kind,
        originalName: displayName,
        mimeType: detected.mimeType,
        sizeBytes,
        paperYear: kind === "pyq" ? (paperYear ?? null) : null,
        status: "uploaded",
        errorMessage: null,
        pageCount: null,
        createdAt: new Date().toISOString(),
      },
    },
    { status: 201 }
  );
}, "/api/documents");
