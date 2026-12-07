import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const authState = vi.hoisted(() => ({
  currentToken: null as null | {
    uid: string;
    email?: string;
    email_verified?: boolean;
    admin?: boolean;
  },
  appCheckValid: true,
  userAccessTrace: [] as string[],
}));

vi.mock("@/lib/firebase-admin", () => {
  function createDocStub(path: string): Record<string, unknown> {
    return {
      id: path.split("/").pop() || "doc",
      path,
      get: async () => ({
        exists: false,
        empty: true,
        id: path.split("/").pop() || "doc",
        data: () => ({}),
        docs: [],
      }),
      set: async () => undefined,
      update: async () => undefined,
      delete: async () => undefined,
      collection: (sub: string) => createColStub(`${path}/${sub}`),
    };
  }

  function createColStub(path: string): Record<string, unknown> {
    if (path.startsWith("users/")) {
      const uidSegment = path.split("/")[1];
      if (uidSegment) authState.userAccessTrace.push(uidSegment);
    }
    return {
      doc: (id?: string) => createDocStub(`${path}/${id || "auto"}`),
      where: () => createColStub(path),
      orderBy: () => createColStub(path),
      limit: () => createColStub(path),
      startAfter: () => createColStub(path),
      count: () => ({ get: async () => ({ data: () => ({ count: 0 }) }) }),
      get: async () => ({ empty: true, size: 0, docs: [] }),
    };
  }

  const fakeDb = {
    collection: (name: string) => {
      if (name === "users") {
        return {
          doc: (uid: string) => {
            authState.userAccessTrace.push(uid);
            return createDocStub(`users/${uid}`);
          },
        };
      }
      return createColStub(name);
    },
    batch: () => ({
      set: () => undefined,
      update: () => undefined,
      delete: () => undefined,
      commit: async () => undefined,
    }),
    recursiveDelete: async () => undefined,
    runTransaction: async (fn: (tx: unknown) => Promise<unknown>) =>
      fn({
        get: async () => ({ exists: false, size: 0, data: () => ({}) }),
        set: () => undefined,
        update: () => undefined,
      }),
  };

  return {
    isFirebaseAdminConfigured: () => true,
    getAdminDb: () => fakeDb,
    getAdminAuth: () => ({
      deleteUser: async () => undefined,
      revokeRefreshTokens: async () => undefined,
      getUser: async () => ({
        metadata: {
          creationTime: new Date(Date.now() - 30 * 86_400_000).toISOString(),
        },
      }),
    }),
    verifyFirebaseRequest: vi.fn(async (req: Pick<NextRequest, "headers">) => {
      const hdr = req.headers.get("authorization") || "";
      if (!hdr.startsWith("Bearer ") || !authState.currentToken) return null;
      return {
        uid: authState.currentToken.uid,
        email: authState.currentToken.email ?? `${authState.currentToken.uid}@example.com`,
        name: "Student",
        emailVerified: Boolean(authState.currentToken.email_verified),
        isAdmin: authState.currentToken.admin === true,
        authTime: Math.floor(Date.now() / 1000),
      };
    }),
    verifyAppCheckRequest: vi.fn(async () =>
      authState.appCheckValid
        ? { valid: true }
        : { valid: false, reason: "invalid_app_check_token" }
    ),
  };
});

