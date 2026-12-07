import { NextResponse, type NextRequest } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { withApiErrorHandler } from "@/lib/security/api-error";
import {
  isValidFirestoreId,
  requireAuthenticatedContext,
} from "@/lib/security/api-helpers";
import { sanitizePlainText } from "@/lib/security/sanitize";
import { logSecurityEvent } from "@/lib/security/audit-log";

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

  // Deterministic link document ID guarantees transactional idempotency under concurrent imports
  const linkedSubjectRef = subjectsCol.doc(`linked_${packId}`);

  // Also check legacy random-ID linked subjects and subject cap before transaction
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

  const pData = packSnap.data() || {};
  const displayName = sanitizePlainText(
    String(pData.subjectName ?? pData.title ?? "Shared Subject"),
    80
  );

  let alreadyImported = false;
  try {
    // Creates at most one link document under users/{uid}/subjects/linked_{packId} — zero chunk/topic copies
    await ctx.db.runTransaction(async (tx) => {
      const [freshPack, existingDeterministic] = await Promise.all([
        tx.get(packRef),
        tx.get(linkedSubjectRef),
      ]);

      if (existingDeterministic.exists) {
        alreadyImported = true;
        return;
      }

      if (totalSubjectsSnap.data().count >= 50) {
        throw new Error("SUBJECT_LIMIT_REACHED");
      }

      if (!freshPack.exists || freshPack.data()?.visibilityStatus !== "active") {
        throw new Error("PACK_UNAVAILABLE");
      }
      const fData = freshPack.data() || {};
      const curUsers = Math.max(0, Number(fData.usersCount ?? 0));

      tx.set(linkedSubjectRef, {
        name: displayName,
        examDate: null,
        documentCount: 0,
        sourceType: "linked",
        packId,
        packTitle: sanitizePlainText(String(fData.title ?? displayName), 120),
        packLicense: sanitizePlainText(
          String(fData.license ?? "CC-BY-NC-SA-4.0"),
          40
        ),
        packVersion: Number(fData.version ?? 1),
        linkedAt: FieldValue.serverTimestamp(),
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });

      tx.update(packRef, {
        usersCount: curUsers + 1,
        updatedAt: FieldValue.serverTimestamp(),
      });
    });
  } catch (err) {
    if (err instanceof Error && err.message === "SUBJECT_LIMIT_REACHED") {
      return NextResponse.json(
        { error: "Subject limit reached (50 max). Remove an unused subject first." },
        { status: 400 }
      );
    }
    if (err instanceof Error && err.message === "PACK_UNAVAILABLE") {
      return NextResponse.json(
        { error: "This pack is not available to import." },
        { status: 404 }
      );
    }
    return NextResponse.json(
      { error: "Could not add this pack right now. Please try again." },
      { status: 500 }
    );
  }

  if (alreadyImported) {
    return NextResponse.json({
      ok: true,
      alreadyImported: true,
      subjectId: linkedSubjectRef.id,
    });
  }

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
      subjectId: linkedSubjectRef.id,
    },
    { status: 201 }
  );
}, "/api/library/[packId]/import");
