import { NextResponse, type NextRequest } from "next/server";
import { FieldValue, type WriteBatch } from "firebase-admin/firestore";
import { withApiErrorHandler } from "@/lib/security/api-error";
import {
  isValidFirestoreId,
  requireAdminContext,
} from "@/lib/security/api-helpers";
import { commitChunkedBatch } from "@/lib/analytics/recompute-server";
import { sanitizePlainText } from "@/lib/security/sanitize";
import { logSecurityEvent } from "@/lib/security/audit-log";
import { adminPackActionSchema } from "@/lib/validation/library";
import { deleteAllPackSnapshots } from "@/lib/library/versions";

export const POST = withApiErrorHandler(async function POST(
  request: NextRequest,
  context: { params: Promise<{ packId: string }> }
) {
  const { packId } = await context.params;
  if (!isValidFirestoreId(packId)) {
    return NextResponse.json({ error: "Pack not found." }, { status: 404 });
  }

  const ctx = await requireAdminContext(request, {
    scope: "admin_pack_action",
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

  const parsed = adminPackActionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid moderation action." },
      { status: 400 }
    );
  }

  const packRef = ctx.db.collection("publicPacks").doc(packId);
  const [packSnap, ownerSnap] = await Promise.all([
    packRef.get(),
    packRef.collection("_internal").doc("ownership").get(),
  ]);

  if (!packSnap.exists) {
    return NextResponse.json({ error: "Pack not found." }, { status: 404 });
  }

  const reason = parsed.data.reason
    ? sanitizePlainText(parsed.data.reason, 400)
    : "Removed after moderation review.";

  if (parsed.data.action === "restore") {
    await packRef.update({
      visibilityStatus: "active",
      reportCount: 0,
      takedownReason: null,
      updatedAt: FieldValue.serverTimestamp(),
    });

    logSecurityEvent({
      event: "admin_action",
      outcome: "allow",
      actorUid: ctx.user.uid,
      targetId: packId,
      scope: "admin_pack_action",
      reasonCode: "restore",
    });

    return NextResponse.json({ ok: true, visibilityStatus: "active" });
  }

  // Takedown or block_publisher: delete all versioned snapshots cleanly while leaving a tombstone
  await deleteAllPackSnapshots(ctx.db, packRef);

  const ownerUid = ownerSnap.exists ? String(ownerSnap.data()?.ownerUid ?? "") : "";
  const ops: Array<(batch: WriteBatch) => void> = [
    (b) =>
      b.update(packRef, {
        visibilityStatus: "taken_down",
        takedownReason: reason,
        topicCount: 0,
        chunkCount: 0,
        questionCount: 0,
        lessonCount: 0,
        updatedAt: FieldValue.serverTimestamp(),
      }),
  ];

  if (ownerUid) {
    ops.push((b) =>
      b.delete(
        ctx.db.collection("users").doc(ownerUid).collection("publishedPacks").doc(packId)
      )
    );
  }

  if (parsed.data.action === "block_publisher" && ownerUid) {
    ops.push((b) =>
      b.set(ctx.db.collection("blockedPublishers").doc(ownerUid), {
        blockedAt: FieldValue.serverTimestamp(),
        reason,
        blockedByAdmin: ctx.user.uid,
        sourcePackId: packId,
      })
    );
  }

  await commitChunkedBatch(ctx.db, ops);

  logSecurityEvent({
    event: "admin_action",
    outcome: "allow",
    actorUid: ctx.user.uid,
    targetId: packId,
    scope: "admin_pack_action",
    reasonCode: parsed.data.action,
  });

  return NextResponse.json({
    ok: true,
    visibilityStatus: "taken_down",
    publisherBlocked: parsed.data.action === "block_publisher" && Boolean(ownerUid),
  });
}, "/api/admin/packs/[packId]/action");
