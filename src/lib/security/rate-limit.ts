import "server-only";
import crypto from "node:crypto";
import {
  DAILY_CAPS,
  UNVERIFIED_DAILY_CAPS,
  getEffectiveDailyCaps,
  type DailyQuotaKind,
} from "@/lib/limits/study-limits";

export { DAILY_CAPS, UNVERIFIED_DAILY_CAPS, getEffectiveDailyCaps, type DailyQuotaKind };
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

/**
 * Resolves the client IP from the deployment platform's edge-overwritten header
 * rather than trusting arbitrary client-supplied `x-forwarded-for`.
 * Default hosting platform assumption: Vercel (`TRUSTED_PROXY_PLATFORM=vercel`).
 */
export function extractClientIp(request: Pick<NextRequest, "headers">): string {
  const platform = (process.env.TRUSTED_PROXY_PLATFORM || "vercel").toLowerCase();

  if (platform === "cloudflare") {
    const cfIp = request.headers.get("cf-connecting-ip")?.trim();
    if (cfIp) return cfIp.slice(0, 64);
  } else if (platform === "firebase") {
    // Google Front End / Cloud Run appends the verified peer IP near the end of x-forwarded-for
    const xff = request.headers.get("x-forwarded-for");
    if (xff) {
      const parts = xff
        .split(",")
        .map((p) => p.trim())
        .filter(Boolean);
      const trustedHop = parts.length >= 2 ? parts[parts.length - 2] : parts[parts.length - 1];
      if (trustedHop) return trustedHop.slice(0, 64);
    }
  } else {
    // Vercel overwrites `x-vercel-forwarded-for` and `x-real-ip` at the edge
    const vercelIp = request.headers
      .get("x-vercel-forwarded-for")
      ?.split(",")[0]
      ?.trim();
    if (vercelIp) return vercelIp.slice(0, 64);

    const realIp = request.headers.get("x-real-ip")?.trim();
    if (realIp) return realIp.slice(0, 64);
  }

  return "untrusted-unknown";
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

export interface UsageMeterItem {
  kind: DailyQuotaKind;
  label: string;
  used: number;
  limit: number;
  pct: number;
  remaining: number;
  isNearLimit: boolean;
  isAtLimit: boolean;
}

const USAGE_LABELS: Record<DailyQuotaKind, string> = {
  uploadsCount: "File uploads",
  ocrPages: "Scanned pages",
  embeddingCalls: "Study file indexing",
  lessonGenerations: "AI lessons & study tools",
  publishesCount: "Library shares",
};

export function getTodayUtcKey(): string {
  return new Date().toISOString().slice(0, 10);
}

/**
 * Reads today's usage counters for a student without charging quota.
 */
export async function getDailyUsage(
  uid: string
): Promise<Record<DailyQuotaKind, number>> {
  const db = getAdminDb();
  const ref = db
    .collection("users")
    .doc(uid)
    .collection("usage")
    .doc(getTodayUtcKey());
  const snap = await ref.get();
  const data = snap.exists ? snap.data() || {} : {};
  return {
    uploadsCount: Math.max(0, Number(data.uploadsCount || 0)),
    ocrPages: Math.max(0, Number(data.ocrPages || 0)),
    embeddingCalls: Math.max(0, Number(data.embeddingCalls || 0)),
    lessonGenerations: Math.max(0, Number(data.lessonGenerations || 0)),
    publishesCount: Math.max(0, Number(data.publishesCount || 0)),
  };
}

/**
 * Formats usage counters into plain-language student meters with near-limit flags (>= 80%).
 */
export function buildUsageMeters(
  usage: Record<DailyQuotaKind, number>,
  caps: Record<DailyQuotaKind, number> = DAILY_CAPS
): UsageMeterItem[] {
  return (Object.keys(caps) as DailyQuotaKind[])
    .filter((kind) => caps[kind] > 0)
    .map((kind) => {
      const limit = caps[kind];
      const used = Math.max(0, usage[kind] ?? 0);
      const pct = Math.min(100, Math.round((used / limit) * 100));
      const remaining = Math.max(0, limit - used);
      return {
        kind,
        label: USAGE_LABELS[kind],
        used,
        limit,
        pct,
        remaining,
        isNearLimit: used / limit >= 0.8 && used < limit,
        isAtLimit: used >= limit,
      };
    });
}

/**
 * Checks whether a student has enough remaining daily quota without incrementing it.
 */
export async function checkDailyQuota(
  uid: string,
  kind: DailyQuotaKind,
  amount: number,
  dailyLimit: number = DAILY_CAPS[kind]
): Promise<{ allowed: boolean; used: number; limit: number }> {
  const usage = await getDailyUsage(uid);
  const current = usage[kind] ?? 0;
  return {
    allowed: current + amount <= dailyLimit,
    used: current,
    limit: dailyLimit,
  };
}

/**
 * Atomically checks and increments a per-user daily cap under `users/{uid}/usage/{date}`.
 * Call only after work succeeds (or pair with `refundDailyQuota` if downstream persistence fails).
 */
export async function consumeDailyQuota(
  uid: string,
  kind: DailyQuotaKind,
  amount: number,
  dailyLimit: number = DAILY_CAPS[kind]
): Promise<{ allowed: boolean; used: number }> {
  if (amount <= 0) {
    const usage = await getDailyUsage(uid);
    return { allowed: true, used: usage[kind] ?? 0 };
  }
  const db = getAdminDb();
  const dateKey = getTodayUtcKey();
  const ref = db.collection("users").doc(uid).collection("usage").doc(dateKey);

  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const data = snap.exists ? snap.data() || {} : {};
    const current = Math.max(0, Number(data[kind] || 0));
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

/**
 * Refunds previously charged daily quota units when downstream persistence fails.
 */
export async function refundDailyQuota(
  uid: string,
  kind: DailyQuotaKind,
  amount: number
): Promise<number> {
  if (amount <= 0) return 0;
  const db = getAdminDb();
  const dateKey = getTodayUtcKey();
  const ref = db.collection("users").doc(uid).collection("usage").doc(dateKey);

  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) return 0;
    const data = snap.data() || {};
    const current = Math.max(0, Number(data[kind] || 0));
    const next = Math.max(0, current - amount);
    tx.set(
      ref,
      {
        [kind]: next,
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );
    return next;
  });
}
