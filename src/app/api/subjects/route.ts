import { NextResponse, type NextRequest } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { requireAuthenticatedContext } from "@/lib/security/api-helpers";
import { createSubjectSchema } from "@/lib/validation/schemas";
import { sanitizePlainText } from "@/lib/security/sanitize";

function serializeTimestamp(val: unknown): string {
  if (val && typeof val === "object" && "toDate" in val) {
    return (val as { toDate: () => Date }).toDate().toISOString();
  }
  if (typeof val === "string") return val;
  return new Date().toISOString();
}

export async function GET(request: NextRequest) {
  const ctx = await requireAuthenticatedContext(request, {
    scope: "subjects_read",
    maxPerIp: 120,
    maxPerUser: 90,
    windowSeconds: 60,
  });
  if ("errorResponse" in ctx) return ctx.errorResponse;

  const snap = await ctx.db
    .collection("users")
    .doc(ctx.user.uid)
    .collection("subjects")
    .orderBy("createdAt", "desc")
    .limit(50)
    .get();

  const subjects = snap.docs.map((doc) => {
    const d = doc.data();
    return {
      id: doc.id,
      name: String(d.name ?? "Untitled"),
      examDate: d.examDate ? String(d.examDate) : null,
      documentCount: Number(d.documentCount ?? 0),
      createdAt: serializeTimestamp(d.createdAt),
    };
  });

  return NextResponse.json({ subjects });
}

export async function POST(request: NextRequest) {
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
        createdAt: new Date().toISOString(),
      },
    },
    { status: 201 }
  );
}
