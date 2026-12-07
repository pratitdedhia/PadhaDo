import {
  FieldValue,
  type DocumentReference,
  type Firestore,
  type WriteBatch,
} from "firebase-admin/firestore";
import { commitChunkedBatch } from "@/lib/analytics/recompute-server";
import { sanitizePlainText } from "@/lib/security/sanitize";
import type { z } from "zod";
import type { aiTopicOutlineSchema } from "@/lib/validation/phase2-3";

type TopicOutline = z.infer<typeof aiTopicOutlineSchema>;

function normalizeTopicTitle(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/**
 * Safely persists a regenerated topic outline in <= 400-op chunked batches.
 * New topics are committed BEFORE deleting previous ones (with automatic rollback
 * if creation fails partway), and existing PYQ-to-topic mappings whose normalized title
 * still exists are preserved seamlessly.
 */
export async function persistGeneratedTopicsSafely(params: {
  db: Firestore;
  subjectRef: DocumentReference;
  outline: TopicOutline;
}): Promise<{
  createdCount: number;
  preservedMappings: number;
  unlinkedMappings: number;
}> {
  const { db, subjectRef, outline } = params;
  const topicsCol = subjectRef.collection("topics");

  const [existingTopics, existingQuestions] = await Promise.all([
    topicsCol.get(),
    subjectRef.collection("questions").get(),
  ]);

  const oldTopicTitleById = new Map<string, string>();
  for (const doc of existingTopics.docs) {
    const data = doc.data();
    if (data.level === "topic" && typeof data.title === "string") {
      oldTopicTitleById.set(doc.id, normalizeTopicTitle(data.title));
    }
  }

  const createOps: Array<(batch: WriteBatch) => void> = [];
  const createdRefs: DocumentReference[] = [];
  const newLeafTopicIdByNormTitle = new Map<string, string>();
  let order = 1;

  for (const unit of outline.units) {
    const unitRef = topicsCol.doc();
    createdRefs.push(unitRef);
    const unitTitle = sanitizePlainText(unit.title, 180);
    const unitOrder = order++;
    createOps.push((batch) =>
      batch.set(unitRef, {
        parentId: null,
        level: "unit",
        title: unitTitle,
        sortOrder: unitOrder,
        estimatedMinutes: 5,
        importanceScore: 0,
        frequency: 0,
        totalMarks: 0,
        yearsAppeared: [],
        recencyScore: 0,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      })
    );

    for (const chapter of unit.chapters) {
      const chapRef = topicsCol.doc();
      createdRefs.push(chapRef);
      const chapTitle = sanitizePlainText(chapter.title, 180);
      const chapOrder = order++;
      createOps.push((batch) =>
        batch.set(chapRef, {
          parentId: unitRef.id,
          level: "chapter",
          title: chapTitle,
          sortOrder: chapOrder,
          estimatedMinutes: 4,
          importanceScore: 0,
          frequency: 0,
          totalMarks: 0,
          yearsAppeared: [],
          recencyScore: 0,
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        })
      );

      for (const topic of chapter.topics) {
        const topicRef = topicsCol.doc();
        createdRefs.push(topicRef);
        const topicTitle = sanitizePlainText(topic.title, 180);
        const topicOrder = order++;
        const norm = normalizeTopicTitle(topicTitle);
        if (norm && !newLeafTopicIdByNormTitle.has(norm)) {
          newLeafTopicIdByNormTitle.set(norm, topicRef.id);
        }

        createOps.push((batch) =>
          batch.set(topicRef, {
            parentId: chapRef.id,
            level: "topic",
            title: topicTitle,
            sortOrder: topicOrder,
            estimatedMinutes: topic.estimatedMinutes,
            importanceScore: 0,
            frequency: 0,
            totalMarks: 0,
            yearsAppeared: [],
            recencyScore: 0,
            createdAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
          })
        );
      }
    }
  }

  // Stage 1: Commit new outline first. Roll back newly written docs if any chunk fails,
  // leaving existing topics and questions completely intact.
  try {
    await commitChunkedBatch(db, createOps);
  } catch (err) {
    await commitChunkedBatch(
      db,
      createdRefs.map((ref) => (batch) => batch.delete(ref))
    ).catch(() => undefined);
    throw err;
  }

  // Stage 2: Remap existing questions where normalized topic title still matches (or unlink),
  // and delete only the old topic docs in <= 400-op batches.
  let preservedMappings = 0;
  let unlinkedMappings = 0;
  const finalizeOps: Array<(batch: WriteBatch) => void> = [];

  for (const qDoc of existingQuestions.docs) {
    const oldTopicId = qDoc.data().topicId;
    if (typeof oldTopicId !== "string" || !oldTopicId) continue;
    const oldNorm = oldTopicTitleById.get(oldTopicId) || "";
    const matchedNewId = oldNorm ? newLeafTopicIdByNormTitle.get(oldNorm) ?? null : null;
    if (matchedNewId) {
      preservedMappings += 1;
      finalizeOps.push((batch) =>
        batch.update(qDoc.ref, {
          topicId: matchedNewId,
          updatedAt: FieldValue.serverTimestamp(),
        })
      );
    } else {
      unlinkedMappings += 1;
      finalizeOps.push((batch) =>
        batch.update(qDoc.ref, {
          topicId: null,
          updatedAt: FieldValue.serverTimestamp(),
        })
      );
    }
  }

  for (const oldTopic of existingTopics.docs) {
    finalizeOps.push((batch) => batch.delete(oldTopic.ref));
  }

  if (finalizeOps.length > 0) {
    await commitChunkedBatch(db, finalizeOps);
  }

  return {
    createdCount: createdRefs.length,
    preservedMappings,
    unlinkedMappings,
  };
}
