import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import {
  buildPublicPackMetadataDto,
  pickPublicChunkSnapshot,
  pickPublicLessonSnapshot,
  pickPublicQuestionSnapshot,
  validatePackContentQuality,
} from "@/lib/library/allowlist";
import { extractClientIp } from "@/lib/security/rate-limit";

// In-memory Firestore mock supporting library publish, unpublish, import, report auto-hide, and takedown
type DocRecord = Record<string, unknown>;

const store = vi.hoisted(() => ({
  docs: new Map<string, DocRecord>(),
  uid: "userA",
  isAdmin: false,
}));

function makeDocRef(docPath: string) {
  return {
    id: docPath.split("/").pop() || "id",
    path: docPath,
    get: async () => {
      const data = store.docs.get(docPath);
      return {
        exists: data !== undefined,
        id: docPath.split("/").pop() || "id",
        ref: makeDocRef(docPath),
        data: () => data,
      };
    },
    set: async (data: DocRecord, opts?: { merge?: boolean }) => {
      const prev = opts?.merge ? store.docs.get(docPath) || {} : {};
      store.docs.set(docPath, { ...prev, ...data });
    },
    update: async (data: DocRecord) => {
      const prev = store.docs.get(docPath) || {};
      store.docs.set(docPath, { ...prev, ...data });
    },
    delete: async () => {
      store.docs.delete(docPath);
    },
    collection: (sub: string) => makeColRef(`${docPath}/${sub}`),
  };
}

function makeColRef(colPath: string) {
  let filters: Array<{ field: string; val: unknown }> = [];
  const makeQuery = () => {
    const getDocs = () => {
      const prefix = `${colPath}/`;
      const depth = colPath.split("/").length + 1;
      const items: Array<{ id: string; ref: ReturnType<typeof makeDocRef>; data: () => DocRecord }> = [];
      for (const [k, v] of store.docs.entries()) {
        if (!k.startsWith(prefix)) continue;
        if (k.split("/").length !== depth) continue;
        if (filters.every((f) => v[f.field] === f.val)) {
          items.push({
            id: k.split("/").pop() || "id",
            ref: makeDocRef(k),
            data: () => v,
          });
        }
      }
      return items;
    };

    const qObj: Record<string, unknown> = {
      where: (field: string, _op: string, val: unknown) => {
        filters.push({ field, val });
        return qObj;
      },
      orderBy: () => qObj,
      startAfter: () => qObj,
      limit: () => qObj,
      count: () => ({
        get: async () => ({ data: () => ({ count: getDocs().length }) }),
      }),
      get: async () => {
        const docs = getDocs();
        return { empty: docs.length === 0, size: docs.length, docs };
      },
    };
    return qObj;
  };

  return {
    doc: (id?: string) => {
      const finalId = id || `gen_${Math.random().toString(36).slice(2, 10)}`;
      return makeDocRef(`${colPath}/${finalId}`);
    },
    where: (field: string, op: string, val: unknown) => {
      filters = [];
      return (makeQuery().where as (f: string, o: string, v: unknown) => unknown)(
        field,
        op,
        val
      );
    },
    orderBy: () => makeQuery(),
    limit: () => makeQuery(),
    count: () => (makeQuery().count as () => unknown)(),
    get: async () => (makeQuery().get as () => Promise<unknown>)(),
  };
}

