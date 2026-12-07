import { NextResponse, type NextRequest } from "next/server";
import { FieldValue, Timestamp } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import { getAdminAuth } from "@/lib/firebase-admin";
import { withApiErrorHandler } from "@/lib/security/api-error";
import { logSecurityEvent } from "@/lib/security/audit-log";
import { requireAuthenticatedContext } from "@/lib/security/api-helpers";
import { deleteAccountSchema } from "@/lib/validation/phase4-5";

const RECENT_LOGIN_MAX_AGE_SECONDS = 5 * 60;

type DeletionStep =
  | "decrement_linked_packs"
  | "unpublish_owned_packs"
  | "delete_storage"
  | "delete_user_data"
  | "delete_auth_user";

interface DeletionProgressState {
  status: "in_progress" | "completed" | "failed";
  completedSteps: DeletionStep[];
  processedLinkedPackIds: string[];
  deletedOwnedPackIds: string[];
  lastStep: DeletionStep | null;
  lastError: string | null;
}

function normalizeProgress(raw: Record<string, unknown> | undefined): DeletionProgressState {
  return {
    status:
      raw?.status === "completed" || raw?.status === "failed"
        ? raw.status
        : "in_progress",
    completedSteps: Array.isArray(raw?.completedSteps)
      ? raw.completedSteps.map(String) as DeletionStep[]
      : [],
    processedLinkedPackIds: Array.isArray(raw?.processedLinkedPackIds)
      ? raw.processedLinkedPackIds.map(String)
      : [],
    deletedOwnedPackIds: Array.isArray(raw?.deletedOwnedPackIds)
      ? raw.deletedOwnedPackIds.map(String)
      : [],
    lastStep: typeof raw?.lastStep === "string" ? (raw.lastStep as DeletionStep) : null,
    lastError: typeof raw?.lastError === "string" ? raw.lastError : null,
  };
}

