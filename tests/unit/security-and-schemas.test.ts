import { describe, expect, it } from "vitest";
import { buildSecurityHeaders } from "@/lib/security/headers";
import {
  buildUsageMeters,
  DAILY_CAPS,
  enforceRateLimit,
  getEffectiveDailyCaps,
  UNVERIFIED_DAILY_CAPS,
  type RateLimitStore,
} from "@/lib/security/rate-limit";
import { evaluatePasswordStrength } from "@/lib/validation/password";
import { sanitizeDisplayFilename, sanitizePlainText } from "@/lib/security/sanitize";
import {
  createSubjectSchema,
  uploadDocumentMetadataSchema,
} from "@/lib/validation/schemas";

describe("Security headers & sanitization", () => {
  it("sets strict production security headers including HSTS, Firebase CSP, and frame protections", () => {
    const headers = buildSecurityHeaders({ isDev: false, nonce: "abc123nonce" });

    expect(headers["X-Content-Type-Options"]).toBe("nosniff");
    expect(headers["X-Frame-Options"]).toBe("DENY");
    expect(headers["Cross-Origin-Opener-Policy"]).toBe("same-origin-allow-popups");
    expect(headers["Strict-Transport-Security"]).toContain("max-age=");
    expect(headers["Content-Security-Policy"]).toContain("object-src 'none'");
    expect(headers["Content-Security-Policy"]).toContain("frame-ancestors 'none'");
    expect(headers["Content-Security-Policy"]).toContain("https://identitytoolkit.googleapis.com");
    expect(headers["Content-Security-Policy"]).toContain("'nonce-abc123nonce' 'strict-dynamic'");
    expect(headers["Content-Security-Policy"]).not.toContain("script-src 'self' 'unsafe-inline'");
    expect(headers["Content-Security-Policy"]).not.toContain("unsafe-eval");
  });

  it("sanitizes filenames and plain text", () => {
    expect(sanitizeDisplayFilename("../../etc/passwd<script>.pdf")).toBe(
      "passwd_script_.pdf"
    );
    expect(sanitizePlainText("  DBMS\x00 Notes  ")).toBe("DBMS Notes");
  });
});

describe("Firestore-style RateLimitStore enforcement", () => {
  function createMockStore(): RateLimitStore {
    const buckets = new Map<string, number>();
    return {
      async checkLimit(bucketKey, windowSeconds, maxRequests) {
        const next = (buckets.get(bucketKey) ?? 0) + 1;
        buckets.set(bucketKey, next);
        return {
          allowed: next <= maxRequests,
          currentCount: next,
          resetAt: new Date(Date.now() + windowSeconds * 1000).toISOString(),
        };
      },
    };
  }

  it("blocks when IP or user limit is exceeded", async () => {
    const store = createMockStore();

    const r1 = await enforceRateLimit({
      scope: "upload",
      ip: "1.2.3.4",
      userId: "user-a",
      maxPerIp: 2,
      maxPerUser: 2,
      windowSeconds: 60,
      store,
    });
    const r2 = await enforceRateLimit({
      scope: "upload",
      ip: "1.2.3.4",
      userId: "user-a",
      maxPerIp: 2,
      maxPerUser: 2,
      windowSeconds: 60,
      store,
    });
    const r3 = await enforceRateLimit({
      scope: "upload",
      ip: "1.2.3.4",
      userId: "user-a",
      maxPerIp: 2,
      maxPerUser: 2,
      windowSeconds: 60,
      store,
    });

    expect(r1.allowed).toBe(true);
    expect(r2.allowed).toBe(true);
    expect(r3.allowed).toBe(false);
    expect(r3.retryAfterSeconds).toBeGreaterThanOrEqual(1);
  });
});

describe("Zod validation schemas", () => {
  it("validates upload metadata and valid Firestore subject ID", () => {
    const invalidId = uploadDocumentMetadataSchema.safeParse({
      subjectId: "../bad",
      kind: "notes",
      rightsConfirmed: true,
    });
    expect(invalidId.success).toBe(false);

    const valid = uploadDocumentMetadataSchema.safeParse({
      subjectId: "subj1234567890abcd",
      kind: "pyq",
      paperYear: 2024,
    });
    expect(valid.success).toBe(true);
  });

  it("validates subject names", () => {
    expect(createSubjectSchema.safeParse({ name: "   " }).success).toBe(false);
    expect(createSubjectSchema.safeParse({ name: "DBMS" }).success).toBe(true);
  });

  it("halves daily study quotas for unverified users and excludes zero-limit publishing meter", () => {
    const unverifiedCaps = getEffectiveDailyCaps(false);
    const verifiedCaps = getEffectiveDailyCaps(true);

    expect(unverifiedCaps).toEqual(UNVERIFIED_DAILY_CAPS);
    expect(verifiedCaps).toEqual(DAILY_CAPS);
    expect(unverifiedCaps.uploadsCount).toBe(DAILY_CAPS.uploadsCount / 2);
    expect(unverifiedCaps.ocrPages).toBe(DAILY_CAPS.ocrPages / 2);
    expect(unverifiedCaps.embeddingCalls).toBe(DAILY_CAPS.embeddingCalls / 2);
    expect(unverifiedCaps.lessonGenerations).toBe(DAILY_CAPS.lessonGenerations / 2);
    expect(unverifiedCaps.publishesCount).toBe(0);

    const unverifiedMeters = buildUsageMeters(
      {
        uploadsCount: 15,
        ocrPages: 100,
        embeddingCalls: 0,
        lessonGenerations: 0,
        publishesCount: 0,
      },
      unverifiedCaps
    );
    expect(unverifiedMeters.map((m) => m.kind)).not.toContain("publishesCount");
    expect(unverifiedMeters.find((m) => m.kind === "uploadsCount")?.limit).toBe(30);

    const verifiedMeters = buildUsageMeters(
      {
        uploadsCount: 15,
        ocrPages: 100,
        embeddingCalls: 0,
        lessonGenerations: 0,
        publishesCount: 1,
      },
      verifiedCaps
    );
    expect(verifiedMeters.map((m) => m.kind)).toContain("publishesCount");
    expect(verifiedMeters.find((m) => m.kind === "uploadsCount")?.limit).toBe(60);
  });

  it("rejects common passwords, sequences, repeats, short passwords, and email parts", () => {
    for (const weak of [
      "1234567",
      "12345678",
      "password",
      "qwerty123",
      "iloveyou",
      "aaaaaaaa",
      "abcdefgh",
      "pratit2026!",
    ]) {
      const res = evaluatePasswordStrength(weak, "pratit@college.edu");
      expect(res.valid, `Expected "${weak}" to be rejected`).toBe(false);
      expect(res.reasons.length).toBeGreaterThan(0);
    }

    const strong = evaluatePasswordStrength("StudyVault!942", "pratit@college.edu");
    expect(strong.valid).toBe(true);
    expect(strong.score).toBeGreaterThanOrEqual(3);
  });
});
