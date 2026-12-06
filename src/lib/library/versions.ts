import "server-only";
import type { DocumentReference, Firestore, WriteBatch } from "firebase-admin/firestore";
import { commitChunkedBatch } from "@/lib/analytics/recompute-server";

const SNAPSHOT_SUBCOLS = ["topics", "chunks", "questions", "lessons"] as const;

/**
 * Deletes one staged or retired version snapshot under `publicPacks/{packId}/versions/{version}`.
 */
export async function deletePackVersionSnapshot(
  db: Firestore,
  versionRef: DocumentReference
): Promise<void> {
  const snaps = await Promise.all(
    SNAPSHOT_SUBCOLS.map((col) => versionRef.collection(col).get())
  );
  const ops: Array<(batch: WriteBatch) => void> = [];
  for (const snap of snaps) {
    for (const d of snap.docs) {
      ops.push((b) => b.delete(d.ref));
    }
  }
  ops.push((b) => b.delete(versionRef));
  await commitChunkedBatch(db, ops);
}

/**
 * Deletes every versioned snapshot (plus any legacy top-level subcollections) for a pack.
 */
export async function deleteAllPackSnapshots(
  db: Firestore,
  packRef: DocumentReference
): Promise<void> {
  const [versionsSnap, ...legacySnaps] = await Promise.all([
    packRef.collection("versions").get(),
    ...SNAPSHOT_SUBCOLS.map((col) => packRef.collection(col).get()),
  ]);

  const ops: Array<(batch: WriteBatch) => void> = [];

  for (const leg of legacySnaps) {
    for (const d of leg.docs) {
      ops.push((b) => b.delete(d.ref));
    }
  }

  for (const vDoc of versionsSnap.docs) {
    const subSnaps = await Promise.all(
      SNAPSHOT_SUBCOLS.map((col) => vDoc.ref.collection(col).get())
    );
    for (const s of subSnaps) {
      for (const d of s.docs) {
        ops.push((b) => b.delete(d.ref));
      }
    }
    ops.push((b) => b.delete(vDoc.ref));
  }

  await commitChunkedBatch(db, ops);
}
