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
      packRef: DocumentReference | null;
      packId: string | null;
      packVersion: number | null;
      packData: Record<string, unknown> | null;
    };

/**
 * Resolves the content root for a Public Library pack.
 * Versioned packs store their active snapshot under `versions/{activeVersion}`;
 * legacy snapshots without `activeVersion` fall back directly to `packRef`.
 */
export function resolvePackContentRoot(
  packRef: DocumentReference,
  packData?: Record<string, unknown> | null
): DocumentReference {
  const activeVersion = packData?.activeVersion;
  if (typeof activeVersion === "number" && Number.isInteger(activeVersion) && activeVersion >= 1) {
    return packRef.collection("versions").doc(String(activeVersion));
  }
  return packRef;
}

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
      packRef: null,
      packId: null,
      packVersion: null,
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

  const activeVersion =
    typeof packData?.activeVersion === "number" && packData.activeVersion >= 1
      ? packData.activeVersion
      : null;

  return {
    status: "ok",
    isLinked: true,
    subjectRef,
    subjectData,
    contentRef: resolvePackContentRoot(packRef, packData),
    packRef,
    packId,
    packVersion: activeVersion,
    packData,
  };
}
