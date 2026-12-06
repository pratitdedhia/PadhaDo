import { NextResponse, type NextRequest } from "next/server";
import { requireAuthenticatedContext } from "@/lib/security/api-helpers";
import {
  buildUsageMeters,
  getDailyUsage,
  getTodayUtcKey,
} from "@/lib/security/rate-limit";

export async function GET(request: NextRequest) {
  const ctx = await requireAuthenticatedContext(request, {
    scope: "usage_summary",
    maxPerIp: 60,
    maxPerUser: 45,
    windowSeconds: 60,
  });
  if ("errorResponse" in ctx) return ctx.errorResponse;

  const usage = await getDailyUsage(ctx.user.uid);
  const meters = buildUsageMeters(usage);

  return NextResponse.json({
    dateKey: getTodayUtcKey(),
    meters,
  });
}
