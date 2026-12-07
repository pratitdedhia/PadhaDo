import { NextResponse, type NextRequest } from "next/server";
import { withApiErrorHandler } from "@/lib/security/api-error";
import { requireAdminContext } from "@/lib/security/api-helpers";
import { buildPublicPackMetadataDto } from "@/lib/library/allowlist";

export const GET = withApiErrorHandler(async function GET(request: NextRequest) {
  const ctx = await requireAdminContext(request, {
    scope: "admin_reports",
    maxPerIp: 60,
    maxPerUser: 45,
    windowSeconds: 60,
  });
  if ("errorResponse" in ctx) return ctx.errorResponse;

  const [hiddenSnap, takenDownSnap, reportedSnap, copyrightSnap] = await Promise.all([
    ctx.db
      .collection("publicPacks")
      .where("visibilityStatus", "==", "hidden_by_reports")
      .limit(30)
      .get(),
    ctx.db
      .collection("publicPacks")
      .where("visibilityStatus", "==", "taken_down")
      .limit(20)
      .get(),
    ctx.db
      .collection("publicPacks")
      .where("visibilityStatus", "==", "active")
      .limit(40)
      .get(),
    ctx.db.collection("copyrightReports").limit(30).get(),
  ]);

  const queueMap = new Map<
    string,
    ReturnType<typeof buildPublicPackMetadataDto> & { reportCount: number }
  >();

  for (const doc of [...hiddenSnap.docs, ...takenDownSnap.docs, ...reportedSnap.docs]) {
    const data = doc.data();
    const count = Number(data.reportCount ?? 0);
    if (
      data.visibilityStatus === "hidden_by_reports" ||
      data.visibilityStatus === "taken_down" ||
      count > 0
    ) {
      queueMap.set(doc.id, {
        ...buildPublicPackMetadataDto(doc.id, data),
        reportCount: count,
      });
    }
  }

  const queue = Array.from(queueMap.values()).sort(
    (a, b) => b.reportCount - a.reportCount
  );

  const copyrightNotices = copyrightSnap.docs.map((d) => {
    const raw = d.data();
    return {
      id: d.id,
      packId: String(raw.packId ?? ""),
      workTitle: String(raw.workTitle ?? ""),
      status: String(raw.status ?? "pending"),
      ownershipStatement: String(raw.ownershipStatement ?? "").slice(0, 300),
    };
  });

  return NextResponse.json({
    queue,
    copyrightNotices,
  });
}, "/api/admin/reports");
