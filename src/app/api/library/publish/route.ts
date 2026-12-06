import { NextResponse, type NextRequest } from "next/server";
import { FieldValue, type WriteBatch } from "firebase-admin/firestore";
import { requireAuthenticatedContext } from "@/lib/security/api-helpers";
import {
  checkDailyQuota,
  consumeDailyQuota,
  DAILY_CAPS,
} from "@/lib/security/rate-limit";
import { sanitizePlainText } from "@/lib/security/sanitize";
import { commitChunkedBatch } from "@/lib/analytics/recompute-server";
import { logSecurityEvent } from "@/lib/security/audit-log";
import { LIBRARY_LIMITS, publishPackSchema } from "@/lib/validation/library";
import {
  buildPublicPackMetadataDto,
  pickPublicChunkSnapshot,
  pickPublicLessonSnapshot,
  pickPublicQuestionSnapshot,
  pickPublicTopicSnapshot,
  validatePackContentQuality,
} from "@/lib/library/allowlist";

export async function POST(request: NextRequest) {
  const ctx = await requireAuthenticatedContext(
    request,
    {
      scope: "library_publish",
      maxPerIp: 15,
      maxPerUser: 10,
      windowSeconds: 60,
    },
    { requireVerifiedEmail: true }
  );
  if ("errorResponse" in ctx) return ctx.errorResponse;

  // Blocked publishers cannot publish or update packs
  const blockSnap = await ctx.db
    .collection("blockedPublishers")
    .doc(ctx.user.uid)
    .get();
  if (blockSnap.exists) {
    return NextResponse.json(
      { error: "Your account is restricted from publishing to the Public Library." },
      { status: 403 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = publishPackSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid publish details." },
      { status: 400 }
    );
  }

  const data = parsed.data;
  const dailyQuota = await checkDailyQuota(
    ctx.user.uid,
    "publishesCount",
    1,
    DAILY_CAPS.publishesCount
  );
  if (!dailyQuota.allowed) {
    return NextResponse.json(
      { error: "Daily publish limit reached (max 3 per day). Try again tomorrow." },
      { status: 429 }
    );
  }

  const userRef = ctx.db.collection("users").doc(ctx.user.uid);
  const subjectRef = userRef.collection("subjects").doc(data.subjectId);
  const [userSnap, subjectSnap, publishedSnap] = await Promise.all([
    userRef.get(),
    subjectRef.get(),
    userRef.collection("publishedPacks").get(),
  ]);

  if (!subjectSnap.exists) {
    return NextResponse.json({ error: "Subject not found." }, { status: 404 });
  }

  const sData = subjectSnap.data() || {};
  if (sData.sourceType === "linked") {
    return NextResponse.json(
      { error: "Linked library subjects cannot be published." },
      { status: 403 }
    );
  }

  const existingPackId =
    typeof sData.publishedPackId === "string" && sData.publishedPackId
      ? sData.publishedPackId
      : null;

  let isNewPack = true;
  let nextVersion = 1;
  let existingUsersCount = 0;
  let existingPackRef = ctx.db.collection("publicPacks").doc();

  if (existingPackId) {
    const candidateRef = ctx.db.collection("publicPacks").doc(existingPackId);
    const [ownerSnap, pSnap] = await Promise.all([
      candidateRef.collection("_internal").doc("ownership").get(),
      candidateRef.get(),
    ]);
    if (
      pSnap.exists &&
      ownerSnap.exists &&
      ownerSnap.data()?.ownerUid === ctx.user.uid &&
      pSnap.data()?.visibilityStatus !== "taken_down"
    ) {
      isNewPack = false;
      existingPackRef = candidateRef;
      nextVersion = Math.max(1, Number(pSnap.data()?.version ?? 1)) + 1;
      existingUsersCount = Math.max(0, Number(pSnap.data()?.usersCount ?? 0));
    }
  }

  if (isNewPack && publishedSnap.size >= LIBRARY_LIMITS.MAX_PACKS_PER_USER) {
    return NextResponse.json(
      {
        error: `You can keep up to ${LIBRARY_LIMITS.MAX_PACKS_PER_USER} published packs at once. Unpublish an older pack first.`,
      },
      { status: 400 }
    );
  }

  const [topicsSnap, chunksSnap, questionsSnap, lessonsSnap] = await Promise.all([
    subjectRef.collection("topics").get(),
    data.includeNoteText
      ? subjectRef.collection("chunks").where("documentKind", "==", "notes").get()
      : Promise.resolve(null),
    subjectRef.collection("questions").get(),
    subjectRef.collection("lessons").get(),
  ]);

  const topics = topicsSnap.docs.map((d) => ({ id: d.id, data: d.data() }));
  const chunks = chunksSnap ? chunksSnap.docs.map((d) => ({ id: d.id, data: d.data() })) : [];
  const questions = questionsSnap.docs.map((d) => ({ id: d.id, data: d.data() }));
  const lessons = lessonsSnap.docs
    .filter((d) => !d.data()?.insufficientMaterial)
    .map((d) => ({ id: d.id, data: d.data() }));

  const qualityCheck = validatePackContentQuality({
    topics: topics.map((t) => t.data),
    chunks: chunks.map((c) => c.data),
    questions: questions.map((q) => q.data),
    lessons: lessons.map((l) => l.data),
    includeNoteText: data.includeNoteText,
  });

  if (!qualityCheck.ok) {
    return NextResponse.json({ error: qualityCheck.reason }, { status: 400 });
  }

  // Clear old snapshot subcollections on republish before writing new version
  if (!isNewPack) {
    const [oldTopics, oldChunks, oldQuestions, oldLessons] = await Promise.all([
      existingPackRef.collection("topics").get(),
      existingPackRef.collection("chunks").get(),
      existingPackRef.collection("questions").get(),
      existingPackRef.collection("lessons").get(),
    ]);
    const clearOps: Array<(batch: WriteBatch) => void> = [
      ...oldTopics.docs.map((d) => (b: WriteBatch) => b.delete(d.ref)),
      ...oldChunks.docs.map((d) => (b: WriteBatch) => b.delete(d.ref)),
      ...oldQuestions.docs.map((d) => (b: WriteBatch) => b.delete(d.ref)),
      ...oldLessons.docs.map((d) => (b: WriteBatch) => b.delete(d.ref)),
    ];
    await commitChunkedBatch(ctx.db, clearOps);
  }

  const optedAuthorName = data.showAuthorName
    ? sanitizePlainText(
        String(userSnap.data()?.displayName ?? ctx.user.name ?? "Student"),
        60
      ) || "Student"
    : null;

  const packDocFields = {
    title: sanitizePlainText(data.title, 120),
    description: sanitizePlainText(data.description, 800),
    subjectName: sanitizePlainText(data.subjectName, 80),
    university: data.university ? sanitizePlainText(data.university, 120) : null,
    branch: sanitizePlainText(data.branch, 80),
    semester: sanitizePlainText(data.semester, 40),
    license: data.license,
    includeNoteText: data.includeNoteText,
    authorName: optedAuthorName,
    version: nextVersion,
    topicCount: topics.length,
    chunkCount: chunks.length,
    questionCount: questions.length,
    lessonCount: lessons.length,
    usersCount: existingUsersCount,
    visibilityStatus: "active" as const,
    reportCount: 0,
    takedownReason: null,
    publishedAt: isNewPack
      ? FieldValue.serverTimestamp()
      : undefined,
    updatedAt: FieldValue.serverTimestamp(),
  };

  // Remove undefined keys safely for update vs create
  const cleanMeta: Record<string, unknown> = Object.fromEntries(
    Object.entries(packDocFields).filter(([, v]) => v !== undefined)
  );

  const ops: Array<(batch: WriteBatch) => void> = [];

  ops.push((batch) => batch.set(existingPackRef, cleanMeta, { merge: true }));
  ops.push((batch) =>
    batch.set(existingPackRef.collection("_internal").doc("ownership"), {
      ownerUid: ctx.user.uid,
      sourceSubjectId: data.subjectId,
      updatedAt: FieldValue.serverTimestamp(),
    })
  );
  ops.push((batch) =>
    batch.set(userRef.collection("publishedPacks").doc(existingPackRef.id), {
      packId: existingPackRef.id,
      subjectId: data.subjectId,
      title: cleanMeta.title,
      version: nextVersion,
      updatedAt: FieldValue.serverTimestamp(),
    })
  );
  ops.push((batch) =>
    batch.update(subjectRef, {
      publishedPackId: existingPackRef.id,
      updatedAt: FieldValue.serverTimestamp(),
    })
  );

  for (const t of topics) {
    ops.push((batch) =>
      batch.set(
        existingPackRef.collection("topics").doc(t.id),
        pickPublicTopicSnapshot(t.data)
      )
    );
  }

  for (const c of chunks) {
    const snapData = pickPublicChunkSnapshot(c.data);
    ops.push((batch) =>
      batch.set(existingPackRef.collection("chunks").doc(c.id), snapData)
    );
  }

  for (const q of questions) {
    ops.push((batch) =>
      batch.set(
        existingPackRef.collection("questions").doc(q.id),
        pickPublicQuestionSnapshot(q.data)
      )
    );
  }

  for (const l of lessons) {
    ops.push((batch) =>
      batch.set(
        existingPackRef.collection("lessons").doc(l.id),
        {
          ...pickPublicLessonSnapshot(l.id, l.data),
          cachedAt: FieldValue.serverTimestamp(),
        }
      )
    );
  }

  await commitChunkedBatch(ctx.db, ops);
  await consumeDailyQuota(
    ctx.user.uid,
    "publishesCount",
    1,
    DAILY_CAPS.publishesCount
  );

  logSecurityEvent({
    event: "pack_publish",
    outcome: "allow",
    actorUid: ctx.user.uid,
    targetId: existingPackRef.id,
    scope: "library_publish",
    reasonCode: isNewPack ? "new_pack" : `version_${nextVersion}`,
  });

  const savedSnap = await existingPackRef.get();
  return NextResponse.json(
    {
      ok: true,
      pack: buildPublicPackMetadataDto(existingPackRef.id, savedSnap.data() || cleanMeta),
    },
    { status: isNewPack ? 201 : 200 }
  );
}
