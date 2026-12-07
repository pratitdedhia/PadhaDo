import { NextResponse, type NextRequest } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { withApiErrorHandler } from "@/lib/security/api-error";
import {
  isValidFirestoreId,
  requireAuthenticatedContext,
} from "@/lib/security/api-helpers";
import { topicMutationSchema } from "@/lib/validation/phase2-3";
import { sanitizePlainText } from "@/lib/security/sanitize";
import { recomputeSubjectScoresAndInvalidateCaches } from "@/lib/analytics/recompute-server";
import { resolveAccessibleSubject } from "@/lib/library/resolve-subject";

export const GET = withApiErrorHandler(async function GET(request: NextRequest) {
  const ctx = await requireAuthenticatedContext(request, {
    scope: "topics_read",
    maxPerIp: 120,
    maxPerUser: 90,
    windowSeconds: 60,
  });
  if ("errorResponse" in ctx) return ctx.errorResponse;

  const subjectId = request.nextUrl.searchParams.get("subjectId") || "";
  if (!isValidFirestoreId(subjectId)) {
    return NextResponse.json({ error: "Invalid subject." }, { status: 400 });
  }

  const resolved = await resolveAccessibleSubject(ctx.db, ctx.user.uid, subjectId);
  if (resolved.status === "not_found") {
    return NextResponse.json({ error: "Subject not found." }, { status: 404 });
  }
  if (resolved.status === "pack_removed") {
    return NextResponse.json({
      topics: [],
      isLinked: true,
      packRemoved: true,
      visibilityStatus: resolved.visibilityStatus,
    });
  }

  const [topicsSnap, progressSnap] = await Promise.all([
    resolved.contentRef.collection("topics").orderBy("sortOrder", "asc").get(),
    resolved.subjectRef.collection("progress").get(),
  ]);

  const progressByTopic = new Map<
    string,
    {
      status: string;
      masteryPct: number;
      liked: boolean;
      saved: boolean;
      leitnerBox: number;
      nextReviewAt: string | null;
    }
  >();
  for (const p of progressSnap.docs) {
    const d = p.data();
    const nextRev =
      d.nextReviewAt && typeof d.nextReviewAt === "object" && "toDate" in d.nextReviewAt
        ? (d.nextReviewAt as { toDate: () => Date }).toDate().toISOString()
        : null;
    progressByTopic.set(p.id, {
      status: String(d.status ?? "unseen"),
      masteryPct: Number(d.masteryPct ?? 0),
      liked: Boolean(d.liked),
      saved: Boolean(d.saved),
      leitnerBox: Number(d.leitnerBox ?? 1),
      nextReviewAt: nextRev,
    });
  }

  const topics = topicsSnap.docs.map((doc) => {
    const d = doc.data();
    const prog = progressByTopic.get(doc.id);
    return {
      id: doc.id,
      parentId: d.parentId ? String(d.parentId) : null,
      level: String(d.level ?? "topic") as "unit" | "chapter" | "topic",
      title: String(d.title ?? "Untitled"),
      sortOrder: Number(d.sortOrder ?? 0),
      estimatedMinutes: Number(d.estimatedMinutes ?? 3),
      importanceScore: Number(d.importanceScore ?? 0),
      frequency: Number(d.frequency ?? 0),
      totalMarks: Number(d.totalMarks ?? 0),
      yearsAppeared: Array.isArray(d.yearsAppeared)
        ? d.yearsAppeared.map(Number)
        : [],
      recencyScore: Number(d.recencyScore ?? 0),
      studyStatus: (prog?.status ?? "unseen") as "unseen" | "known" | "needs_revision",
      masteryPct: prog?.masteryPct ?? 0,
      liked: prog?.liked ?? false,
      saved: prog?.saved ?? false,
      leitnerBox: prog?.leitnerBox ?? 1,
      nextReviewAt: prog?.nextReviewAt ?? null,
    };
  });

  return NextResponse.json({ topics });
}, "/api/topics");