export const DELETE = withApiErrorHandler(async function DELETE(request: NextRequest) {
  const ctx = await requireAuthenticatedContext(request, {
    scope: "account_delete",
    maxPerIp: 10,
    maxPerUser: 5,
    windowSeconds: 300,
  });
  if ("errorResponse" in ctx) return ctx.errorResponse;

  // Enforce recent re-authentication before permanent account deletion
  const nowSec = Math.floor(Date.now() / 1000);
  if (
    typeof ctx.user.authTime !== "number" ||
    nowSec - ctx.user.authTime > RECENT_LOGIN_MAX_AGE_SECONDS
  ) {
    return NextResponse.json(
      {
        error:
          "Please confirm your current password (or confirm with Google) before deleting your account.",
        code: "REQUIRES_RECENT_LOGIN",
      },
      { status: 403 }
    );
  }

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

  const uid = ctx.user.uid;
  const userRef = ctx.db.collection("users").doc(uid);
  const progressRef = ctx.db.collection("_accountDeletions").doc(uid);

  const existingProgressSnap = await progressRef.get();
  const state = normalizeProgress(
    existingProgressSnap.exists ? existingProgressSnap.data() : undefined
  );

  const saveProgress = async (
    nextStatus: DeletionProgressState["status"],
    lastStep: DeletionStep,
    lastError: string | null = null
  ) => {
    state.status = nextStatus;
    state.lastStep = lastStep;
    state.lastError = lastError;
    await progressRef.set(
      {
        uid,
        status: state.status,
        completedSteps: state.completedSteps,
        processedLinkedPackIds: state.processedLinkedPackIds,
        deletedOwnedPackIds: state.deletedOwnedPackIds,
        lastStep: state.lastStep,
        lastError: state.lastError,
        updatedAt: FieldValue.serverTimestamp(),
        expiresAt: Timestamp.fromMillis(Date.now() + 7 * 86_400_000),
      },
      { merge: true }
    );
  };

  let currentStep: DeletionStep = "decrement_linked_packs";

  try {
    // Step 1: Decrement subscriber counts on linked public packs (idempotent via processedLinkedPackIds)
    if (!state.completedSteps.includes("decrement_linked_packs")) {
      currentStep = "decrement_linked_packs";
      const subjectsSnap = await userRef.collection("subjects").get();
      const linkedPackIds = Array.from(
        new Set(
          subjectsSnap.docs
            .filter((d) => d.data()?.sourceType === "linked" && d.data()?.packId)
            .map((d) => String(d.data().packId))
        )
      );

      for (const packId of linkedPackIds) {
        if (state.processedLinkedPackIds.includes(packId)) continue;
        const packRef = ctx.db.collection("publicPacks").doc(packId);
        await ctx.db.runTransaction(async (tx) => {
          const pSnap = await tx.get(packRef);
          if (!pSnap.exists) return;
          const cur = Math.max(0, Number(pSnap.data()?.usersCount ?? 0));
          tx.update(packRef, {
            usersCount: Math.max(0, cur - 1),
            updatedAt: FieldValue.serverTimestamp(),
          });
        });
        state.processedLinkedPackIds.push(packId);
        await saveProgress("in_progress", "decrement_linked_packs");
      }

      state.completedSteps.push("decrement_linked_packs");
      await saveProgress("in_progress", "decrement_linked_packs");
    }

    // Step 2: Delete any public packs published by this user (idempotent via deletedOwnedPackIds)
    if (!state.completedSteps.includes("unpublish_owned_packs")) {
      currentStep = "unpublish_owned_packs";
      const publishedSnap = await userRef.collection("publishedPacks").get();
      for (const pDoc of publishedSnap.docs) {
        if (state.deletedOwnedPackIds.includes(pDoc.id)) continue;
        const packRef = ctx.db.collection("publicPacks").doc(pDoc.id);
        await ctx.db.recursiveDelete(packRef);
        state.deletedOwnedPackIds.push(pDoc.id);
        await saveProgress("in_progress", "unpublish_owned_packs");
      }

      state.completedSteps.push("unpublish_owned_packs");
      await saveProgress("in_progress", "unpublish_owned_packs");
    }

    // Step 3: Delete optional Cloud Storage files if Storage is enabled
    if (!state.completedSteps.includes("delete_storage")) {
      currentStep = "delete_storage";
      const bucketName = process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET;
      if (
        process.env.NEXT_PUBLIC_ENABLE_FIREBASE_STORAGE === "true" &&
        bucketName
      ) {
        try {
          const bucket = getStorage().bucket(bucketName);
          await bucket.deleteFiles({ prefix: `users/${uid}/` });
        } catch {
          // Ignore if bucket does not exist on Spark free plan
        }
      }
      state.completedSteps.push("delete_storage");
      await saveProgress("in_progress", "delete_storage");
    }

    // Step 4: Recursively delete all user data under users/{uid}
    if (!state.completedSteps.includes("delete_user_data")) {
      currentStep = "delete_user_data";
      await ctx.db.recursiveDelete(userRef);
      state.completedSteps.push("delete_user_data");
      await saveProgress("in_progress", "delete_user_data");
    }

    // Step 5: Delete Firebase Auth user (tolerate already-deleted user on retry)
    if (!state.completedSteps.includes("delete_auth_user")) {
      currentStep = "delete_auth_user";
      try {
        await getAdminAuth().deleteUser(uid);
      } catch (err) {
        const code =
          err && typeof err === "object" && "code" in err
            ? String((err as { code?: string }).code)
            : "";
        if (code !== "auth/user-not-found") {
          throw err;
        }
      }
      state.completedSteps.push("delete_auth_user");
      await saveProgress("completed", "delete_auth_user");
    }
  } catch {
    await saveProgress("failed", currentStep, "Step interrupted; safe to retry.").catch(
      () => undefined
    );
    return NextResponse.json(
      {
        error:
          "We started deleting your account, but hit a temporary interruption. Please tap Delete again to finish cleanly.",
        code: "DELETE_INTERRUPTED_RETRYABLE",
        completedSteps: state.completedSteps,
      },
      { status: 500 }
    );
  }

  logSecurityEvent({
    event: "account_delete",
    outcome: "allow",
    actorUid: uid,
    scope: "account_delete",
  });

  return NextResponse.json({
    ok: true,
    completedSteps: state.completedSteps,
    message: "Your account and all study data have been permanently deleted.",
  });
}, "/api/account");
