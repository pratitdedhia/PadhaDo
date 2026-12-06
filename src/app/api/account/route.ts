import { NextResponse, type NextRequest } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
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

  const userRef = ctx.db.collection("users").doc(ctx.user.uid);

  // 1. Clean up linked subject subscriber counts and unpublish any packs published by this user
  const [subjectsSnap, publishedSnap] = await Promise.all([
    userRef.collection("subjects").get(),
    userRef.collection("publishedPacks").get(),
  ]);

  await Promise.all([
    ...subjectsSnap.docs
      .filter((d) => d.data()?.sourceType === "linked" && d.data()?.packId)
      .map(async (d) => {
        const packRef = ctx.db.collection("publicPacks").doc(String(d.data().packId));
        await ctx.db
          .runTransaction(async (tx) => {
            const pSnap = await tx.get(packRef);
            if (!pSnap.exists) return;
            const cur = Math.max(0, Number(pSnap.data()?.usersCount ?? 0));
            tx.update(packRef, {
              usersCount: Math.max(0, cur - 1),
              updatedAt: FieldValue.serverTimestamp(),
            });
          })
          .catch(() => undefined);
      }),
    ...publishedSnap.docs.map(async (pDoc) => {
      const packRef = ctx.db.collection("publicPacks").doc(pDoc.id);
      await ctx.db.recursiveDelete(packRef).catch(() => undefined);
    }),
  ]);

  // 2. Delete optional Cloud Storage files if Storage bucket is configured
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

  // 3. Recursively delete all user data under users/{uid}
  await ctx.db.recursiveDelete(userRef);

  // 4. Delete Firebase Auth user
  await getAdminAuth().deleteUser(ctx.user.uid);

  return NextResponse.json({ ok: true });
}
