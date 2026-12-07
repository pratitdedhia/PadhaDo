import { NextResponse, type NextRequest } from "next/server";
import { FieldValue, type WriteBatch } from "firebase-admin/firestore";
import { withApiErrorHandler } from "@/lib/security/api-error";
import { requireAuthenticatedContext } from "@/lib/security/api-helpers";
import {
  commitQuotaReservation,
  DAILY_CAPS,
  quotaExceededResponse,
  refundQuotaReservation,
  reserveDailyQuota,
} from "@/lib/security/rate-limit";
import { sanitizePlainText } from "@/lib/security/sanitize";
import { commitChunkedBatch } from "@/lib/analytics/recompute-server";
import { logSecurityEvent } from "@/lib/security/audit-log";
import { deletePackVersionSnapshot } from "@/lib/library/versions";
import { redactPiiInText, scanPackContentForPii } from "@/lib/library/pii-scan";
import { LIBRARY_LIMITS, publishPackSchema } from "@/lib/validation/library";
import {
  buildPublicPackMetadataDto,
  pickPublicChunkSnapshot,
  pickPublicLessonSnapshot,
  pickPublicQuestionSnapshot,
  pickPublicTopicSnapshot,
  validatePackContentQuality,
} from "@/lib/library/allowlist";

export const POST = withApiErrorHandler(async function POST(request: NextRequest) {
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
  const idempotencyKey =
    request.headers.get("x-idempotency-key") ||
    request.headers.get("idempotency-key") ||
    undefined;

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
  let oldActiveVersion: number | null = null;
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
      const pData = pSnap.data() || {};
      const currentVer = Math.max(1, Number(pData.activeVersion ?? pData.version ?? 1));
      oldActiveVersion =
        typeof pData.activeVersion === "number" && pData.activeVersion >= 1
          ? pData.activeVersion
          : null;
      nextVersion = currentVer + 1;
      existingUsersCount = Math.max(0, Number(pData.usersCount ?? 0));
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

  const piiScan = scanPackContentForPii({
    includeNoteText: data.includeNoteText,
    topics: topics.map((t) => t.data),
    chunks: chunks.map((c) => c.data),
    questions: questions.map((q) => q.data),
    lessons: lessons.map((l) => l.data),
    metadataTexts: [
      { label: "Title", text: data.title },
      { label: "Description", text: data.description },
      { label: "Subject name", text: data.subjectName },
      { label: "Branch", text: data.branch },
      { label: "University", text: data.university || "" },
    ],
  });

  if (piiScan.totalMatches > 0 && !data.redactPii) {
    return NextResponse.json(
      {
        error: `Found ${piiScan.totalMatches} personal detail(s) (email, phone number, or enrollment/roll number). Remove them or enable auto-redaction before publishing.`,
        piiFindings: piiScan,
      },
      { status: 400 }
    );
  }

  const maybeRedact = (text: string) =>
    data.redactPii ? redactPiiInText(text) : text;

  const optedAuthorName = data.showAuthorName
    ? sanitizePlainText(
        String(userSnap.data()?.displayName ?? ctx.user.name ?? "Student"),
        60
      ) || "Student"
    : null;

  const packDocFields = {
    title: sanitizePlainText(maybeRedact(data.title), 120),
    description: sanitizePlainText(maybeRedact(data.description), 800),
    subjectName: sanitizePlainText(maybeRedact(data.subjectName), 80),
    university: data.university
      ? sanitizePlainText(maybeRedact(data.university), 120)
      : null,
    branch: sanitizePlainText(maybeRedact(data.branch), 80),
    semester: sanitizePlainText(data.semester, 40),
    license: data.license,
    includeNoteText: data.includeNoteText,
    authorName: optedAuthorName,
    version: nextVersion,
    activeVersion: nextVersion,
    topicCount: topics.length,
    chunkCount: chunks.length,
    questionCount: questions.length,
    lessonCount: lessons.length,
    usersCount: existingUsersCount,
    visibilityStatus: "active" as const,
    reportCount: 0,
    eligibleReportCount: 0,
    takedownReason: null,
    publishedAt: isNewPack
      ? FieldValue.serverTimestamp()
      : undefined,
    updatedAt: FieldValue.serverTimestamp(),
  };

  const cleanMeta: Record<string, unknown> = Object.fromEntries(
    Object.entries(packDocFields).filter(([, v]) => v !== undefined)
  );

  // Stage all snapshot data under `versions/{nextVersion}` BEFORE switching `activeVersion`.
  // If any batch fails mid-publish, the previous version remains live and untouched.
  const stagedVersionRef = existingPackRef.collection("versions").doc(String(nextVersion));
  const snapshotOps: Array<(batch: WriteBatch) => void> = [];

  snapshotOps.push((batch) =>
    batch.set(stagedVersionRef, {
      version: nextVersion,
      includeNoteText: data.includeNoteText,
      createdAt: FieldValue.serverTimestamp(),
    })
  );

  for (const t of topics) {
    const snap = pickPublicTopicSnapshot(t.data);
    if (data.redactPii) {
      snap.title = maybeRedact(snap.title);
    }
    snapshotOps.push((batch) =>
      batch.set(stagedVersionRef.collection("topics").doc(t.id), snap)
    );
  }

  for (const c of chunks) {
    const snapData = pickPublicChunkSnapshot(c.data);
    if (data.redactPii) {
      snapData.headingPath = snapData.headingPath
        ? maybeRedact(snapData.headingPath)
        : null;
      snapData.text = maybeRedact(snapData.text);
    }
    snapshotOps.push((batch) =>
      batch.set(stagedVersionRef.collection("chunks").doc(c.id), snapData)
    );
  }

  for (const q of questions) {
    const snap = pickPublicQuestionSnapshot(q.data);
    if (data.redactPii) {
      snap.questionNumber = maybeRedact(snap.questionNumber);
      snap.questionText = maybeRedact(snap.questionText);
    }
    snapshotOps.push((batch) =>
      batch.set(stagedVersionRef.collection("questions").doc(q.id), snap)
    );
  }

  for (const l of lessons) {
    const snap = pickPublicLessonSnapshot(l.id, l.data, data.includeNoteText);
    if (data.redactPii) {
      snap.title = maybeRedact(snap.title);
      snap.simpleExplanation = maybeRedact(snap.simpleExplanation);
      snap.examAnswer = maybeRedact(snap.examAnswer);
      snap.visualAid = {
        ...snap.visualAid,
        label: maybeRedact(snap.visualAid.label),
        content: maybeRedact(snap.visualAid.content),
      };
      snap.sourceCitations = snap.sourceCitations.map((cit) => ({
        ...cit,
        excerpt: maybeRedact(cit.excerpt),
      }));
    }
    snapshotOps.push((batch) =>
      batch.set(stagedVersionRef.collection("lessons").doc(l.id), {
        ...snap,
        cachedAt: FieldValue.serverTimestamp(),
      })
    );
  }

  const publishReservation = await reserveDailyQuota(
    ctx.user.uid,
    "publishesCount",
    1,
    DAILY_CAPS.publishesCount,
    { idempotencyKey }
  );
  if (!publishReservation.allowed) {
    return quotaExceededResponse(
      "Daily publish limit reached (max 3 per day). Limits reset at 00:00 UTC."
    );
  }

  try {
    await commitChunkedBatch(ctx.db, snapshotOps);
  } catch {
    // Clean up partially written staged version & refund reserved publish quota
    await Promise.all([
      deletePackVersionSnapshot(ctx.db, stagedVersionRef),
      refundQuotaReservation(publishReservation),
    ]).catch(() => undefined);
    return NextResponse.json(
      { error: "Could not finish publishing this pack version. Your previous version remains unchanged." },
      { status: 500 }
    );
  }

  // Atomically switch pack pointer (`activeVersion`) only after the full staged snapshot succeeds
  const pointerOps: Array<(batch: WriteBatch) => void> = [
    (batch) => batch.set(existingPackRef, cleanMeta, { merge: true }),
    (batch) =>
      batch.set(existingPackRef.collection("_internal").doc("ownership"), {
        ownerUid: ctx.user.uid,
        sourceSubjectId: data.subjectId,
        updatedAt: FieldValue.serverTimestamp(),
      }),
    (batch) =>
      batch.set(userRef.collection("publishedPacks").doc(existingPackRef.id), {
        packId: existingPackRef.id,
        subjectId: data.subjectId,
        title: cleanMeta.title,
        version: nextVersion,
        updatedAt: FieldValue.serverTimestamp(),
      }),
    (batch) =>
      batch.update(subjectRef, {
        publishedPackId: existingPackRef.id,
        updatedAt: FieldValue.serverTimestamp(),
      }),
  ];

  try {
    await commitChunkedBatch(ctx.db, pointerOps);
  } catch (err) {
    await Promise.all([
      deletePackVersionSnapshot(ctx.db, stagedVersionRef),
      refundQuotaReservation(publishReservation),
    ]).catch(() => undefined);
    throw err;
  }

  // Best-effort cleanup of the previous version AFTER the switch has succeeded
  if (!isNewPack && oldActiveVersion && oldActiveVersion !== nextVersion) {
    await deletePackVersionSnapshot(
      ctx.db,
      existingPackRef.collection("versions").doc(String(oldActiveVersion))
    ).catch(() => undefined);
  }
  await commitQuotaReservation(publishReservation);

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
}, "/api/library/publish");
