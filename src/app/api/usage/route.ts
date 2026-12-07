import { NextResponse, type NextRequest } from "next/server";
import { withApiErrorHandler } from "@/lib/security/api-error";
import { requireAuthenticatedContext } from "@/lib/security/api-helpers";
import {
  buildUsageMeters,
  getDailyUsage,
  getEffectiveDailyCaps,
  getTodayUtcKey,
} from "@/lib/security/rate-limit";

export const GET = withApiErrorHandler(async function GET(request: NextRequest) {
  const ctx = await requireAuthenticatedContext(request, {
    scope: "usage_summary",
    maxPerIp: 60,
    maxPerUser: 45,
    windowSeconds: 60,
  });
  if ("errorResponse" in ctx) return ctx.errorResponse;

  const usage = await getDailyUsage(ctx.user.uid);
  const meters = buildUsageMeters(usage, getEffectiveDailyCaps(ctx.user.emailVerified));

  return NextResponse.json({
    dateKey: getTodayUtcKey(),
    isVerified: ctx.user.emailVerified,
    meters,
  });
}, "/api/usage");
