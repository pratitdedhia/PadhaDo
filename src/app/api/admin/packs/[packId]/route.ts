import { NextResponse, type NextRequest } from "next/server";
import { withApiErrorHandler } from "@/lib/security/api-error";
import {
  isValidFirestoreId,
  requireAdminContext,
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

  const ctx = await requireAdminContext(request, {
    scope: "admin_pack_inspect",
    maxPerIp: 60,
    maxPerUser: 45,
    windowSeconds: 60,
  });
  if ("errorResponse" in ctx) return ctx.errorResponse;

  const packRef = ctx.db.collection("publicPacks").doc(packId);
  const [packSnap, reportsSnap, ownerSnap] = await Promise.all([
    packRef.get(),
    packRef.collection("reports").limit(30).get(),
    packRef.collection("_internal").doc("ownership").get(),
  ]);

  if (!packSnap.exists) {
    return NextResponse.json({ error: "Pack not found." }, { status: 404 });
  }

  const contentRoot = resolvePackContentRoot(packRef, packSnap.data() || {});
  const [topicsSnap, chunksSnap] = await Promise.all([
    contentRoot.collection("topics").limit(25).get(),
    contentRoot.collection("chunks").limit(10).get(),
  ]);

  const ownerUid = ownerSnap.exists ? String(ownerSnap.data()?.ownerUid ?? "") : "";
  const blockSnap = ownerUid
    ? await ctx.db.collection("blockedPublishers").doc(ownerUid).get()
    : null;

  return NextResponse.json({
    pack: {
      ...buildPublicPackMetadataDto(packSnap.id, packSnap.data() || {}),
      reportCount: Number(packSnap.data()?.reportCount ?? 0),
    },
    publisherBlocked: Boolean(blockSnap?.exists),
    sampleTopics: topicsSnap.docs.map((d) => String(d.data().title ?? "")),
    sampleExcerpts: chunksSnap.docs.map((d) =>
      String(d.data().text ?? "").slice(0, 260)
    ),
    reports: reportsSnap.docs.map((r) => ({
      id: r.id,
      reason: String(r.data().reason ?? ""),
      note: r.data().note ? String(r.data().note) : null,
    })),
  });
}, "/api/admin/packs/[packId]");
