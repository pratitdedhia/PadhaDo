import { NextResponse, type NextRequest } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { withApiErrorHandler } from "@/lib/security/api-error";
import { requireAuthenticatedContext } from "@/lib/security/api-helpers";
import { onboardingSchema } from "@/lib/validation/schemas";
import { sanitizePlainText } from "@/lib/security/sanitize";

export const GET = withApiErrorHandler(async function GET(request: NextRequest) {
  const ctx = await requireAuthenticatedContext(request, {
    scope: "profile_read",
    maxPerIp: 120,
    maxPerUser: 90,
    windowSeconds: 60,
  });
  if ("errorResponse" in ctx) return ctx.errorResponse;

  const userRef = ctx.db.collection("users").doc(ctx.user.uid);
  const snap = await userRef.get();

  if (!snap.exists) {
    const initialProfile = {
      displayName: ctx.user.name || ctx.user.email?.split("@")[0] || "Student",
      email: ctx.user.email || null,
      onboardingCompleted: false,
      rightsAcceptedAt: null,
      streakCount: 0,
      lastStudyDate: null,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    };
    await userRef.set(initialProfile, { merge: true });
    return NextResponse.json({
      profile: {
        displayName: initialProfile.displayName,
        onboardingCompleted: false,
        rightsAccepted: false,
        streakCount: 0,
      },
    });
  }

  const data = snap.data() || {};
  return NextResponse.json({
    profile: {
      displayName: data.displayName ?? "Student",
      onboardingCompleted: Boolean(data.onboardingCompleted),
      rightsAccepted: Boolean(data.rightsAcceptedAt),
      streakCount: Number(data.streakCount ?? 0),
    },
  });
}, "/api/onboarding");

export const PATCH = withApiErrorHandler(async function PATCH(request: NextRequest) {
  const ctx = await requireAuthenticatedContext(request, {
    scope: "onboarding",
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

  const parsed = onboardingSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid input." },
      { status: 400 }
    );
  }

  const userRef = ctx.db.collection("users").doc(ctx.user.uid);
  const existingSnap = await userRef.get();

  const updatePayload: Record<string, unknown> = {
    updatedAt: FieldValue.serverTimestamp(),
  };

  if (parsed.data.onboardingCompleted !== undefined) {
    updatePayload.onboardingCompleted = parsed.data.onboardingCompleted;
  }
  if (
    parsed.data.rightsAccepted === true &&
    !existingSnap.data()?.rightsAcceptedAt
  ) {
    updatePayload.rightsAcceptedAt = FieldValue.serverTimestamp();
    updatePayload.rightsVersion = "2026-12-07";
  }
  if (parsed.data.displayName) {
    updatePayload.displayName = sanitizePlainText(parsed.data.displayName, 60);
  }

  await userRef.set(updatePayload, { merge: true });

  return NextResponse.json({ ok: true });
}, "/api/onboarding");
