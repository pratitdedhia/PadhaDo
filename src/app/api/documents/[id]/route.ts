import { NextResponse, type NextRequest } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { withApiErrorHandler } from "@/lib/security/api-error";
import {
  isValidFirestoreId,
  requireAuthenticatedContext,
} from "@/lib/security/api-helpers";

export const DELETE = withApiErrorHandler(async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const subjectId = request.nextUrl.searchParams.get("subjectId") || "";

  if (!isValidFirestoreId(id) || !isValidFirestoreId(subjectId)) {
    return NextResponse.json({ error: "Document not found." }, { status: 404 });
  }

  const ctx = await requireAuthenticatedContext(request, {
    scope: "documents_write",
    maxPerIp: 30,
    maxPerUser: 20,
    windowSeconds: 60,
  });
  if ("errorResponse" in ctx) return ctx.errorResponse;

  const subjectRef = ctx.db
    .collection("users")
    .doc(ctx.user.uid)
    .collection("subjects")
    .doc(subjectId);
  const docRef = subjectRef.collection("documents").doc(id);

  const subjSnap = await subjectRef.get();
  if (subjSnap.exists && subjSnap.data()?.sourceType === "linked") {
    return NextResponse.json(
      { error: "Linked library subjects are read-only." },
      { status: 403 }
    );
  }

  const docSnap = await docRef.get();
  if (!docSnap.exists) {
    return NextResponse.json({ error: "Document not found." }, { status: 404 });
  }

  // Delete document, associated jobs, and chunks under this user's subject
  const batch = ctx.db.batch();
  batch.delete(docRef);
  batch.delete(subjectRef.collection("jobs").doc(`doc_${id}_init`));

  const chunksSnap = await subjectRef
    .collection("chunks")
    .where("documentId", "==", id)
    .get();
  chunksSnap.docs.forEach((c) => batch.delete(c.ref));

  const remainingSnap = await subjectRef.collection("documents").count().get();
  const nextCount = Math.max(0, remainingSnap.data().count - 1);
  batch.update(subjectRef, {
    documentCount: nextCount,
    updatedAt: FieldValue.serverTimestamp(),
  });

  await batch.commit();

  return NextResponse.json({ ok: true });
}, "/api/documents/[id]");
