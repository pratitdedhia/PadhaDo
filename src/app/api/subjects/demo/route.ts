import { NextResponse, type NextRequest } from "next/server";
import { withApiErrorHandler } from "@/lib/security/api-error";
import { requireAuthenticatedContext } from "@/lib/security/api-helpers";
import { seedDemoSubjectForUser } from "@/lib/demo/sample-subject";

export const POST = withApiErrorHandler(async function POST(request: NextRequest) {
  const ctx = await requireAuthenticatedContext(request, {
    scope: "subjects_demo_seed",
    maxPerIp: 20,
    maxPerUser: 10,
    windowSeconds: 60,
  });
  if ("errorResponse" in ctx) return ctx.errorResponse;

  const result = await seedDemoSubjectForUser(ctx.db, ctx.user.uid, true);

  return NextResponse.json(
    {
      ok: true,
      created: result.created,
      subject: result.subject,
    },
    { status: result.created ? 201 : 200 }
  );
}, "/api/subjects/demo");
