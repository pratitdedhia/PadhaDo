import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

type DocRecord = Record<string, unknown>;

const state = vi.hoisted(() => ({
  docs: new Map<string, DocRecord>(),
  uid: "userA",
  authTimeSec: Math.floor(Date.now() / 1000),
  deletedAuthUsers: [] as string[],
  failDeleteUserOnce: false,
}));

function makeDocRef(docPath: string) {
  return {
    id: docPath.split("/").pop() || "id",
    path: docPath,
    get: async () => {
      const data = state.docs.get(docPath);
      return {
        exists: data !== undefined,
        id: docPath.split("/").pop() || "id",
        ref: makeDocRef(docPath),
        data: () => data,
      };
    },
    set: async (data: DocRecord, opts?: { merge?: boolean }) => {
      const prev = opts?.merge ? state.docs.get(docPath) || {} : {};
      state.docs.set(docPath, { ...prev, ...data });
    },
    update: async (data: DocRecord) => {
      const prev = state.docs.get(docPath) || {};
      state.docs.set(docPath, { ...prev, ...data });
    },
    collection: (sub: string) => makeColRef(`${docPath}/${sub}`),
  };
}

function makeColRef(colPath: string) {
  return {
    path: colPath,
    doc: (id: string) => makeDocRef(`${colPath}/${id}`),
    get: async () => {
      const prefix = `${colPath}/`;
      const docs = Array.from(state.docs.entries())
        .filter(([k]) => k.startsWith(prefix) && !k.slice(prefix.length).includes("/"))
        .map(([k, v]) => ({
          id: k.slice(prefix.length),
          ref: makeDocRef(k),
          data: () => v,
        }));
      return { empty: docs.length === 0, size: docs.length, docs };
    },
  };
}

const fakeDb = {
  collection: (name: string) => makeColRef(name),
  recursiveDelete: async (ref: { path: string }) => {
    const prefix = `${ref.path}/`;
    for (const k of Array.from(state.docs.keys())) {
      if (k === ref.path || k.startsWith(prefix)) {
        state.docs.delete(k);
      }
    }
  },
  runTransaction: async (fn: (tx: unknown) => Promise<unknown>) => {
    const ops: Array<() => void> = [];
    const tx = {
      get: async (ref: { get: () => Promise<unknown> }) => ref.get(),
      update: (ref: { path: string }, data: DocRecord) =>
        ops.push(() => {
          const prev = state.docs.get(ref.path) || {};
          state.docs.set(ref.path, { ...prev, ...data });
        }),
    };
    const out = await fn(tx);
    ops.forEach((op) => op());
    return out;
  },
};

vi.mock("@/lib/firebase-admin", () => ({
  isFirebaseAdminConfigured: () => true,
  getAdminDb: () => fakeDb,
  getAdminAuth: () => ({
    deleteUser: async (uid: string) => {
      if (state.failDeleteUserOnce) {
        state.failDeleteUserOnce = false;
        throw new Error("Transient Firebase Auth error");
      }
      state.deletedAuthUsers.push(uid);
    },
  }),
  verifyFirebaseRequest: vi.fn(async () => ({
    uid: state.uid,
    email: `${state.uid}@example.com`,
    name: "Student",
    emailVerified: true,
    isAdmin: false,
    authTime: state.authTimeSec,
  })),
  verifyAppCheckRequest: vi.fn(async () => ({ valid: true })),
}));

vi.mock("@/lib/security/rate-limit", () => ({
  enforceRateLimit: vi.fn(async () => ({ allowed: true })),
  extractClientIp: () => "127.0.0.1",
}));

import { DELETE as accountDelete } from "@/app/api/account/route";

