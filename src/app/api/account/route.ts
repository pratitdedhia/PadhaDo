import { NextResponse, type NextRequest } from "next/server";
import { getStorage } from "firebase-admin/storage";
import { getAdminAuth } from "@/lib/firebase-admin";
import { requireAuthenticatedContext } from "@/lib/security/api-helpers";
import { deleteAccountSchema } from "@/lib/validation/phase4-5";

export async function DELETE(request: NextRequest) {
  const ctx = await requireAuthenticatedContext(request, {
    scope: "account_delete",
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

  const parsed = deleteAccountSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Type "DELETE MY ACCOUNT" to confirm permanent deletion.' },
      { status: 400 }
    );
  }

  // 1. Delete optional Cloud Storage files if Storage bucket is configured
  const bucketName = process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET;
  if (
    process.env.NEXT_PUBLIC_ENABLE_FIREBASE_STORAGE === "true" &&
    bucketName
  ) {
    try {
      const bucket = getStorage().bucket(bucketName);
      await bucket.deleteFiles({ prefix: `users/${ctx.user.uid}/` });
    } catch {
      // Ignore if bucket does not exist on Spark free plan
    }
  }

  // 2. Recursively delete all user data under users/{uid}
  await ctx.db.recursiveDelete(ctx.db.collection("users").doc(ctx.user.uid));

  // 3. Delete Firebase Auth user
  await getAdminAuth().deleteUser(ctx.user.uid);

  return NextResponse.json({ ok: true });
}
