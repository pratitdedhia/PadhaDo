import "server-only";
import { FieldValue, type Firestore } from "firebase-admin/firestore";
import { computeTopicMetrics, type QuestionForScoring } from "@/lib/analytics/importance";

/**
 * Recomputes importance metrics for every topic in a subject from its mapped PYQ questions,
 * and invalidates affected cached lessons and quizzes.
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

  const batch = db.batch();
  const targetTopicSet = invalidateTopicIds ? new Set(invalidateTopicIds) : null;

  for (const tDoc of topicsSnap.docs) {
    const mapped = questionsByTopic.get(tDoc.id) ?? [];
    const metrics = computeTopicMetrics(mapped);
    batch.update(tDoc.ref, {
      frequency: metrics.frequency,
      totalMarks: metrics.totalMarks,
      yearsAppeared: metrics.yearsAppeared,
      recencyScore: metrics.recencyScore,
      importanceScore: metrics.importanceScore,
      updatedAt: FieldValue.serverTimestamp(),
    });
  }

  // Invalidate cached lessons
  for (const lDoc of lessonsSnap.docs) {
    const lTopicId = String(lDoc.data().topicId ?? "");
    if (invalidateAllLessons || (targetTopicSet && targetTopicSet.has(lTopicId))) {
      batch.delete(lDoc.ref);
    }
  }

  // Invalidate cached quizzes referencing affected topics (or all on structural edits)
  for (const qzDoc of quizzesSnap.docs) {
    const topicIds: string[] = Array.isArray(qzDoc.data().topicIds)
      ? qzDoc.data().topicIds
      : [];
    if (
      invalidateAllLessons ||
      (targetTopicSet && topicIds.some((id) => targetTopicSet.has(id)))
    ) {
      batch.delete(qzDoc.ref);
    }
  }

  await batch.commit();
}