vi.mock("@/lib/security/api-helpers", () => ({
  isValidFirestoreId: (id: string) => /^[A-Za-z0-9_-]{3,128}$/.test(id),
  requireAuthenticatedContext: vi.fn(async () => ({
    user: { uid: store.uid, emailVerified: true, isAdmin: store.isAdmin, name: "Alice" },
    db: {
      collection: (name: string) => makeColRef(name),
      batch: () => {
        const pending: Array<() => void> = [];
        return {
          set: (ref: { path: string }, data: DocRecord, opts?: { merge?: boolean }) => {
            pending.push(() => {
              const prev = opts?.merge ? store.docs.get(ref.path) || {} : {};
              store.docs.set(ref.path, { ...prev, ...data });
            });
          },
          update: (ref: { path: string }, data: DocRecord) => {
            pending.push(() => {
              const prev = store.docs.get(ref.path) || {};
              store.docs.set(ref.path, { ...prev, ...data });
            });
          },
          delete: (ref: { path: string }) => {
            pending.push(() => {
              store.docs.delete(ref.path);
            });
          },
          commit: async () => {
            pending.forEach((fn) => fn());
          },
        };
      },
      runTransaction: async (fn: (tx: unknown) => Promise<unknown>) => {
        const ops: Array<() => void> = [];
        const tx = {
          get: async (ref: { get: () => Promise<unknown> }) => ref.get(),
          set: (ref: { path: string }, data: DocRecord) =>
            ops.push(() => store.docs.set(ref.path, data)),
          update: (ref: { path: string }, data: DocRecord) =>
            ops.push(() => {
              const prev = store.docs.get(ref.path) || {};
              store.docs.set(ref.path, { ...prev, ...data });
            }),
        };
        const out = await fn(tx);
        ops.forEach((op) => op());
        return out;
      },
    },
  })),
  requireAdminContext: vi.fn(async () => {
    if (!store.isAdmin) {
      return {
        errorResponse: new Response(JSON.stringify({ error: "Admin required" }), {
          status: 403,
        }),
      };
    }
    return {
      user: { uid: store.uid, emailVerified: true, isAdmin: true },
      db: {
        collection: (name: string) => makeColRef(name),
        batch: () => {
          const pending: Array<() => void> = [];
          return {
            set: (ref: { path: string }, data: DocRecord) =>
              pending.push(() => store.docs.set(ref.path, data)),
            update: (ref: { path: string }, data: DocRecord) =>
              pending.push(() => {
                const prev = store.docs.get(ref.path) || {};
                store.docs.set(ref.path, { ...prev, ...data });
              }),
            delete: (ref: { path: string }) =>
              pending.push(() => store.docs.delete(ref.path)),
            commit: async () => pending.forEach((fn) => fn()),
          };
        },
      },
    };
  }),
}));

vi.mock("@/lib/security/rate-limit", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/security/rate-limit")>();
  return {
    ...actual,
    checkDailyQuota: vi.fn(async () => ({ allowed: true, used: 0, limit: 3 })),
    consumeDailyQuota: vi.fn(async () => ({ allowed: true, used: 1 })),
  };
});

import { POST as publishPost } from "@/app/api/library/publish/route";
import { POST as unpublishPost } from "@/app/api/library/[packId]/unpublish/route";
import { POST as importPost } from "@/app/api/library/[packId]/import/route";
import { POST as reportPost } from "@/app/api/library/[packId]/report/route";
import { POST as adminActionPost } from "@/app/api/admin/packs/[packId]/action/route";
import { GET as libraryGet } from "@/app/api/library/route";
import { GET as topicsGet } from "@/app/api/topics/route";

function unwrapRes(res: Response | undefined): Response {
  if (!res) throw new Error("Expected API Response");
  return res;
}

