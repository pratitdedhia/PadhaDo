import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import {
  getAdminDb,
  isFirebaseAdminConfigured,
  verifyFirebaseRequest,
} from "@/lib/firebase-admin";
import { enforceRateLimit, extractClientIp } from "@/lib/security/rate-limit";

export async function requireAuthenticatedContext(
  request: NextRequest,
  rateLimitOptions?: {
    scope: string;
    maxPerIp: number;
    maxPerUser: number;
    windowSeconds: number;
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

  const user = await verifyFirebaseRequest(request);
  if (!user) {
    return {
      errorResponse: NextResponse.json(
        { error: "Please sign in to continue." },
        { status: 401 }
      ),
    };
  }

  if (rateLimitOptions) {
    try {
      const ip = extractClientIp(request);
      const limit = await enforceRateLimit({
        ...rateLimitOptions,
        ip,
        userId: user.uid,
      });

      if (!limit.allowed) {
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

export function isValidFirestoreId(value: string): boolean {
  return /^[A-Za-z0-9_-]{6,128}$/.test(value);
}
