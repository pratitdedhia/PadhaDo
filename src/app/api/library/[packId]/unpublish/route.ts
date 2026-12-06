import { NextResponse, type NextRequest } from "next/server";
import { FieldValue, type WriteBatch } from "firebase-admin/firestore";
import {
  isValidFirestoreId,
  requireAuthenticatedContext,
} from "@/lib/security/api-helpers";
import { commitChunkedBatch } from "@/lib/analytics/recompute-server";
import { logSecurityEvent } from "@/lib/security/audit-log";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ packId: string }> }
) {
  const { packId } = await context.params;
  if (!isValidFirestoreId(packId)) {
    return NextResponse.json({ error: "Pack not found." }, { status: 404 });
  }

  const ctx = await requireAuthenticatedContext(
    request,
    {
      scope: "library_unpublish",
      maxPerIp: 20,
      maxPerUser: 15,
      windowSeconds: 60,
    },
    { requireVerifiedEmail: true }
  );
  if ("errorResponse" in ctx) return ctx.errorResponse;

  const packRef = ctx.db.collection("publicPacks").doc(packId);
  const [packSnap, ownerSnap] = await Promise.all([
    packRef.get(),
    packRef.collection("_internal").doc("ownership").get(),
  ]);

  if (!packSnap.exists || !ownerSnap.exists) {
    return NextResponse.json({ error: "Pack not found." }, { status: 404 });
  }

  const ownerData = ownerSnap.data() || {};
  if (ownerData.ownerUid !== ctx.user.uid) {
    return NextResponse.json(
      { error: "Only the publisher can unpublish this pack." },
      { status: 403 }
    );
  }

  const [topicsSnap, chunksSnap, questionsSnap, lessonsSnap] = await Promise.all([
    packRef.collection("topics").get(),
    packRef.collection("chunks").get(),
    packRef.collection("questions").get(),
    packRef.collection("lessons").get(),
  ]);

  const ops: Array<(batch: WriteBatch) => void> = [
    ...topicsSnap.docs.map((d) => (b: WriteBatch) => b.delete(d.ref)),
    ...chunksSnap.docs.map((d) => (b: WriteBatch) => b.delete(d.ref)),
    ...questionsSnap.docs.map((d) => (b: WriteBatch) => b.delete(d.ref)),
    ...lessonsSnap.docs.map((d) => (b: WriteBatch) => b.delete(d.ref)),
    (b) =>
      b.set(
        packRef,
        {
          visibilityStatus: "unpublished",
          topicCount: 0,
          chunkCount: 0,
          questionCount: 0,
          lessonCount: 0,
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      ),
    (b) =>
      b.delete(
        ctx.db
          .collection("users")
          .doc(ctx.user.uid)
          .collection("publishedPacks")
          .doc(packId)
      ),
  ];

  await commitChunkedBatch(ctx.db, ops);

  logSecurityEvent({
    event: "pack_unpublish",
    outcome: "allow",
    actorUid: ctx.user.uid,
    targetId: packId,
    scope: "library_unpublish",
  });

  return NextResponse.json({ ok: true });
}
