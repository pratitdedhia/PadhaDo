import { NextResponse, type NextRequest } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import {
  isValidFirestoreId,
  requireAuthenticatedContext,
} from "@/lib/security/api-helpers";
import { sanitizePlainText } from "@/lib/security/sanitize";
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
      scope: "library_import",
      maxPerIp: 25,
      maxPerUser: 15,
      windowSeconds: 60,
    },
    { requireVerifiedEmail: true }
  );
  if ("errorResponse" in ctx) return ctx.errorResponse;

  const userRef = ctx.db.collection("users").doc(ctx.user.uid);
  const subjectsCol = userRef.collection("subjects");
  const packRef = ctx.db.collection("publicPacks").doc(packId);

  // Check if user already linked this pack
  const [packSnap, existingLinked, totalSubjectsSnap] = await Promise.all([
    packRef.get(),
    subjectsCol.where("packId", "==", packId).limit(1).get(),
    subjectsCol.count().get(),
  ]);

  if (!packSnap.exists || packSnap.data()?.visibilityStatus !== "active") {
    return NextResponse.json(
      { error: "This pack is not available to import." },
      { status: 404 }
    );
  }

  if (!existingLinked.empty) {
    return NextResponse.json({
      ok: true,
      alreadyImported: true,
      subjectId: existingLinked.docs[0].id,
    });
  }

  if (totalSubjectsSnap.data().count >= 50) {
    return NextResponse.json(
      { error: "Subject limit reached (50 max). Remove an unused subject first." },
      { status: 400 }
    );
  }

  const pData = packSnap.data() || {};
  const newSubjectRef = subjectsCol.doc();
  const displayName = sanitizePlainText(
    String(pData.subjectName ?? pData.title ?? "Shared Subject"),
    80
  );

  // Creates only a small link document under users/{uid}/subjects/{id} — zero chunk/topic copies
  await ctx.db.runTransaction(async (tx) => {
    const freshPack = await tx.get(packRef);
    if (!freshPack.exists || freshPack.data()?.visibilityStatus !== "active") {
      throw new Error("PACK_UNAVAILABLE");
    }
    const curUsers = Math.max(0, Number(freshPack.data()?.usersCount ?? 0));

    tx.set(newSubjectRef, {
      name: displayName,
      examDate: null,
      documentCount: 0,
      sourceType: "linked",
      packId,
      packTitle: sanitizePlainText(String(pData.title ?? displayName), 120),
      packLicense: sanitizePlainText(String(pData.license ?? "CC-BY-NC-SA-4.0"), 40),
      packVersion: Number(pData.version ?? 1),
      linkedAt: FieldValue.serverTimestamp(),
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });

    tx.update(packRef, {
      usersCount: curUsers + 1,
      updatedAt: FieldValue.serverTimestamp(),
    });
  });

  logSecurityEvent({
    event: "pack_import",
    outcome: "allow",
    actorUid: ctx.user.uid,
    targetId: packId,
    scope: "library_import",
  });

  return NextResponse.json(
    {
      ok: true,
      alreadyImported: false,
      subjectId: newSubjectRef.id,
    },
    { status: 201 }
  );
}
