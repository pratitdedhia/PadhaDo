import { NextResponse, type NextRequest } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { withApiErrorHandler } from "@/lib/security/api-error";
import {
  isValidFirestoreId,
  requireAuthenticatedContext,
} from "@/lib/security/api-helpers";
import { logSecurityEvent } from "@/lib/security/audit-log";
import { deleteAllPackSnapshots } from "@/lib/library/versions";

export const POST = withApiErrorHandler(async function POST(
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

  await deleteAllPackSnapshots(ctx.db, packRef);

  const batch = ctx.db.batch();
  batch.set(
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
  );
  batch.delete(
    ctx.db
      .collection("users")
      .doc(ctx.user.uid)
      .collection("publishedPacks")
      .doc(packId)
  );
  await batch.commit();

  logSecurityEvent({
    event: "pack_unpublish",
    outcome: "allow",
    actorUid: ctx.user.uid,
    targetId: packId,
    scope: "library_unpublish",
  });

  return NextResponse.json({ ok: true });
}, "/api/library/[packId]/unpublish");
