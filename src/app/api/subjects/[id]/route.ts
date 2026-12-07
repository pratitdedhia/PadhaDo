import { NextResponse, type NextRequest } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { withApiErrorHandler } from "@/lib/security/api-error";
import {
  isValidFirestoreId,
  requireAuthenticatedContext,
} from "@/lib/security/api-helpers";
import { updateSubjectSchema } from "@/lib/validation/schemas";
import { sanitizePlainText } from "@/lib/security/sanitize";

export const GET = withApiErrorHandler(async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  if (!isValidFirestoreId(id)) {
    return NextResponse.json({ error: "Subject not found." }, { status: 404 });
  }

  const ctx = await requireAuthenticatedContext(request, {
    scope: "subjects_read",
    maxPerIp: 120,
    maxPerUser: 90,
    windowSeconds: 60,
  });
  if ("errorResponse" in ctx) return ctx.errorResponse;

  const snap = await ctx.db
    .collection("users")
    .doc(ctx.user.uid)
    .collection("subjects")
    .doc(id)
    .get();

  if (!snap.exists) {
    return NextResponse.json({ error: "Subject not found." }, { status: 404 });
  }

  const d = snap.data() || {};
  const isLinked = d.sourceType === "linked" && Boolean(d.packId);
  const packId = isLinked ? String(d.packId) : null;
  let packStatus: "active" | "removed" | null = null;
  let packIncludeNoteText = true;
  let packTitle: string | null = null;

  if (packId) {
    const packSnap = await ctx.db.collection("publicPacks").doc(packId).get();
    const packData = packSnap.exists ? packSnap.data() || {} : null;
    packStatus = packSnap.exists && packData?.visibilityStatus === "active" ? "active" : "removed";
    packIncludeNoteText = Boolean(packData?.includeNoteText ?? true);
    packTitle = packData?.title ? String(packData.title) : null;
  }

  return NextResponse.json({
    subject: {
      id: snap.id,
      name: String(d.name ?? "Untitled"),
      examDate: d.examDate ? String(d.examDate) : null,
      documentCount: Number(d.documentCount ?? 0),
      sourceType: isLinked ? ("linked" as const) : ("owned" as const),
      packId,
      packLicense: d.packLicense ? String(d.packLicense) : null,
      packTitle: packTitle ?? (d.packTitle ? String(d.packTitle) : null),
      packStatus,
      packIncludeNoteText,
      isDemo: Boolean(d.isDemo),
    },
  });
}, "/api/subjects/[id]");

export const PATCH = withApiErrorHandler(async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  if (!isValidFirestoreId(id)) {
    return NextResponse.json({ error: "Subject not found." }, { status: 404 });
  }

  const ctx = await requireAuthenticatedContext(request, {
    scope: "subjects_write",
    maxPerIp: 30,
    maxPerUser: 20,
    windowSeconds: 60,
  });
  if ("errorResponse" in ctx) return ctx.errorResponse;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = updateSubjectSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid update payload." },
      { status: 400 }
    );
  }

  const ref = ctx.db
    .collection("users")
    .doc(ctx.user.uid)
    .collection("subjects")
    .doc(id);

  const snap = await ref.get();
  if (!snap.exists) {
    return NextResponse.json({ error: "Subject not found." }, { status: 404 });
  }

  const updateFields: Record<string, unknown> = {
    updatedAt: FieldValue.serverTimestamp(),
  };
  if (parsed.data.name !== undefined) {
    updateFields.name = sanitizePlainText(parsed.data.name, 80);
  }
  if (parsed.data.examDate !== undefined) {
    updateFields.examDate = parsed.data.examDate;
  }

  await ref.update(updateFields);
  const updated = await ref.get();
  const d = updated.data() || {};

  return NextResponse.json({
    subject: {
      id: updated.id,
      name: String(d.name ?? "Untitled"),
      examDate: d.examDate ? String(d.examDate) : null,
      documentCount: Number(d.documentCount ?? 0),
    },
  });
}, "/api/subjects/[id]");

export const DELETE = withApiErrorHandler(async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  if (!isValidFirestoreId(id)) {
    return NextResponse.json({ error: "Subject not found." }, { status: 404 });
  }

  const ctx = await requireAuthenticatedContext(request, {
    scope: "subjects_write",
    maxPerIp: 30,
    maxPerUser: 20,
    windowSeconds: 60,
  });
  if ("errorResponse" in ctx) return ctx.errorResponse;

  const subjectRef = ctx.db
    .collection("users")
    .doc(ctx.user.uid)
    .collection("subjects")
    .doc(id);

  const snap = await subjectRef.get();
  if (!snap.exists) {
    return NextResponse.json({ error: "Subject not found." }, { status: 404 });
  }

  const d = snap.data() || {};
  if (d.sourceType === "linked" && typeof d.packId === "string" && d.packId) {
    const packRef = ctx.db.collection("publicPacks").doc(d.packId);
    await ctx.db
      .runTransaction(async (tx) => {
        const pSnap = await tx.get(packRef);
        if (!pSnap.exists) return;
        const curUsers = Math.max(0, Number(pSnap.data()?.usersCount ?? 0));
        tx.update(packRef, {
          usersCount: Math.max(0, curUsers - 1),
          updatedAt: FieldValue.serverTimestamp(),
        });
      })
      .catch(() => undefined);
  }

  // Recursively deletes subject and all nested private subcollections (never touches publicPacks content)
  await ctx.db.recursiveDelete(subjectRef);

  return NextResponse.json({ ok: true });
}, "/api/subjects/[id]");