describe("Public Library allowlist, limits, link import, report auto-hide, & takedown", () => {
  beforeEach(() => {
    store.docs.clear();
    store.uid = "userA";
    store.isAdmin = false;

    store.docs.set("users/userA", { displayName: "Alice", email: "alice@secret.edu" });
    store.docs.set("users/userA/subjects/subjA1", {
      name: "DBMS",
      sourceType: "owned",
      documentCount: 1,
    });
    store.docs.set("users/userA/subjects/subjA1/topics/top1", {
      level: "topic",
      title: "BCNF Normalization",
      sortOrder: 1,
      importanceScore: 9,
    });
    store.docs.set("users/userA/subjects/subjA1/chunks/ch1", {
      chunkIndex: 0,
      documentKind: "notes",
      documentId: "secret_doc_id",
      documentName: "alice_private_notes_2026.pdf",
      pageNumber: 4,
      headingPath: "Normalization",
      text: "A relational schema is in BCNF if for every non-trivial functional dependency X -> Y, X is a superkey across the relation.",
      tokenCount: 25,
      embedding: [1, 0, 0],
    });
    store.docs.set("users/userA/subjects/subjA1/questions/q1", {
      paperId: "secret_paper_1",
      year: 2024,
      questionNumber: "Q2a",
      marks: 10,
      questionText: "Define BCNF with an example relation.",
      topicId: "top1",
      confidence: 0.95,
    });
    store.docs.set("users/userA/subjects/subjA1/progress/top1", {
      status: "known",
      masteryPct: 100,
    });

    // Private unshared subject owned by userA
    store.docs.set("users/userA/subjects/subjPrivate", {
      name: "Secret Private Subject",
      sourceType: "owned",
    });
  });

  it("enforces strict field allowlist and strips private metadata and external URLs", () => {
    const meta = buildPublicPackMetadataDto("pack1", {
      title: "DBMS Notes",
      description: "Clean summary",
      subjectName: "DBMS",
      branch: "CS",
      semester: "Sem 4",
      ownerUid: "userA",
      email: "alice@secret.edu",
      progress: { masteryPct: 90 },
      feedbackReports: [{ reason: "secret" }],
      usage: { uploadsCount: 5 },
    });
    expect(Object.keys(meta)).not.toContain("ownerUid");
    expect(Object.keys(meta)).not.toContain("email");
    expect(Object.keys(meta)).not.toContain("progress");
    expect(Object.keys(meta)).not.toContain("feedbackReports");
    expect(Object.keys(meta)).not.toContain("usage");

    const chunk = pickPublicChunkSnapshot({
      chunkIndex: 0,
      documentKind: "notes",
      documentId: "secret_doc",
      documentName: "my_roll_number_notes.pdf",
      text: "Read notes and never visit https://phishing.example/steal",
      embedding: [1, 0],
    });
    expect(chunk).not.toHaveProperty("documentName");
    expect(chunk).not.toHaveProperty("documentId");
    expect(chunk.text).not.toContain("https://");

    const q = pickPublicQuestionSnapshot({
      paperId: "secret_paper_1",
      questionText: "Compare 3NF and BCNF https://evil.test",
      marks: 5,
    });
    expect(q).not.toHaveProperty("paperId");
    expect(q.questionText).not.toContain("https://");

    const lesson = pickPublicLessonSnapshot("top1", {
      title: "BCNF",
      simpleExplanation: "Check https://bad.link for more",
      examAnswer: "Superkey determinant only",
      sourceCitations: [{ fileName: "private_file.pdf", pageNumber: 2, excerpt: "abc" }],
    });
    expect(lesson.simpleExplanation).not.toContain("https://");
    expect(lesson.sourceCitations[0].fileName).toBe("Shared Pack Notes");
  });

  it("blocks empty or spammy junk packs before publishing", () => {
    const emptyRes = validatePackContentQuality({
      topics: [],
      chunks: [],
      questions: [],
      lessons: [],
      includeNoteText: true,
    });
    expect(emptyRes.ok).toBe(false);

    const repeatedLines = Array.from({ length: 20 }, () => "spam line here abc").join("\n");
    const spamRes = validatePackContentQuality({
      topics: [{ title: "Unit 1" }],
      chunks: [{ text: repeatedLines }],
      questions: [],
      lessons: [],
      includeNoteText: true,
    });
    expect(spamRes.ok).toBe(false);
  });

  it("runs end-to-end publish, linked import (no copies), 3-report auto-hide, takedown, and cross-user isolation", async () => {
    // 1. User A publishes subjA1
    const pubRes = unwrapRes(
      await publishPost(
        new NextRequest("http://localhost/api/library/publish", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            subjectId: "subjA1",
            title: "DBMS Exam Pack",
            description: "Complete notes and solved PYQs for DBMS normalization.",
            subjectName: "DBMS",
            branch: "Computer Engineering",
            semester: "Sem 4",
            includeNoteText: true,
            showAuthorName: false,
            confirmOwnWork: true,
            confirmNoPii: true,
            acceptTerms: true,
          }),
        })
      )
    );
    expect(pubRes.status).toBe(201);
    const pubJson = await pubRes.json();
    const packId = pubJson.pack.id as string;

    // Author name stayed null, ownerUid excluded from DTO, no private filenames in public chunks
    expect(pubJson.pack.authorName).toBeNull();
    expect(pubJson.pack.ownerUid).toBeUndefined();
    expect(store.docs.get(`publicPacks/${packId}/chunks/ch1`)?.documentName).toBeUndefined();

    // 2. User B browses library (never sees userA's unpublished subjPrivate)
    store.uid = "userB";
    const listRes = unwrapRes(
      await libraryGet(new NextRequest("http://localhost/api/library"))
    );
    const listJson = await listRes.json();
    expect(listJson.packs.map((p: { id: string }) => p.id)).toContain(packId);
    expect(JSON.stringify(listJson)).not.toContain("Secret Private Subject");
    expect(JSON.stringify(listJson)).not.toContain("alice@secret.edu");

    // 3. User B imports pack -> creates ONLY a link doc (no chunks/topics copied!)
    const impRes = unwrapRes(
      await importPost(
        new NextRequest(`http://localhost/api/library/${packId}/import`, { method: "POST" }),
        { params: Promise.resolve({ packId }) }
      )
    );
    expect(impRes.status).toBe(201);
    const impJson = await impRes.json();
    const linkedSubjectId = impJson.subjectId as string;

    const linkedDoc = store.docs.get(`users/userB/subjects/${linkedSubjectId}`);
    expect(linkedDoc?.sourceType).toBe("linked");
    expect(linkedDoc?.packId).toBe(packId);
    expect(store.docs.get(`users/userB/subjects/${linkedSubjectId}/chunks/ch1`)).toBeUndefined();
    expect(store.docs.get(`publicPacks/${packId}`)?.usersCount).toBe(1);

    // Topics API resolves linked pack topics cleanly for User B
    const topicsRes = unwrapRes(
      await topicsGet(
        new NextRequest(`http://localhost/api/topics?subjectId=${linkedSubjectId}`)
      )
    );
    expect(topicsRes.status).toBe(200);
    const topicsJson = await topicsRes.json();
    expect(topicsJson.topics).toHaveLength(1);

    // Keep personal progress for User B under userB path
    store.docs.set(`users/userB/subjects/${linkedSubjectId}/progress/top1`, {
      status: "known",
      masteryPct: 80,
    });

    // 4. Report auto-hide requires 3 DISTINCT reporters (duplicate report does not trigger)
    for (let i = 0; i < 3; i++) {
      await reportPost(
        new NextRequest(`http://localhost/api/library/${packId}/report`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ reason: "spam" }),
        }),
        { params: Promise.resolve({ packId }) }
      );
    }
    expect(store.docs.get(`publicPacks/${packId}`)?.visibilityStatus).toBe("active");

    store.uid = "userC";
    await reportPost(
      new NextRequest(`http://localhost/api/library/${packId}/report`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: "copyright" }),
      }),
      { params: Promise.resolve({ packId }) }
    );
    expect(store.docs.get(`publicPacks/${packId}`)?.visibilityStatus).toBe("active");

    store.uid = "userD";
    const rep3 = unwrapRes(
      await reportPost(
        new NextRequest(`http://localhost/api/library/${packId}/report`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ reason: "copyright" }),
        }),
        { params: Promise.resolve({ packId }) }
      )
    );
    const rep3Json = await rep3.json();
    expect(rep3Json.autoHidden).toBe(true);
    expect(store.docs.get(`publicPacks/${packId}`)?.visibilityStatus).toBe(
      "hidden_by_reports"
    );

    // 5. Admin takes down pack -> removed for linked User B while User B retains personal progress
    store.uid = "adminUser";
    store.isAdmin = true;
    const tdRes = unwrapRes(
      await adminActionPost(
        new NextRequest(`http://localhost/api/admin/packs/${packId}/action`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "takedown", reason: "Confirmed copyright notice" }),
        }),
        { params: Promise.resolve({ packId }) }
      )
    );
    expect(tdRes.status).toBe(200);
    expect(store.docs.get(`publicPacks/${packId}`)?.visibilityStatus).toBe("taken_down");

    store.uid = "userB";
    store.isAdmin = false;
    const removedTopicsRes = unwrapRes(
      await topicsGet(
        new NextRequest(`http://localhost/api/topics?subjectId=${linkedSubjectId}`)
      )
    );
    const removedTopicsJson = await removedTopicsRes.json();
    expect(removedTopicsJson.packRemoved).toBe(true);
    expect(
      store.docs.get(`users/userB/subjects/${linkedSubjectId}/progress/top1`)
    ).toEqual({ status: "known", masteryPct: 80 });
  });

  it("supports owner unpublish cleanly and resolves trusted platform IP rather than raw X-Forwarded-For", async () => {
    const req = new NextRequest("http://localhost/api/library", {
      headers: {
        "x-forwarded-for": "1.2.3.4",
        "x-vercel-forwarded-for": "198.51.100.42",
      },
    });
    expect(extractClientIp(req)).toBe("198.51.100.42");

    // Publish and unpublish as userA
    const pubRes = unwrapRes(
      await publishPost(
        new NextRequest("http://localhost/api/library/publish", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            subjectId: "subjA1",
            title: "DBMS Unpublish Test",
            description: "Valid study material pack to test unpublish.",
            subjectName: "DBMS",
            branch: "CS",
            semester: "Sem 4",
            confirmOwnWork: true,
            confirmNoPii: true,
            acceptTerms: true,
          }),
        })
      )
    );
    const packId = (await pubRes.json()).pack.id as string;
    const unpubRes = unwrapRes(
      await unpublishPost(
        new NextRequest(`http://localhost/api/library/${packId}/unpublish`, {
          method: "POST",
        }),
        { params: Promise.resolve({ packId }) }
      )
    );
    expect(unpubRes.status).toBe(200);
    expect(store.docs.get(`publicPacks/${packId}`)?.visibilityStatus).toBe("unpublished");
  });
});
