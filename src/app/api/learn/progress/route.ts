import { NextResponse, type NextRequest } from "next/server";
import { FieldValue, Timestamp } from "firebase-admin/firestore";
import { withApiErrorHandler } from "@/lib/security/api-error";
import { requireAuthenticatedContext } from "@/lib/security/api-helpers";
import { progressMutationSchema } from "@/lib/validation/phase4-5";
import { advanceLeitnerBox } from "@/lib/analytics/leitner";
import { touchDailyStreak } from "@/lib/analytics/streak-server";

export const PATCH = withApiErrorHandler(async function PATCH(request: NextRequest) {
  const ctx = await requireAuthenticatedContext(request, {
    scope: "learn_progress",
    maxPerIp: 120,
    maxPerUser: 90,
    windowSeconds: 60,
  });
  if ("errorResponse" in ctx) return ctx.errorResponse;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = progressMutationSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid progress update." },
      { status: 400 }
    );
  }

  const { subjectId, topicId, action } = parsed.data;
  const subjectRef = ctx.db
    .collection("users")
    .doc(ctx.user.uid)
    .collection("subjects")
    .doc(subjectId);

  const subjSnap = await subjectRef.get();
  if (!subjSnap.exists) {
    return NextResponse.json({ error: "Subject not found." }, { status: 404 });
  }

  const progRef = subjectRef.collection("progress").doc(topicId);

  const updated = await ctx.db.runTransaction(async (tx) => {
    const snap = await tx.get(progRef);
    const cur = snap.exists ? snap.data() || {} : {};
    const currentBox = Number(cur.leitnerBox ?? 1);
    const currentMastery = Number(cur.masteryPct ?? 0);
    const currentStatus = String(cur.status ?? "unseen");
    const liked = Boolean(cur.liked);
    const saved = Boolean(cur.saved);

    const nextFields: Record<string, unknown> = {
      status: currentStatus,
      liked,
      saved,
      leitnerBox: currentBox,
      masteryPct: currentMastery,
      lastReviewedAt: FieldValue.serverTimestamp(),
    };

    if (action === "toggle_like") {
      nextFields.liked = !liked;
    } else if (action === "toggle_save") {
      nextFields.saved = !saved;
    } else if (action === "mark_known") {
      const nextLeitner = advanceLeitnerBox(currentBox, "known");
      nextFields.status = "known";
      nextFields.leitnerBox = nextLeitner.leitnerBox;
      nextFields.masteryPct = nextLeitner.masteryPct;
      nextFields.nextReviewAt = Timestamp.fromDate(nextLeitner.nextReviewAt);
    } else if (action === "mark_revision") {
      const nextLeitner = advanceLeitnerBox(currentBox, "needs_revision");
      nextFields.status = "needs_revision";
      nextFields.leitnerBox = nextLeitner.leitnerBox;
      nextFields.masteryPct = nextLeitner.masteryPct;
      nextFields.nextReviewAt = Timestamp.fromDate(nextLeitner.nextReviewAt);
    }

    tx.set(progRef, nextFields, { merge: true });
    return nextFields;
  });

  if (action === "mark_known" || action === "mark_revision") {
    await touchDailyStreak(ctx.db, ctx.user.uid);
  }

  return NextResponse.json({
    ok: true,
    progress: {
      status: updated.status,
      liked: updated.liked,
      saved: updated.saved,
      leitnerBox: updated.leitnerBox,
      masteryPct: updated.masteryPct,
    },
  });
}, "/api/learn/progress");
