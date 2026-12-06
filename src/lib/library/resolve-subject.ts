import "server-only";
import type { DocumentReference, Firestore } from "firebase-admin/firestore";

export type ResolvedSubjectResult =
  | { status: "not_found" }
  | {
      status: "pack_removed";
      isLinked: true;
      subjectRef: DocumentReference;
      subjectData: Record<string, unknown>;
      packId: string;
      visibilityStatus: string;
    }
  | {
      status: "ok";
      isLinked: boolean;
      subjectRef: DocumentReference;
      subjectData: Record<string, unknown>;
      contentRef: DocumentReference;
      packId: string | null;
      packData: Record<string, unknown> | null;
    };

/**
 * Resolves a student's subject under `users/{uid}/subjects/{subjectId}`.
 * If the subject is linked to a Public Library pack (`sourceType === "linked"`),
 * verifies that the referenced pack still exists and is `"active"`.
 */
export async function resolveAccessibleSubject(
  db: Firestore,
  uid: string,
  subjectId: string
): Promise<ResolvedSubjectResult> {
  const subjectRef = db
    .collection("users")
    .doc(uid)
    .collection("subjects")
    .doc(subjectId);

  const subjectSnap = await subjectRef.get();
  if (!subjectSnap.exists) {
    return { status: "not_found" };
  }

  const subjectData = subjectSnap.data() || {};
  const isLinked = subjectData.sourceType === "linked" && Boolean(subjectData.packId);

  if (!isLinked) {
    return {
      status: "ok",
      isLinked: false,
      subjectRef,
      subjectData,
      contentRef: subjectRef,
      packId: null,
      packData: null,
    };
  }

  const packId = String(subjectData.packId ?? "");
  const packRef = db.collection("publicPacks").doc(packId);
  const packSnap = await packRef.get();
  const packData = packSnap.exists ? packSnap.data() || {} : null;
  const visibilityStatus = String(packData?.visibilityStatus ?? "taken_down");

  if (!packSnap.exists || visibilityStatus !== "active") {
    return {
      status: "pack_removed",
      isLinked: true,
      subjectRef,
      subjectData,
      packId,
      visibilityStatus,
    };
  }

  return {
    status: "ok",
    isLinked: true,
    subjectRef,
    subjectData,
    contentRef: packRef,
    packId,
    packData,
  };
}
