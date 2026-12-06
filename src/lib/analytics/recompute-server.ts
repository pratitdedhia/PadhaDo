import "server-only";
import { FieldValue, type Firestore, type WriteBatch } from "firebase-admin/firestore";
import { computeTopicMetrics, type QuestionForScoring } from "@/lib/analytics/importance";

const MAX_BATCH_OPS = 400;

export async function commitChunkedBatch(
  db: Firestore,
  ops: Array<(batch: WriteBatch) => void>
): Promise<void> {
  for (let i = 0; i < ops.length; i += MAX_BATCH_OPS) {
    const slice = ops.slice(i, i + MAX_BATCH_OPS);
    const batch = db.batch();
    for (const op of slice) {
      op(batch);
    }
    await batch.commit();
  }
}

/**
 * Recomputes importance metrics for every topic in a subject from its mapped PYQ questions,
 * and invalidates affected cached lessons and quizzes in batches of at most 400 operations.
 */
export async function recomputeSubjectScoresAndInvalidateCaches(params: {
  db: Firestore;
  uid: string;
  subjectId: string;
  invalidateTopicIds?: string[];
  invalidateAllLessons?: boolean;
}) {
  const { db, uid, subjectId, invalidateTopicIds, invalidateAllLessons } = params;
  const subjectRef = db
    .collection("users")
    .doc(uid)
    .collection("subjects")
    .doc(subjectId);

  const [topicsSnap, questionsSnap, lessonsSnap, quizzesSnap] = await Promise.all([
    subjectRef.collection("topics").get(),
    subjectRef.collection("questions").get(),
    subjectRef.collection("lessons").get(),
    subjectRef.collection("quizzes").get(),
  ]);

  const questionsByTopic = new Map<string, QuestionForScoring[]>();
  for (const qDoc of questionsSnap.docs) {
    const q = qDoc.data();
    const topicId = typeof q.topicId === "string" ? q.topicId : null;
    if (!topicId) continue;
    const list = questionsByTopic.get(topicId) ?? [];
    list.push({
      id: qDoc.id,
      topicId,
      marks: Number(q.marks ?? 0),
      year: typeof q.year === "number" ? q.year : null,
    });
    questionsByTopic.set(topicId, list);
  }

  const ops: Array<(batch: WriteBatch) => void> = [];
  const targetTopicSet = invalidateTopicIds ? new Set(invalidateTopicIds) : null;

  for (const tDoc of topicsSnap.docs) {
    const mapped = questionsByTopic.get(tDoc.id) ?? [];
    const metrics = computeTopicMetrics(mapped);
    ops.push((batch) =>
      batch.update(tDoc.ref, {
        frequency: metrics.frequency,
        totalMarks: metrics.totalMarks,
        yearsAppeared: metrics.yearsAppeared,
        recencyScore: metrics.recencyScore,
        importanceScore: metrics.importanceScore,
        updatedAt: FieldValue.serverTimestamp(),
      })
    );
  }

  for (const lDoc of lessonsSnap.docs) {
    const lTopicId = String(lDoc.data().topicId ?? "");
    if (invalidateAllLessons || (targetTopicSet && targetTopicSet.has(lTopicId))) {
      ops.push((batch) => batch.delete(lDoc.ref));
    }
  }

  for (const qzDoc of quizzesSnap.docs) {
    const topicIds: string[] = Array.isArray(qzDoc.data().topicIds)
      ? qzDoc.data().topicIds
      : [];
    if (
      invalidateAllLessons ||
      (targetTopicSet && topicIds.some((id) => targetTopicSet.has(id)))
    ) {
      ops.push((batch) => batch.delete(qzDoc.ref));
    }
  }

  await commitChunkedBatch(db, ops);
}

/**
 * Deletes cached lessons and quizzes for a subject (for example when new notes finish processing)
 * in batches of at most 400 operations.
 */
export async function invalidateSubjectStudyCaches(params: {
  db: Firestore;
  uid: string;
  subjectId: string;
  onlyInsufficient?: boolean;
}): Promise<number> {
  const { db, uid, subjectId, onlyInsufficient = false } = params;
  const subjectRef = db
    .collection("users")
    .doc(uid)
    .collection("subjects")
    .doc(subjectId);

  const [lessonsSnap, quizzesSnap] = await Promise.all([
    subjectRef.collection("lessons").get(),
    subjectRef.collection("quizzes").get(),
  ]);

  const ops: Array<(batch: WriteBatch) => void> = [];
  for (const lDoc of lessonsSnap.docs) {
    if (!onlyInsufficient || Boolean(lDoc.data()?.insufficientMaterial)) {
      ops.push((batch) => batch.delete(lDoc.ref));
    }
  }
  for (const qzDoc of quizzesSnap.docs) {
    if (!onlyInsufficient) {
      ops.push((batch) => batch.delete(qzDoc.ref));
    }
  }

  await commitChunkedBatch(db, ops);
  return ops.length;
}
