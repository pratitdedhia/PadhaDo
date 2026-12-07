import { NextResponse, type NextRequest } from "next/server";
import { getAdminAuth } from "@/lib/firebase-admin";
import { withApiErrorHandler } from "@/lib/security/api-error";
import { logSecurityEvent } from "@/lib/security/audit-log";
import { requireAuthenticatedContext } from "@/lib/security/api-helpers";

export const POST = withApiErrorHandler(async function POST(request: NextRequest) {
  const ctx = await requireAuthenticatedContext(request, {
    scope: "account_revoke_sessions",
    maxPerIp: 15,
    maxPerUser: 10,
    windowSeconds: 300,
  });
  if ("errorResponse" in ctx) return ctx.errorResponse;

  await getAdminAuth().revokeRefreshTokens(ctx.user.uid);

  logSecurityEvent({
    event: "auth_sessions_revoked",
    outcome: "allow",
    actorUid: ctx.user.uid,
    scope: "account_revoke_sessions",
  });

  return NextResponse.json({
    ok: true,
    message: "Signed out of all devices.",
  });
}, "/api/account/revoke");
