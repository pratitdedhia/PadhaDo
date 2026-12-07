import { NextResponse, type NextRequest } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { withApiErrorHandler } from "@/lib/security/api-error";
import { requireAuthenticatedContext } from "@/lib/security/api-helpers";
import { seedDemoSubjectForUser } from "@/lib/demo/sample-subject";
import { createSubjectSchema } from "@/lib/validation/schemas";
import { sanitizePlainText } from "@/lib/security/sanitize";

function serializeTimestamp(val: unknown): string {
  if (val && typeof val === "object" && "toDate" in val) {
    return (val as { toDate: () => Date }).toDate().toISOString();
  }
  if (typeof val === "string") return val;
  return new Date().toISOString();
}

export const GET = withApiErrorHandler(async function GET(request: NextRequest) {
  const ctx = await requireAuthenticatedContext(request, {
    scope: "subjects_read",
    maxPerIp: 120,
    maxPerUser: 90,
    windowSeconds: 60,
  });
  if ("errorResponse" in ctx) return ctx.errorResponse;

  const userRef = ctx.db.collection("users").doc(ctx.user.uid);
  const subjectsCol = userRef.collection("subjects");
  let snap = await subjectsCol.orderBy("createdAt", "desc").limit(50).get();

  if (snap.empty && typeof ctx.db.batch === "function") {
    try {
      const seeded = await seedDemoSubjectForUser(ctx.db, ctx.user.uid, false);
      if (seeded.created) {
        snap = await subjectsCol.orderBy("createdAt", "desc").limit(50).get();
      }
    } catch {
      // Non-fatal if user doc/batch unavailable in stripped test mocks
    }
  }

  const linkedPackIds = Array.from(
    new Set(
      snap.docs
        .map((doc) => doc.data())
        .filter((d) => d.sourceType === "linked" && typeof d.packId === "string" && d.packId)
        .map((d) => String(d.packId))
    )
  );

  const packMap = new Map<string, Record<string, unknown>>();
  if (linkedPackIds.length > 0) {
    const packSnaps = await Promise.all(
      linkedPackIds.map((id) => ctx.db.collection("publicPacks").doc(id).get())
    );
    packSnaps.forEach((pSnap) => {
      if (pSnap.exists) {
        packMap.set(pSnap.id, pSnap.data() || {});
      }
    });
  }

  const subjects = snap.docs.map((doc) => {
    const d = doc.data();
    const isLinked = d.sourceType === "linked" && Boolean(d.packId);
    const packId = isLinked ? String(d.packId) : null;
    const packData = packId ? packMap.get(packId) : undefined;
    const packStatus = isLinked
      ? packData?.visibilityStatus === "active"
        ? "active"
        : "removed"
      : null;

    return {
      id: doc.id,
      name: String(d.name ?? "Untitled"),
      examDate: d.examDate ? String(d.examDate) : null,
      documentCount: Number(d.documentCount ?? 0),
      sourceType: isLinked ? ("linked" as const) : ("owned" as const),
      packId,
      packLicense: d.packLicense ? String(d.packLicense) : null,
      packStatus,
      isDemo: Boolean(d.isDemo),
      createdAt: serializeTimestamp(d.createdAt),
    };
  });

  return NextResponse.json({ subjects });
}, "/api/subjects");

export const POST = withApiErrorHandler(async function POST(request: NextRequest) {
  const ctx = await requireAuthenticatedContext(request, {
    scope: "subjects_write",
    maxPerIp: 30,
    maxPerUser: 20,
    windowSeconds: 60,
  });
  if ("errorResponse" in ctx) return ctx.errorResponse;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  const parsed = createSubjectSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid subject details." },
      { status: 400 }
    );
  }

  const cleanName = sanitizePlainText(parsed.data.name, 80);
  if (!cleanName) {
    return NextResponse.json(
      { error: "Subject name cannot be empty." },
      { status: 400 }
    );
  }

    const ref = ctx.db
    .collection("users")
    .doc(ctx.user.uid)
    .collection("subjects")
    .doc();

  await ref.set({
    name: cleanName,
    examDate: parsed.data.examDate ?? null,
    documentCount: 0,
    sourceType: "owned",
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  });

  return NextResponse.json(
    {
      subject: {
        id: ref.id,
        name: cleanName,
        examDate: parsed.data.examDate ?? null,
        documentCount: 0,
        sourceType: "owned",
        packId: null,
        packLicense: null,
        packStatus: null,
        createdAt: new Date().toISOString(),
      },
    },
    { status: 201 }
  );
}, "/api/subjects");
