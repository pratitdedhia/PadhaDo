import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * In-memory serialized transactional Firestore store for deterministic concurrency & idempotency tests.
 */
const memStore = vi.hoisted(() => {
  const docs = new Map<string, Record<string, unknown>>();
  let txQueue = Promise.resolve();

  function makeRef(docPath: string): {
    path: string;
    id: string;
    get: () => Promise<{ exists: boolean; data: () => Record<string, unknown> | undefined }>;
    collection: (sub: string) => { doc: (id?: string) => ReturnType<typeof makeRef> };
  } {
    return {
      path: docPath,
      id: docPath.split("/").pop() || "",
      async get() {
        const d = docs.get(docPath);
        return {
          exists: Boolean(d),
          data: () => (d ? { ...d } : undefined),
        };
      },
      collection(sub: string) {
        return {
          doc(id = `auto_${Math.random().toString(36).slice(2)}`) {
            return makeRef(`${docPath}/${sub}/${id}`);
          },
        };
      },
    };
  }

  return {
    docs,
    reset() {
      docs.clear();
      txQueue = Promise.resolve();
    },
    db: {
      collection(name: string) {
        return {
          doc(id: string) {
            return makeRef(`${name}/${id}`);
          },
        };
      },
      async runTransaction<T>(fn: (tx: unknown) => Promise<T>): Promise<T> {
        // Serialize concurrent transactions just like Firestore's optimistic lock/retry guarantees
        const run = txQueue.then(async () => {
          const staged = new Map<string, Record<string, unknown>>();
          const tx = {
            async get(ref: { path: string }) {
              const data = docs.get(ref.path);
              return {
                exists: Boolean(data),
                data: () => (data ? { ...data } : undefined),
              };
            },
            set(
              ref: { path: string },
              value: Record<string, unknown>,
              opts?: { merge?: boolean }
            ) {
              const prev = opts?.merge ? docs.get(ref.path) || {} : {};
              staged.set(ref.path, { ...prev, ...value });
            },
          };
          const res = await fn(tx);
          for (const [k, v] of staged.entries()) {
            docs.set(k, v);
          }
          return res;
        });
        txQueue = run.then(
          () => undefined,
          () => undefined
        );
        return run;
      },
    },
  };
});

vi.mock("@/lib/firebase-admin", () => ({
  getAdminDb: () => memStore.db,
}));

import {
  commitQuotaReservation,
  getDailyUsage,
  getTodayUtcKey,
  quotaExceededResponse,
  refundQuotaReservation,
  reserveDailyQuota,
  reserveMultipleDailyQuotas,
} from "@/lib/security/rate-limit";

describe("Item 3: Atomic quota reservations, concurrency boundaries & exact-once refunds", () => {
  beforeEach(() => {
    memStore.reset();
  });

  it("allows only remaining boundary capacity across simultaneous requests", async () => {
    const uid = "user_race";
    const dateKey = getTodayUtcKey();
    memStore.docs.set(`users/${uid}/usage/${dateKey}`, {
      lessonGenerations: 9,
    });

    // Launch 5 concurrent reservation requests with remaining quota = 1 (limit = 10)
    const results = await Promise.all(
      Array.from({ length: 5 }, () =>
        reserveDailyQuota(uid, "lessonGenerations", 1, 10)
      )
    );

    const allowed = results.filter((r) => r.allowed);
    const denied = results.filter((r) => !r.allowed);
    expect(allowed).toHaveLength(1);
    expect(denied).toHaveLength(4);

    const usage = await getDailyUsage(uid);
    expect(usage.lessonGenerations).toBe(10);
  });

  it("refunds reserved units exactly once on downstream failure even if called twice", async () => {
    const uid = "user_refund";
    const reservation = await reserveDailyQuota(uid, "uploadsCount", 2, 10);
    expect(reservation.allowed).toBe(true);
    expect((await getDailyUsage(uid)).uploadsCount).toBe(2);

    await refundQuotaReservation(reservation);
    expect((await getDailyUsage(uid)).uploadsCount).toBe(0);

    // Calling refund a second time must be a no-op
    await refundQuotaReservation(reservation);
    expect((await getDailyUsage(uid)).uploadsCount).toBe(0);
  });

  it("does not refund committed reservations and honors idempotency keys without double-charging", async () => {
    const uid = "user_idem";
    const key = "retry-upload-123";

    const first = await reserveDailyQuota(uid, "uploadsCount", 1, 10, {
      idempotencyKey: key,
    });
    expect(first.allowed).toBe(true);
    expect(first.charged).toBe(true);
    await commitQuotaReservation(first);

    // Duplicate retry with the same idempotencyKey must not charge a second time
    const duplicate = await reserveDailyQuota(uid, "uploadsCount", 1, 10, {
      idempotencyKey: key,
    });
    expect(duplicate.allowed).toBe(true);
    expect(duplicate.charged).toBe(false);
    expect((await getDailyUsage(uid)).uploadsCount).toBe(1);

    // Post-commit refund attempt must not decrease committed count
    await refundQuotaReservation(first);
    expect((await getDailyUsage(uid)).uploadsCount).toBe(1);
  });

  it("reserves multiple quotas atomically so exceeding one never charges the other", async () => {
    const uid = "user_multi";
    const dateKey = getTodayUtcKey();
    memStore.docs.set(`users/${uid}/usage/${dateKey}`, {
      embeddingCalls: 0,
      lessonGenerations: 5,
    });

    const res = await reserveMultipleDailyQuotas(uid, [
      { kind: "embeddingCalls", amount: 1, limit: 10 },
      { kind: "lessonGenerations", amount: 1, limit: 5 },
    ]);

    expect(res[0].allowed).toBe(false);
    expect(res[1].allowed).toBe(false);
    const usage = await getDailyUsage(uid);
    expect(usage.embeddingCalls).toBe(0);
    expect(usage.lessonGenerations).toBe(5);
  });

  it("uses standardized 429 QUOTA_EXCEEDED responses and zero checkDailyQuota calls across API routes", async () => {
    const res = quotaExceededResponse();
    expect(res.status).toBe(429);
    const json = await res.json();
    expect(json.code).toBe("QUOTA_EXCEEDED");

    const apiDir = path.resolve(__dirname, "../../src/app/api");
    const routeFiles: string[] = [];
    function walk(dir: string) {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (entry.name.endsWith(".ts")) routeFiles.push(full);
      }
    }
    walk(apiDir);

    for (const file of routeFiles) {
      const content = fs.readFileSync(file, "utf8");
      expect(
        content,
        `Stale checkDailyQuota found in ${file}`
      ).not.toContain("checkDailyQuota");
      expect(
        content,
        `Stale consumeDailyQuota found in ${file}`
      ).not.toContain("consumeDailyQuota");
    }
  });
});