export const PATCH = withApiErrorHandler(async function PATCH(request: NextRequest) {
  const ctx = await requireAuthenticatedContext(request, {
    scope: "topics_write",
    maxPerIp: 60,
    maxPerUser: 40,
    windowSeconds: 60,
  });
  if ("errorResponse" in ctx) return ctx.errorResponse;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  const parsed = topicMutationSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid topic update." },
      { status: 400 }
    );
  }

  const data = parsed.data;
  const subjectRef = ctx.db
    .collection("users")
    .doc(ctx.user.uid)
    .collection("subjects")
    .doc(data.subjectId);

  const subjSnap = await subjectRef.get();
  if (!subjSnap.exists) {
    return NextResponse.json({ error: "Subject not found." }, { status: 404 });
  }
  if (subjSnap.data()?.sourceType === "linked") {
    return NextResponse.json(
      { error: "Linked library topics are read-only." },
      { status: 403 }
    );
  }

  const topicsCol = subjectRef.collection("topics");

  if (data.action === "rename") {
    const tRef = topicsCol.doc(data.topicId);
    const tSnap = await tRef.get();
    if (!tSnap.exists) {
      return NextResponse.json({ error: "Topic not found." }, { status: 404 });
    }
    await tRef.update({
      title: sanitizePlainText(data.title, 200),
      updatedAt: FieldValue.serverTimestamp(),
    });
    await recomputeSubjectScoresAndInvalidateCaches({
      db: ctx.db,
      uid: ctx.user.uid,
      subjectId: data.subjectId,
      invalidateTopicIds: [data.topicId],
    });
    return NextResponse.json({ ok: true });
  }

  if (data.action === "create") {
    const countSnap = await topicsCol.count().get();
    const newRef = topicsCol.doc();
    await newRef.set({
      parentId: data.parentId,
      level: data.level,
      title: sanitizePlainText(data.title, 200),
      sortOrder: countSnap.data().count + 1,
      estimatedMinutes: data.estimatedMinutes,
      importanceScore: 0,
      frequency: 0,
      totalMarks: 0,
      yearsAppeared: [],
      recencyScore: 0,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
    return NextResponse.json({ ok: true, id: newRef.id }, { status: 201 });
  }

  if (data.action === "merge") {
    if (data.sourceTopicId === data.targetTopicId) {
      return NextResponse.json(
        { error: "Choose two different topics to merge." },
        { status: 400 }
      );
    }

    const [srcSnap, tgtSnap, qSnap, childSnap] = await Promise.all([
      topicsCol.doc(data.sourceTopicId).get(),
      topicsCol.doc(data.targetTopicId).get(),
      subjectRef
        .collection("questions")
        .where("topicId", "==", data.sourceTopicId)
        .get(),
      topicsCol.where("parentId", "==", data.sourceTopicId).get(),
    ]);

    if (!srcSnap.exists || !tgtSnap.exists) {
      return NextResponse.json({ error: "Topic not found." }, { status: 404 });
    }

    const batch = ctx.db.batch();
    qSnap.docs.forEach((q) => batch.update(q.ref, { topicId: data.targetTopicId }));
    childSnap.docs.forEach((c) => batch.update(c.ref, { parentId: data.targetTopicId }));
    batch.delete(srcSnap.ref);
    await batch.commit();

    await recomputeSubjectScoresAndInvalidateCaches({
      db: ctx.db,
      uid: ctx.user.uid,
      subjectId: data.subjectId,
      invalidateTopicIds: [data.sourceTopicId, data.targetTopicId],
    });
    return NextResponse.json({ ok: true });
  }

  if (data.action === "split") {
    const tSnap = await topicsCol.doc(data.topicId).get();
    if (!tSnap.exists) {
      return NextResponse.json({ error: "Topic not found." }, { status: 404 });
    }
    const orig = tSnap.data() || {};
    const baseOrder = Number(orig.sortOrder ?? 1);
    const parentId = orig.parentId ? String(orig.parentId) : null;
    const level = String(orig.level ?? "topic");

    const batch = ctx.db.batch();
    batch.update(tSnap.ref, {
      title: sanitizePlainText(data.titles[0], 200),
      updatedAt: FieldValue.serverTimestamp(),
    });

    for (let i = 1; i < data.titles.length; i++) {
      const siblingRef = topicsCol.doc();
      batch.set(siblingRef, {
        parentId,
        level,
        title: sanitizePlainText(data.titles[i], 200),
        sortOrder: baseOrder + i,
        estimatedMinutes: Number(orig.estimatedMinutes ?? 3),
        importanceScore: 0,
        frequency: 0,
        totalMarks: 0,
        yearsAppeared: [],
        recencyScore: 0,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
    }
    await batch.commit();

    await recomputeSubjectScoresAndInvalidateCaches({
      db: ctx.db,
      uid: ctx.user.uid,
      subjectId: data.subjectId,
      invalidateTopicIds: [data.topicId],
    });
    return NextResponse.json({ ok: true });
  }

  // Delete topic + any descendant nodes, unlinking mapped questions
  const allTopicsSnap = await topicsCol.get();
  const toDelete = new Set<string>([data.topicId]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const t of allTopicsSnap.docs) {
      const pId = t.data().parentId;
      if (typeof pId === "string" && toDelete.has(pId) && !toDelete.has(t.id)) {
        toDelete.add(t.id);
        changed = true;
      }
    }
  }

  const questionsSnap = await subjectRef.collection("questions").get();
  const batch = ctx.db.batch();
  toDelete.forEach((id) => batch.delete(topicsCol.doc(id)));
  questionsSnap.docs.forEach((q) => {
    const qTopic = q.data().topicId;
    if (typeof qTopic === "string" && toDelete.has(qTopic)) {
      batch.update(q.ref, { topicId: null });
    }
  });
  await batch.commit();

  await recomputeSubjectScoresAndInvalidateCaches({
    db: ctx.db,
    uid: ctx.user.uid,
    subjectId: data.subjectId,
    invalidateTopicIds: Array.from(toDelete),
  });

  return NextResponse.json({ ok: true });
}, "/api/topics");
