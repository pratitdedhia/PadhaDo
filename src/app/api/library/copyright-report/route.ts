import { NextResponse, type NextRequest } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { withApiErrorHandler } from "@/lib/security/api-error";
import { requireAuthenticatedContext } from "@/lib/security/api-helpers";
import { sanitizePlainText } from "@/lib/security/sanitize";
import { logSecurityEvent } from "@/lib/security/audit-log";
import { copyrightReportSchema } from "@/lib/validation/library";

export const POST = withApiErrorHandler(async function POST(request: NextRequest) {
  const ctx = await requireAuthenticatedContext(request, {
    scope: "copyright_report",
    maxPerIp: 10,
    maxPerUser: 5,
    windowSeconds: 300,
  });
  if ("errorResponse" in ctx) return ctx.errorResponse;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = copyrightReportSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid copyright takedown notice." },
      { status: 400 }
    );
  }

  const packRef = ctx.db.collection("publicPacks").doc(parsed.data.packId);
  const packSnap = await packRef.get();
  if (!packSnap.exists) {
    return NextResponse.json({ error: "Referenced pack not found." }, { status: 404 });
  }

  const noticeRef = ctx.db.collection("copyrightReports").doc();
  await noticeRef.set({
    packId: parsed.data.packId,
    submittedByUid: ctx.user.uid,
    claimantName: sanitizePlainText(parsed.data.claimantName, 120),
    claimantEmail: sanitizePlainText(parsed.data.claimantEmail, 180),
    workTitle: sanitizePlainText(parsed.data.workTitle, 180),
    ownershipStatement: sanitizePlainText(parsed.data.ownershipStatement, 1200),
    status: "pending",
    createdAt: FieldValue.serverTimestamp(),
  });

  logSecurityEvent({
    event: "copyright_report",
    outcome: "allow",
    actorUid: ctx.user.uid,
    targetId: parsed.data.packId,
    scope: "copyright_report",
  });

  return NextResponse.json(
    {
      ok: true,
      referenceId: noticeRef.id,
      message:
        "Copyright takedown notice recorded. Our moderation team reviews notices within 48 hours.",
    },
    { status: 201 }
  );
}, "/api/library/copyright-report");
