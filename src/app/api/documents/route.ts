import { NextResponse, type NextRequest } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import {
  isValidFirestoreId,
  requireAuthenticatedContext,
} from "@/lib/security/api-helpers";
import { consumeDailyQuota, DAILY_CAPS } from "@/lib/security/rate-limit";
import { sanitizeDisplayFilename } from "@/lib/security/sanitize";
import { uploadDocumentMetadataSchema } from "@/lib/validation/schemas";
import {
  detectFileTypeByContent,
  isDocumentKindAllowedForPaper,
  MAX_FILE_SIZE_BYTES,
  MAX_FILES_PER_SUBJECT,
} from "@/lib/ingestion/file-validation";

function serializeTimestamp(val: unknown): string {
  if (val && typeof val === "object" && "toDate" in val) {
    return (val as { toDate: () => Date }).toDate().toISOString();
  }
  if (typeof val === "string") return val;
  return new Date().toISOString();
}

export async function GET(request: NextRequest) {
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
}

/**
 * Spark-free upload registration & content validation:
 * Inspects actual magic bytes on the server, enforces 25 MB / 20 files / daily caps,
 * and creates Firestore document + idempotent job records under users/{uid}/subjects/{subjectId}.
 * No Cloud Storage or Cloud Functions required.
 */
export async function POST(request: NextRequest) {
  const ctx = await requireAuthenticatedContext(request, {
    scope: "documents_upload",
    maxPerIp: 30,
    maxPerUser: 20,
    windowSeconds: 60,
  });
  if ("errorResponse" in ctx) return ctx.errorResponse;

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json(
      { error: "Invalid upload payload. Please select a file and try again." },
      { status: 400 }
    );
  }

  const file = formData.get("file");
  const rawSubjectId = String(formData.get("subjectId") ?? "");
  const rawKind = String(formData.get("kind") ?? "");
  const rawPaperYear = formData.get("paperYear");
  const rightsConfirmed = formData.get("rightsConfirmed") === "true";

  const parsedYear =
    rawPaperYear !== null && String(rawPaperYear).trim() !== ""
      ? Number(rawPaperYear)
      : null;

  const metaValidation = uploadDocumentMetadataSchema.safeParse({
    subjectId: rawSubjectId,
    kind: rawKind,
    paperYear: Number.isNaN(parsedYear) ? -1 : parsedYear,
    rightsConfirmed,
  });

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

  if (!(file instanceof File)) {
    return NextResponse.json(
      { error: "Please choose a file to upload." },
      { status: 400 }
    );
  }

  if (file.size <= 0) {
    return NextResponse.json(
      { error: "The selected file appears to be empty." },
      { status: 400 }
    );
  }

  if (file.size > MAX_FILE_SIZE_BYTES) {
    return NextResponse.json(
      { error: "File is too large. Maximum allowed size is 25 MB per file." },
      { status: 413 }
    );
  }

  const { subjectId, kind, paperYear, rightsConfirmed: bodyConfirmed } =
    metaValidation.data;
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
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );
  }

  // Inspect actual file bytes (magic bytes + OOXML container check)
  const arrayBuffer = await file.arrayBuffer();
  const bytes = new Uint8Array(arrayBuffer);

  if (bytes.byteLength > MAX_FILE_SIZE_BYTES) {
    return NextResponse.json(
      { error: "File is too large. Maximum allowed size is 25 MB per file." },
      { status: 413 }
    );
  }

  const detected = detectFileTypeByContent(bytes);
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

  // Enforce per-user daily upload quota
  const quota = await consumeDailyQuota(
    ctx.user.uid,
    "uploadsCount",
    1,
    DAILY_CAPS.uploadsCount
  );
  if (!quota.allowed) {
    return NextResponse.json(
      {
        error:
          "Daily upload limit reached for your account. Please try again tomorrow.",
      },
      { status: 429 }
    );
  }

  const displayName = sanitizeDisplayFilename(file.name);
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
        sizeBytes: bytes.byteLength,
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
  } catch (err) {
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
        sizeBytes: bytes.byteLength,
        paperYear: kind === "pyq" ? (paperYear ?? null) : null,
        status: "uploaded",
        errorMessage: null,
        pageCount: null,
        createdAt: new Date().toISOString(),
      },
    },
    { status: 201 }
  );
}