vi.mock("@/lib/security/rate-limit", () => {
  const DAILY_CAPS = {
    uploadsCount: 60,
    ocrPages: 400,
    embeddingCalls: 600,
    lessonGenerations: 100,
    publishesCount: 3,
  };
  const UNVERIFIED_DAILY_CAPS = {
    uploadsCount: 30,
    ocrPages: 200,
    embeddingCalls: 300,
    lessonGenerations: 50,
    publishesCount: 0,
  };
  return {
    DAILY_CAPS,
    UNVERIFIED_DAILY_CAPS,
    getEffectiveDailyCaps: (emailVerified: boolean) =>
      emailVerified ? DAILY_CAPS : UNVERIFIED_DAILY_CAPS,
    extractClientIp: (req: Pick<NextRequest, "headers">) => {
    const vercel = req.headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim();
    return vercel || "untrusted-unknown";
  },
  enforceRateLimit: vi.fn(async () => ({ allowed: true })),
  getDailyUsage: vi.fn(async () => ({
    uploadsCount: 0,
    ocrPages: 0,
    embeddingCalls: 0,
    lessonGenerations: 0,
    publishesCount: 0,
  })),
  buildUsageMeters: vi.fn(() => []),
  getTodayUtcKey: () => "2026-12-06",
  checkDailyQuota: vi.fn(async () => ({ allowed: true, used: 0, limit: 100 })),
  consumeDailyQuota: vi.fn(async () => ({ allowed: true, used: 1 })),
  refundDailyQuota: vi.fn(async () => 0),
  reserveDailyQuota: vi.fn(async (uid: string, kind: string, amount: number, limit = 100) => ({
    id: `res_${kind}`,
    uid,
    dateKey: "2026-12-07",
    kind,
    amount,
    limit,
    used: amount,
    allowed: true,
    charged: true,
  })),
  reserveMultipleDailyQuotas: vi.fn(
    async (uid: string, items: Array<{ kind: string; amount: number; limit?: number }>) =>
      items.map((it) => ({
        id: `res_${it.kind}`,
        uid,
        dateKey: "2026-12-07",
        kind: it.kind,
        amount: it.amount,
        limit: it.limit ?? 100,
        used: it.amount,
        allowed: true,
        charged: true,
      }))
  ),
  commitQuotaReservation: vi.fn(async () => undefined),
  refundQuotaReservation: vi.fn(async () => 0),
  QUOTA_EXCEEDED_CODE: "QUOTA_EXCEEDED",
  quotaExceededResponse: (msg = "Daily limit reached") =>
    new Response(JSON.stringify({ error: msg, code: "QUOTA_EXCEEDED" }), {
      status: 429,
      headers: { "Content-Type": "application/json" },
    }),
  };
});

vi.mock("@/lib/ai/gemini", () => ({
  isGeminiConfigured: () => true,
  getAIProvider: () => ({
    embedText: vi.fn(async () => [[0.1, 0.2]]),
    generateJSON: vi.fn(async () => ({})),
    ocrImage: vi.fn(async () => ""),
  }),
}));

// Import every route handler
import { DELETE as accountDelete } from "@/app/api/account/route";
import { GET as accountExportGet } from "@/app/api/account/export/route";
import { POST as accountRevokePost } from "@/app/api/account/revoke/route";
import { GET as adminReportsGet } from "@/app/api/admin/reports/route";
import { GET as adminPackGet } from "@/app/api/admin/packs/[packId]/route";
import { POST as adminPackActionPost } from "@/app/api/admin/packs/[packId]/action/route";
import { GET as documentsGet, POST as documentsPost } from "@/app/api/documents/route";
import { DELETE as documentDelete } from "@/app/api/documents/[id]/route";
import { POST as processBatchPost } from "@/app/api/documents/[id]/process-batch/route";
import { POST as feedbackPost } from "@/app/api/feedback/route";
import { GET as healthGet } from "@/app/api/health/route";
import { POST as lessonPost } from "@/app/api/learn/lesson/route";
import { PATCH as learnProgressPatch } from "@/app/api/learn/progress/route";
import { GET as libraryGet } from "@/app/api/library/route";
import { GET as libraryPackGet } from "@/app/api/library/[packId]/route";
import { POST as libraryImportPost } from "@/app/api/library/[packId]/import/route";
import { POST as libraryReportPost } from "@/app/api/library/[packId]/report/route";
import { POST as libraryUnpublishPost } from "@/app/api/library/[packId]/unpublish/route";
import { POST as copyrightReportPost } from "@/app/api/library/copyright-report/route";
import { POST as libraryPublishPost } from "@/app/api/library/publish/route";
import { GET as libraryPreviewGet } from "@/app/api/library/publish/preview/route";
import { GET as onboardingGet, PATCH as onboardingPatch } from "@/app/api/onboarding/route";
import { GET as progressGet } from "@/app/api/progress/route";
import { GET as pyqsGet } from "@/app/api/pyqs/route";
import { POST as pyqsAnalyzePost } from "@/app/api/pyqs/analyze/route";
import { PATCH as questionPatch } from "@/app/api/questions/[id]/route";
import { POST as quizAttemptPost } from "@/app/api/quizzes/attempt/route";
import { POST as quizGeneratePost } from "@/app/api/quizzes/generate/route";
import { GET as subjectsGet, POST as subjectsPost } from "@/app/api/subjects/route";
import { POST as subjectsDemoPost } from "@/app/api/subjects/demo/route";
import {
  GET as subjectGet,
  PATCH as subjectPatch,
  DELETE as subjectDelete,
} from "@/app/api/subjects/[id]/route";
import { GET as topicsGet, PATCH as topicsPatch } from "@/app/api/topics/route";
import { POST as topicsGeneratePost } from "@/app/api/topics/generate/route";
import { GET as usageGet } from "@/app/api/usage/route";

