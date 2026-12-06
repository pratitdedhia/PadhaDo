import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import {
  getAdminDb,
  isFirebaseAdminConfigured,
  verifyAppCheckRequest,
  verifyFirebaseRequest,
} from "@/lib/firebase-admin";
import { enforceRateLimit, extractClientIp } from "@/lib/security/rate-limit";
import { logSecurityEvent } from "@/lib/security/audit-log";

export async function requireAuthenticatedContext(
  request: NextRequest,
  rateLimitOptions?: {
    scope: string;
    maxPerIp: number;
    maxPerUser: number;
    windowSeconds: number;
  },
  authOptions?: {
    requireVerifiedEmail?: boolean;
    requireAdmin?: boolean;
  }
) {
  if (!isFirebaseAdminConfigured()) {
    return {
      errorResponse: NextResponse.json(
        { error: "Firebase Admin is not configured on the server." },
        { status: 503 }
      ),
    };
  }

  const ip = extractClientIp(request);
  const scope = rateLimitOptions?.scope ?? "api";

  const appCheck = await verifyAppCheckRequest(request);
  if (!appCheck.valid) {
    logSecurityEvent({
      event: "app_check_failure",
      outcome: "deny",
      ip,
      scope,
      reasonCode: appCheck.reason,
    });
    return {
      errorResponse: NextResponse.json(
        { error: "App verification failed. Please reload the page and try again." },
        { status: 401 }
      ),
    };
  }

  const user = await verifyFirebaseRequest(request);
  if (!user) {
    logSecurityEvent({
      event: "auth_failure",
      outcome: "deny",
      ip,
      scope,
      reasonCode: "invalid_or_missing_token",
    });
    return {
      errorResponse: NextResponse.json(
        { error: "Please sign in to continue." },
        { status: 401 }
      ),
    };
  }

  if (authOptions?.requireVerifiedEmail && !user.emailVerified) {
    logSecurityEvent({
      event: "email_unverified",
      outcome: "deny",
      actorUid: user.uid,
      ip,
      scope,
    });
    return {
      errorResponse: NextResponse.json(
        {
          error:
            "Please verify your email address before uploading, publishing, or using the library.",
        },
        { status: 403 }
      ),
    };
  }

  if (authOptions?.requireAdmin && !user.isAdmin) {
    logSecurityEvent({
      event: "admin_denied",
      outcome: "deny",
      actorUid: user.uid,
      ip,
      scope,
    });
    return {
      errorResponse: NextResponse.json(
        { error: "Administrator access required." },
        { status: 403 }
      ),
    };
  }

  if (rateLimitOptions) {
    try {
      const limit = await enforceRateLimit({
        ...rateLimitOptions,
        ip,
        userId: user.uid,
      });

      if (!limit.allowed) {
        logSecurityEvent({
          event: "rate_limit_hit",
          outcome: "deny",
          actorUid: user.uid,
          ip,
          scope,
          reasonCode: limit.reason,
        });
        return {
          errorResponse: NextResponse.json(
            { error: limit.reason || "Too many requests." },
            {
              status: 429,
              headers: limit.retryAfterSeconds
                ? { "Retry-After": String(limit.retryAfterSeconds) }
                : undefined,
            }
          ),
        };
      }
    } catch {
      return {
        errorResponse: NextResponse.json(
          { error: "Rate limit check temporarily unavailable." },
          { status: 503 }
        ),
      };
    }
  }

  return { db: getAdminDb(), user };
}

export async function requireAdminContext(
  request: NextRequest,
  rateLimitOptions: {
    scope: string;
    maxPerIp: number;
    maxPerUser: number;
    windowSeconds: number;
  } = {
    scope: "admin_api",
    maxPerIp: 60,
    maxPerUser: 45,
    windowSeconds: 60,
  }
) {
  return requireAuthenticatedContext(request, rateLimitOptions, {
    requireVerifiedEmail: true,
    requireAdmin: true,
  });
}

export function isValidFirestoreId(value: string): boolean {
  return /^[A-Za-z0-9_-]{6,128}$/.test(value);
}
