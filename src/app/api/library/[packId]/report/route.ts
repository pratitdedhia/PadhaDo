import { NextResponse, type NextRequest } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import {
  isValidFirestoreId,
  requireAuthenticatedContext,
} from "@/lib/security/api-helpers";
import { sanitizePlainText } from "@/lib/security/sanitize";
import { logSecurityEvent } from "@/lib/security/audit-log";
import { LIBRARY_LIMITS, reportPackSchema } from "@/lib/validation/library";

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
      scope: "library_report",
      maxPerIp: 15,
      maxPerUser: 10,
      windowSeconds: 60,
    },
    { requireVerifiedEmail: true }
  );
  if ("errorResponse" in ctx) return ctx.errorResponse;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = reportPackSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid report details." },
      { status: 400 }
    );
  }

  const packRef = ctx.db.collection("publicPacks").doc(packId);
  const reportRef = packRef.collection("reports").doc(ctx.user.uid);
  const note = parsed.data.note ? sanitizePlainText(parsed.data.note, 600) : null;

  let autoHidden = false;
  let reportCount = 0;

  try {
    await ctx.db.runTransaction(async (tx) => {
      const [packSnap, existingReport] = await Promise.all([
        tx.get(packRef),
        tx.get(reportRef),
      ]);

      if (!packSnap.exists) {
        throw new Error("NOT_FOUND");
      }

      const pData = packSnap.data() || {};
      const currentCount = Math.max(0, Number(pData.reportCount ?? 0));
      const isNewReporter = !existingReport.exists;
      reportCount = isNewReporter ? currentCount + 1 : currentCount;

      tx.set(reportRef, {
        reason: parsed.data.reason,
        note,
        updatedAt: FieldValue.serverTimestamp(),
        createdAt: existingReport.exists
          ? existingReport.data()?.createdAt ?? FieldValue.serverTimestamp()
          : FieldValue.serverTimestamp(),
      });

      const shouldAutoHide =
        reportCount >= LIBRARY_LIMITS.REPORT_AUTO_HIDE_THRESHOLD &&
        pData.visibilityStatus === "active";

      if (shouldAutoHide) {
        autoHidden = true;
      }

      tx.update(packRef, {
        reportCount,
        ...(shouldAutoHide ? { visibilityStatus: "hidden_by_reports" } : {}),
        updatedAt: FieldValue.serverTimestamp(),
      });
    });
  } catch (err) {
    if (err instanceof Error && err.message === "NOT_FOUND") {
      return NextResponse.json({ error: "Pack not found." }, { status: 404 });
    }
    return NextResponse.json(
      { error: "Could not submit report right now. Please try again." },
      { status: 500 }
    );
  }

  logSecurityEvent({
    event: "pack_report",
    outcome: "allow",
    actorUid: ctx.user.uid,
    targetId: packId,
    scope: "library_report",
    reasonCode: parsed.data.reason,
  });

  if (autoHidden) {
    logSecurityEvent({
      event: "pack_auto_hidden",
      outcome: "warn",
      actorUid: ctx.user.uid,
      targetId: packId,
      scope: "library_report",
      reasonCode: `threshold_${LIBRARY_LIMITS.REPORT_AUTO_HIDE_THRESHOLD}`,
    });
  }

  return NextResponse.json(
    {
      ok: true,
      autoHidden,
      message: autoHidden
        ? "Thank you. This pack has been temporarily hidden while moderators review it."
        : "Report received. Thank you for helping keep the library safe and accurate.",
    },
    { status: 201 }
  );
}
