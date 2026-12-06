import "server-only";
import crypto from "node:crypto";
import type { NextRequest } from "next/server";
import { FieldValue, Timestamp } from "firebase-admin/firestore";
import { getAdminDb } from "@/lib/firebase-admin";

export interface RateLimitResult {
  allowed: boolean;
  currentCount: number;
  resetAt: string;
}

export interface RateLimitStore {
  checkLimit(
    bucketKey: string,
    windowSeconds: number,
    maxRequests: number
  ): Promise<RateLimitResult>;
}

function hashBucketKey(raw: string): string {
  return crypto.createHash("sha256").update(raw).digest("hex").slice(0, 40);
}

/**
 * Firestore-backed transactional rate limiter stored in `_rateLimits/{hash}`.
 * Works across stateless serverless instances with zero in-memory state.
 */
export const firestoreRateLimitStore: RateLimitStore = {
  async checkLimit(bucketKey, windowSeconds, maxRequests) {
    const db = getAdminDb();
    const nowMs = Date.now();
    const windowMs = windowSeconds * 1000;
    const windowStartMs = Math.floor(nowMs / windowMs) * windowMs;
    const resetAtMs = windowStartMs + windowMs;
    const docId = hashBucketKey(`${bucketKey}:${windowStartMs}`);
    const ref = db.collection("_rateLimits").doc(docId);

    const count = await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const current = snap.exists ? Number(snap.data()?.count || 0) : 0;
      const next = current + 1;
      tx.set(
        ref,
        {
          count: next,
          windowStart: Timestamp.fromMillis(windowStartMs),
          expiresAt: Timestamp.fromMillis(resetAtMs + 60_000),
        },
        { merge: true }
      );
      return next;
    });

    return {
      allowed: count <= maxRequests,
      currentCount: count,
      resetAt: new Date(resetAtMs).toISOString(),
    };
  },
};

export function extractClientIp(request: Pick<NextRequest, "headers">): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first.slice(0, 64);
  }
  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp.slice(0, 64);
  return "unknown";
}

export interface EnforceRateLimitParams {
  scope: string;
  ip: string;
  userId?: string | null;
  maxPerIp: number;
  maxPerUser?: number;
  windowSeconds: number;
  store?: RateLimitStore;
}

export async function enforceRateLimit(
  params: EnforceRateLimitParams
): Promise<{ allowed: boolean; retryAfterSeconds?: number; reason?: string }> {
  const store = params.store ?? firestoreRateLimitStore;

  const ipResult = await store.checkLimit(
    `${params.scope}:ip:${params.ip}`,
    params.windowSeconds,
    params.maxPerIp
  );

  if (!ipResult.allowed) {
    const retryAfter = Math.max(
      1,
      Math.ceil((new Date(ipResult.resetAt).getTime() - Date.now()) / 1000)
    );
    return {
      allowed: false,
      retryAfterSeconds: retryAfter,
      reason: "Too many requests from this network. Please slow down.",
    };
  }

  if (params.userId && params.maxPerUser) {
    const userResult = await store.checkLimit(
      `${params.scope}:user:${params.userId}`,
      params.windowSeconds,
      params.maxPerUser
    );
    if (!userResult.allowed) {
      const retryAfter = Math.max(
        1,
        Math.ceil((new Date(userResult.resetAt).getTime() - Date.now()) / 1000)
      );
      return {
        allowed: false,
        retryAfterSeconds: retryAfter,
        reason: "Too many requests for your account. Please wait a moment.",
      };
    }
  }

  return { allowed: true };
}

export const DAILY_CAPS = {
  uploadsCount: 60,
  aiCalls: 150,
} as const;

export function getTodayUtcKey(): string {
  return new Date().toISOString().slice(0, 10);
}

/**
 * Atomically checks and increments a per-user daily cap under `users/{uid}/usage/{date}`.
 */
export async function consumeDailyQuota(
  uid: string,
  kind: "uploadsCount" | "aiCalls",
  amount: number,
  dailyLimit: number
): Promise<{ allowed: boolean; used: number }> {
  const db = getAdminDb();
  const dateKey = getTodayUtcKey();
  const ref = db.collection("users").doc(uid).collection("usage").doc(dateKey);

  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const data = snap.exists ? snap.data() || {} : {};
    const current = Number(data[kind] || 0);
    if (current + amount > dailyLimit) {
      return { allowed: false, used: current };
    }
    const next = current + amount;
    tx.set(
      ref,
      {
        [kind]: next,
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );
    return { allowed: true, used: next };
  });
}