describe("Item 6: Resumable, re-authenticated account deletion", () => {
  beforeEach(() => {
    state.docs.clear();
    state.uid = "userA";
    state.authTimeSec = Math.floor(Date.now() / 1000);
    state.deletedAuthUsers = [];
    state.failDeleteUserOnce = false;

    // User A: owned subject + linked pack + published pack
    state.docs.set("users/userA", { displayName: "Asha" });
    state.docs.set("users/userA/subjects/owned1", {
      name: "Owned Subject",
      sourceType: "owned",
    });
    state.docs.set("users/userA/subjects/owned1/topics/t1", {
      title: "Topic 1",
    });
    state.docs.set("users/userA/subjects/linked_packB", {
      name: "Shared Algo",
      sourceType: "linked",
      packId: "packB",
    });
    state.docs.set("users/userA/publishedPacks/packA", {
      title: "User A Published Pack",
    });

    // User A's published public pack
    state.docs.set("publicPacks/packA", {
      title: "User A Published Pack",
      visibilityStatus: "active",
    });
    state.docs.set("publicPacks/packA/versions/1/topics/top1", {
      title: "Snapshot topic",
    });

    // Pack owned by User C that User A linked to
    state.docs.set("publicPacks/packB", {
      title: "User C Algo Pack",
      visibilityStatus: "active",
      usersCount: 2,
    });

    // Other user's data that must stay completely untouched
    state.docs.set("users/userC", { displayName: "Charlie" });
    state.docs.set("users/userC/subjects/subjC1", {
      name: "Operating Systems",
      sourceType: "owned",
    });
  });

  it("rejects stale sessions without recent re-authentication", async () => {
    state.authTimeSec = Math.floor(Date.now() / 1000) - 600;
    const res = await accountDelete(
      new NextRequest("http://localhost/api/account", {
        method: "DELETE",
        headers: {
          Authorization: "Bearer token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ confirmation: "delete my account" }),
      })
    );
    expect(res.status).toBe(403);
    const json = await res.json();
    expect(json.code).toBe("REQUIRES_RECENT_LOGIN");
    expect(state.docs.has("users/userA")).toBe(true);
  });

  it("deletes userA's subjects, linked refs, and published packs, leaves userC untouched, and resumes safely after interruption", async () => {
    state.failDeleteUserOnce = true;

    const firstAttempt = await accountDelete(
      new NextRequest("http://localhost/api/account", {
        method: "DELETE",
        headers: {
          Authorization: "Bearer token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ confirmation: "delete my account" }),
      })
    );
    expect(firstAttempt.status).toBe(500);
    const firstJson = await firstAttempt.json();
    expect(firstJson.code).toBe("DELETE_INTERRUPTED_RETRYABLE");

    // Step 1..4 already completed and saved in _accountDeletions/userA
    const progress = state.docs.get("_accountDeletions/userA");
    expect(progress?.status).toBe("failed");
    expect(progress?.completedSteps).toEqual([
      "decrement_linked_packs",
      "unpublish_owned_packs",
      "delete_storage",
      "delete_user_data",
    ]);
    expect(state.docs.get("publicPacks/packB")?.usersCount).toBe(1);

    // Retry resumes cleanly and finishes without double-decrementing packB
    const retryRes = await accountDelete(
      new NextRequest("http://localhost/api/account", {
        method: "DELETE",
        headers: {
          Authorization: "Bearer token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ confirmation: "DELETE MY ACCOUNT" }),
      })
    );
    expect(retryRes.status).toBe(200);
    const retryJson = await retryRes.json();
    expect(retryJson.ok).toBe(true);
    expect(retryJson.completedSteps).toContain("delete_auth_user");

    expect(state.deletedAuthUsers).toEqual(["userA"]);
    expect(state.docs.has("users/userA")).toBe(false);
    expect(state.docs.has("users/userA/subjects/owned1")).toBe(false);
    expect(state.docs.has("users/userA/subjects/owned1/topics/t1")).toBe(false);
    expect(state.docs.has("publicPacks/packA")).toBe(false);
    expect(state.docs.has("publicPacks/packA/versions/1/topics/top1")).toBe(false);

    // Linked pack count decremented exactly once (2 -> 1), and other user untouched
    expect(state.docs.get("publicPacks/packB")?.usersCount).toBe(1);
    expect(state.docs.get("users/userC")).toEqual({ displayName: "Charlie" });
    expect(state.docs.get("users/userC/subjects/subjC1")?.name).toBe(
      "Operating Systems"
    );
  });
});