type RouteCase = {
  name: string;
  call: (withAuth: boolean) => Promise<Response | undefined>;
};

function makeReq(
  url: string,
  method: string,
  withAuth: boolean,
  body?: unknown
): NextRequest {
  const headers: Record<string, string> = {};
  if (withAuth) headers["Authorization"] = "Bearer valid-test-token";
  if (body !== undefined) headers["Content-Type"] = "application/json";
  return new NextRequest(url, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

const AUTH_ROUTES: RouteCase[] = [
  {
    name: "GET /api/subjects",
    call: (a) => subjectsGet(makeReq("http://localhost/api/subjects?uid=userA", "GET", a)),
  },
  {
    name: "POST /api/subjects",
    call: (a) =>
      subjectsPost(
        makeReq("http://localhost/api/subjects?uid=userA", "POST", a, {
          name: "OS",
          uid: "userA",
        })
      ),
  },
  {
    name: "POST /api/subjects/demo",
    call: (a) =>
      subjectsDemoPost(
        makeReq("http://localhost/api/subjects/demo?uid=userA", "POST", a, {
          uid: "userA",
        })
      ),
  },
  {
    name: "GET /api/subjects/[id]",
    call: (a) =>
      subjectGet(makeReq("http://localhost/api/subjects/subj_A?uid=userA", "GET", a), {
        params: Promise.resolve({ id: "subj_A" }),
      }),
  },
  {
    name: "PATCH /api/subjects/[id]",
    call: (a) =>
      subjectPatch(
        makeReq("http://localhost/api/subjects/subj_A?uid=userA", "PATCH", a, {
          name: "OS2",
          uid: "userA",
        }),
        { params: Promise.resolve({ id: "subj_A" }) }
      ),
  },
  {
    name: "DELETE /api/subjects/[id]",
    call: (a) =>
      subjectDelete(
        makeReq("http://localhost/api/subjects/subj_A?uid=userA", "DELETE", a),
        { params: Promise.resolve({ id: "subj_A" }) }
      ),
  },
  {
    name: "GET /api/documents",
    call: (a) =>
      documentsGet(
        makeReq("http://localhost/api/documents?subjectId=subj_A&uid=userA", "GET", a)
      ),
  },
  {
    name: "POST /api/documents",
    call: (a) =>
      documentsPost(
        makeReq("http://localhost/api/documents?uid=userA", "POST", a, {
          subjectId: "subj_A",
          kind: "notes",
          originalName: "n.pdf",
          sizeBytes: 1024,
          headerBase64: Buffer.from("%PDF-1.7\n1 0 obj\n").toString("base64"),
          rightsConfirmed: true,
          uid: "userA",
        })
      ),
  },
  {
    name: "DELETE /api/documents/[id]",
    call: (a) =>
      documentDelete(
        makeReq(
          "http://localhost/api/documents/doc_A_1?subjectId=subj_A&uid=userA",
          "DELETE",
          a
        ),
        { params: Promise.resolve({ id: "doc_A_1" }) }
      ),
  },
  {
    name: "POST /api/documents/[id]/process-batch",
    call: (a) =>
      processBatchPost(
        makeReq(
          "http://localhost/api/documents/doc_A_1/process-batch?uid=userA",
          "POST",
          a,
          {
            subjectId: "subj_A",
            batchIndex: 0,
            totalBatches: 1,
            totalPages: 1,
            chunkOffset: 0,
            isFinalBatch: true,
            pages: [{ pageNumber: 1, text: "Test notes" }],
            uid: "userA",
          }
        ),
        { params: Promise.resolve({ id: "doc_A_1" }) }
      ),
  },
  {
    name: "GET /api/topics",
    call: (a) =>
      topicsGet(
        makeReq("http://localhost/api/topics?subjectId=subj_A&uid=userA", "GET", a)
      ),
  },
  {
    name: "PATCH /api/topics",
    call: (a) =>
      topicsPatch(
        makeReq("http://localhost/api/topics?uid=userA", "PATCH", a, {
          subjectId: "subj_A",
          action: "rename",
          topicId: "topic_A",
          title: "New",
          uid: "userA",
        })
      ),
  },
  {
    name: "POST /api/topics/generate",
    call: (a) =>
      topicsGeneratePost(
        makeReq("http://localhost/api/topics/generate?uid=userA", "POST", a, {
          subjectId: "subj_A",
          uid: "userA",
        })
      ),
  },
  {
    name: "GET /api/pyqs",
    call: (a) =>
      pyqsGet(
        makeReq("http://localhost/api/pyqs?subjectId=subj_A&uid=userA", "GET", a)
      ),
  },
  {
    name: "POST /api/pyqs/analyze",
    call: (a) =>
      pyqsAnalyzePost(
        makeReq("http://localhost/api/pyqs/analyze?uid=userA", "POST", a, {
          subjectId: "subj_A",
          uid: "userA",
        })
      ),
  },
  {
    name: "PATCH /api/questions/[id]",
    call: (a) =>
      questionPatch(
        makeReq("http://localhost/api/questions/quest_A?uid=userA", "PATCH", a, {
          subjectId: "subj_A",
          topicId: "topic_A",
          uid: "userA",
        }),
        { params: Promise.resolve({ id: "quest_A" }) }
      ),
  },
  {
    name: "POST /api/learn/lesson",
    call: (a) =>
      lessonPost(
        makeReq("http://localhost/api/learn/lesson?uid=userA", "POST", a, {
          subjectId: "subj_A",
          topicId: "topic_A",
          uid: "userA",
        })
      ),
  },
  {
    name: "PATCH /api/learn/progress",
    call: (a) =>
      learnProgressPatch(
        makeReq("http://localhost/api/learn/progress?uid=userA", "PATCH", a, {
          subjectId: "subj_A",
          topicId: "topic_A",
          action: "mark_known",
          uid: "userA",
        })
      ),
  },
  {
    name: "POST /api/quizzes/generate",
    call: (a) =>
      quizGeneratePost(
        makeReq("http://localhost/api/quizzes/generate?uid=userA", "POST", a, {
          subjectId: "subj_A",
          topicIds: ["topic_A"],
          uid: "userA",
        })
      ),
  },
  {
    name: "POST /api/quizzes/attempt",
    call: (a) =>
      quizAttemptPost(
        makeReq("http://localhost/api/quizzes/attempt?uid=userA", "POST", a, {
          subjectId: "subj_A",
          quizId: "quiz_A",
          answers: [0],
          uid: "userA",
        })
      ),
  },
  {
    name: "POST /api/feedback",
    call: (a) =>
      feedbackPost(
        makeReq("http://localhost/api/feedback?uid=userA", "POST", a, {
          subjectId: "subj_A",
          reason: "Typo",
          uid: "userA",
        })
      ),
  },
  {
    name: "GET /api/progress",
    call: (a) => progressGet(makeReq("http://localhost/api/progress?uid=userA", "GET", a)),
  },
  {
    name: "GET /api/onboarding",
    call: (a) =>
      onboardingGet(makeReq("http://localhost/api/onboarding?uid=userA", "GET", a)),
  },
  {
    name: "PATCH /api/onboarding",
    call: (a) =>
      onboardingPatch(
        makeReq("http://localhost/api/onboarding?uid=userA", "PATCH", a, {
          displayName: "B",
          uid: "userA",
        })
      ),
  },
  {
    name: "GET /api/usage",
    call: (a) => usageGet(makeReq("http://localhost/api/usage?uid=userA", "GET", a)),
  },
  {
    name: "GET /api/account/export",
    call: (a) =>
      accountExportGet(
        makeReq("http://localhost/api/account/export?uid=userA", "GET", a)
      ),
  },
  {
    name: "DELETE /api/account",
    call: (a) =>
      accountDelete(
        makeReq("http://localhost/api/account?uid=userA", "DELETE", a, {
          confirmation: "DELETE MY ACCOUNT",
          uid: "userA",
        })
      ),
  },
  {
    name: "GET /api/library",
    call: (a) => libraryGet(makeReq("http://localhost/api/library?uid=userA", "GET", a)),
  },
  {
    name: "GET /api/library/[packId]",
    call: (a) =>
      libraryPackGet(
        makeReq("http://localhost/api/library/pack_A_1?uid=userA", "GET", a),
        { params: Promise.resolve({ packId: "pack_A_1" }) }
      ),
  },
  {
    name: "GET /api/library/publish/preview",
    call: (a) =>
      libraryPreviewGet(
        makeReq(
          "http://localhost/api/library/publish/preview?subjectId=subj_A&uid=userA",
          "GET",
          a
        )
      ),
  },
  {
    name: "POST /api/library/publish",
    call: (a) =>
      libraryPublishPost(
        makeReq("http://localhost/api/library/publish?uid=userA", "POST", a, {
          subjectId: "subj_A",
          title: "DBMS",
          description: "Complete notes for DBMS unit 1.",
          subjectName: "DBMS",
          branch: "CS",
          semester: "Sem 4",
          confirmOwnWork: true,
          confirmNoPii: true,
          acceptTerms: true,
          uid: "userA",
        })
      ),
  },
  {
    name: "POST /api/library/[packId]/unpublish",
    call: (a) =>
      libraryUnpublishPost(
        makeReq("http://localhost/api/library/pack_A_1/unpublish?uid=userA", "POST", a),
        { params: Promise.resolve({ packId: "pack_A_1" }) }
      ),
  },
  {
    name: "POST /api/library/[packId]/import",
    call: (a) =>
      libraryImportPost(
        makeReq("http://localhost/api/library/pack_A_1/import?uid=userA", "POST", a),
        { params: Promise.resolve({ packId: "pack_A_1" }) }
      ),
  },
  {
    name: "POST /api/library/[packId]/report",
    call: (a) =>
      libraryReportPost(
        makeReq("http://localhost/api/library/pack_A_1/report?uid=userA", "POST", a, {
          reason: "spam",
          uid: "userA",
        }),
        { params: Promise.resolve({ packId: "pack_A_1" }) }
      ),
  },
  {
    name: "POST /api/library/copyright-report",
    call: (a) =>
      copyrightReportPost(
        makeReq("http://localhost/api/library/copyright-report?uid=userA", "POST", a, {
          packId: "pack_A_1",
          claimantName: "Author",
          claimantEmail: "author@example.com",
          ownershipStatement: "This contains copyrighted material owned by me.",
          uid: "userA",
        })
      ),
  },
  {
    name: "POST /api/account/revoke",
    call: (a) =>
      accountRevokePost(
        makeReq("http://localhost/api/account/revoke?uid=userA", "POST", a, {
          uid: "userA",
        })
      ),
  },
  {
    name: "GET /api/admin/reports",
    call: (a) =>
      adminReportsGet(
        makeReq("http://localhost/api/admin/reports?uid=userA", "GET", a)
      ),
  },
  {
    name: "GET /api/admin/packs/[packId]",
    call: (a) =>
      adminPackGet(
        makeReq("http://localhost/api/admin/packs/pack_A_1?uid=userA", "GET", a),
        { params: Promise.resolve({ packId: "pack_A_1" }) }
      ),
  },
  {
    name: "POST /api/admin/packs/[packId]/action",
    call: (a) =>
      adminPackActionPost(
        makeReq(
          "http://localhost/api/admin/packs/pack_A_1/action?uid=userA",
          "POST",
          a,
          { action: "restore", uid: "userA" }
        ),
        { params: Promise.resolve({ packId: "pack_A_1" }) }
      ),
  },
];

describe("API authentication, IDOR isolation, email verification, App Check, & admin claims", () => {
  beforeEach(() => {
    authState.currentToken = null;
    authState.appCheckValid = true;
    authState.userAccessTrace = [];
  });

  it("returns 401 when no token is provided across every protected route and keeps /api/health safe", async () => {
    const healthRes = await healthGet();
    expect(healthRes.status).toBe(200);

    for (const route of AUTH_ROUTES) {
      const res = await route.call(false);
      expect(res, `${route.name} returned undefined`).toBeDefined();
      expect(res!.status, `${route.name} did not return 401 without token`).toBe(401);
    }
  });

  it("isolates User B strictly to users/userB and ignores spoofed uid in body/query on every route", async () => {
    authState.currentToken = {
      uid: "userB",
      email_verified: true,
      admin: false,
    };

    for (const route of AUTH_ROUTES) {
      authState.userAccessTrace = [];
      const res = await route.call(true);
      expect(res).toBeDefined();

      // Admin routes must reject non-admin User B with 403
      if (route.name.includes("/api/admin/")) {
        expect(res!.status, `${route.name} must require admin claim`).toBe(403);
      } else {
        expect(authState.userAccessTrace).not.toContain("userA");
        expect([200, 201, 400, 403, 404, 410]).toContain(res!.status);
      }
    }
  });

  it("allows unverified users to create subjects and upload notes while blocking Public Library actions with 403", async () => {
    authState.currentToken = {
      uid: "userUnverified",
      email_verified: false,
      admin: false,
    };

    for (const routeName of [
      "GET /api/subjects",
      "POST /api/subjects",
      "POST /api/documents",
      "POST /api/documents/[id]/process-batch",
      "POST /api/topics/generate",
      "POST /api/pyqs/analyze",
      "POST /api/learn/lesson",
      "POST /api/quizzes/generate",
    ]) {
      const target = AUTH_ROUTES.find((r) => r.name === routeName);
      expect(target, `${routeName} not in AUTH_ROUTES`).toBeDefined();
      const res = await target!.call(true);
      expect(res!.status, `${routeName} must NOT return 403 for unverified user`).not.toBe(403);
    }

    for (const routeName of [
      "GET /api/library",
      "GET /api/library/[packId]",
      "POST /api/library/publish",
      "POST /api/library/[packId]/import",
      "POST /api/library/[packId]/report",
    ]) {
      const target = AUTH_ROUTES.find((r) => r.name === routeName);
      expect(target).toBeDefined();
      const res = await target!.call(true);
      expect(res!.status, `${routeName} must return 403 when email is unverified`).toBe(403);
    }

    // Verify full access once email_verified becomes true
    authState.currentToken = {
      uid: "userVerified",
      email_verified: true,
      admin: false,
    };
    const libRes = await AUTH_ROUTES.find((r) => r.name === "GET /api/library")!.call(true);
    expect(libRes!.status).toBe(200);
  });

  it("rejects failed App Check verification with 401", async () => {
    authState.currentToken = { uid: "userB", email_verified: true };
    authState.appCheckValid = false;

    const res = await subjectsGet(
      makeReq("http://localhost/api/subjects", "GET", true)
    );
    expect(res?.status).toBe(401);
  });
});
