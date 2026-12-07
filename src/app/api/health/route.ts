import { NextResponse } from "next/server";
import { withApiErrorHandler } from "@/lib/security/api-error";

export const GET = withApiErrorHandler(async function GET() {
  try {
    return NextResponse.json({
      ok: true,
      status: "ok",
    });
  } catch {
    return NextResponse.json(
      {
        ok: false,
        status: "degraded",
      },
      { status: 200 }
    );
  }
}, "/api/health");
