import { NextResponse, type NextRequest } from "next/server";
import { withApiErrorHandler } from "@/lib/security/api-error";
import {
  isValidFirestoreId,
  requireAuthenticatedContext,
} from "@/lib/security/api-helpers";
import { buildPublicPackMetadataDto } from "@/lib/library/allowlist";
import { resolvePackContentRoot } from "@/lib/library/resolve-subject";

export const GET = withApiErrorHandler(async function GET(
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
      scope: "library_detail",
      maxPerIp: 60,
      maxPerUser: 45,
      windowSeconds: 60,
    },
    { requireVerifiedEmail: true }
  );
  if ("errorResponse" in ctx) return ctx.errorResponse;

  const packRef = ctx.db.collection("publicPacks").doc(packId);
  const [packSnap, linkedSnap, ownerSnap] = await Promise.all([
    packRef.get(),
    ctx.db
      .collection("users")
      .doc(ctx.user.uid)
      .collection("subjects")
      .where("packId", "==", packId)
      .limit(1)
      .get(),
    packRef.collection("_internal").doc("ownership").get(),
  ]);

  if (!packSnap.exists) {
    return NextResponse.json({ error: "Pack not found." }, { status: 404 });
  }

  const raw = packSnap.data() || {};
  const isOwner = ownerSnap.exists && ownerSnap.data()?.ownerUid === ctx.user.uid;
  if (raw.visibilityStatus !== "active" && !isOwner && !ctx.user.isAdmin) {
    return NextResponse.json(
      {
        error: "This pack was removed or is currently unavailable.",
        visibilityStatus: String(raw.visibilityStatus ?? "taken_down"),
      },
      { status: 410 }
    );
  }

  const contentRoot = resolvePackContentRoot(packRef, raw);
  const topicsSnap = await contentRoot
    .collection("topics")
    .orderBy("sortOrder", "asc")
    .limit(35)
    .get();

  const dto = buildPublicPackMetadataDto(packSnap.id, raw);
  const sampleTopics = topicsSnap.docs.map((d) => ({
    id: d.id,
    title: String(d.data().title ?? "Topic"),
    level: String(d.data().level ?? "topic"),
  }));

  return NextResponse.json({
    pack: dto,
    sampleTopics,
    isOwner,
    linkedSubjectId: linkedSnap.empty ? null : linkedSnap.docs[0].id,
  });
}, "/api/library/[packId]");
