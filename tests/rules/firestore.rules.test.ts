import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, it } from "vitest";
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import { deleteDoc, doc, getDoc, setDoc, updateDoc } from "firebase/firestore";

const PROJECT_ID = "padhado-ed5b3";
const RULES_PATH = path.resolve(__dirname, "../../firestore.rules");

let testEnv: RulesTestEnvironment;

const SERVER_ONLY_SUBJECT_SUBCOLS = [
  "documents",
  "jobs",
  "chunks",
  "topics",
  "papers",
  "questions",
  "lessons",
  "quizzes",
  "quizAttempts",
] as const;

describe("Firestore Security Rules (Emulator Suite)", () => {
  beforeAll(async () => {
    testEnv = await initializeTestEnvironment({
      projectId: PROJECT_ID,
      firestore: {
        rules: fs.readFileSync(RULES_PATH, "utf8"),
        host: "127.0.0.1",
        port: 8080,
      },
    });
  });

  beforeEach(async () => {
    await testEnv.clearFirestore();
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, "_rateLimits", "rl_1"), { count: 1 });
      await setDoc(doc(db, "users", "userA"), {
        displayName: "Alice",
        onboardingCompleted: true,
        streakCount: 3,
      });
      await setDoc(doc(db, "users", "userA", "usage", "2026-12-06"), {
        uploadsCount: 1,
        ocrPages: 2,
      });
      await setDoc(doc(db, "users", "userA", "publishedPacks", "pack1"), {
        packId: "pack1",
        title: "DBMS Notes",
      });
      await setDoc(doc(db, "users", "userA", "subjects", "subj1"), {
        name: "DBMS",
        documentCount: 1,
        sourceType: "owned",
      });
      for (const col of SERVER_ONLY_SUBJECT_SUBCOLS) {
        await setDoc(doc(db, "users", "userA", "subjects", "subj1", col, "item1"), {
          text: `Seed ${col}`,
          pageNumber: 1,
        });
      }
      await setDoc(doc(db, "users", "userA", "subjects", "subj1", "progress", "t1"), {
        status: "known",
        leitnerBox: 2,
        masteryPct: 40,
      });
      await setDoc(
        doc(db, "users", "userA", "subjects", "subj1", "feedbackReports", "fb1"),
        {
          reason: "Typo",
          details: "Check formula",
        }
      );

      await setDoc(doc(db, "publicPacks", "pack1"), {
        title: "Public DBMS Pack",
        visibilityStatus: "active",
      });
      for (const sub of ["topics", "chunks", "questions", "lessons", "reports", "_internal"]) {
        await setDoc(doc(db, "publicPacks", "pack1", sub, "item1"), {
          label: `Public ${sub}`,
        });
      }
      await setDoc(doc(db, "blockedPublishers", "userBad"), { reason: "Spam" });
      await setDoc(doc(db, "copyrightReports", "cr1"), { packId: "pack1" });
    });
  });

  afterAll(async () => {
    if (testEnv) await testEnv.cleanup();
  });

  it("denies all unauthenticated reads, creates, updates, and deletes across every collection", async () => {
    const unauthDb = testEnv.unauthenticatedContext().firestore();
    const refs = [
      doc(unauthDb, "_rateLimits", "rl_1"),
      doc(unauthDb, "users", "userA"),
      doc(unauthDb, "users", "userA", "usage", "2026-12-06"),
      doc(unauthDb, "users", "userA", "publishedPacks", "pack1"),
      doc(unauthDb, "users", "userA", "subjects", "subj1"),
      ...SERVER_ONLY_SUBJECT_SUBCOLS.map((c) =>
        doc(unauthDb, "users", "userA", "subjects", "subj1", c, "item1")
      ),
      doc(unauthDb, "users", "userA", "subjects", "subj1", "progress", "t1"),
      doc(unauthDb, "users", "userA", "subjects", "subj1", "feedbackReports", "fb1"),
      doc(unauthDb, "publicPacks", "pack1"),
      doc(unauthDb, "publicPacks", "pack1", "topics", "item1"),
      doc(unauthDb, "publicPacks", "pack1", "chunks", "item1"),
      doc(unauthDb, "publicPacks", "pack1", "questions", "item1"),
      doc(unauthDb, "publicPacks", "pack1", "lessons", "item1"),
      doc(unauthDb, "publicPacks", "pack1", "reports", "item1"),
      doc(unauthDb, "publicPacks", "pack1", "_internal", "item1"),
      doc(unauthDb, "blockedPublishers", "userBad"),
      doc(unauthDb, "copyrightReports", "cr1"),
    ];

    for (const r of refs) {
      await assertFails(getDoc(r));
      await assertFails(setDoc(r, { name: "AnonWrite", status: "known", reason: "x" }));
      await assertFails(updateDoc(r, { name: "AnonUpdate" }));
      await assertFails(deleteDoc(r));
    }
  });

  it("prevents User B from reading, creating, updating, or deleting any of User A's paths", async () => {
    const dbB = testEnv.authenticatedContext("userB").firestore();

    // User root, usage, publishedPacks, subjects
    for (const existing of [
      doc(dbB, "users", "userA"),
      doc(dbB, "users", "userA", "usage", "2026-12-06"),
      doc(dbB, "users", "userA", "publishedPacks", "pack1"),
      doc(dbB, "users", "userA", "subjects", "subj1"),
      doc(dbB, "users", "userA", "subjects", "subj1", "progress", "t1"),
      doc(dbB, "users", "userA", "subjects", "subj1", "feedbackReports", "fb1"),
      ...SERVER_ONLY_SUBJECT_SUBCOLS.map((c) =>
        doc(dbB, "users", "userA", "subjects", "subj1", c, "item1")
      ),
    ]) {
      await assertFails(getDoc(existing));
      await assertFails(updateDoc(existing, { name: "Hacked", status: "known" }));
      await assertFails(deleteDoc(existing));
    }

    // Create attempts by User B inside User A paths
    for (const fresh of [
      doc(dbB, "users", "userA", "usage", "2026-12-07"),
      doc(dbB, "users", "userA", "publishedPacks", "packNew"),
      doc(dbB, "users", "userA", "subjects", "subjNew"),
      doc(dbB, "users", "userA", "subjects", "subj1", "progress", "tNew"),
      doc(dbB, "users", "userA", "subjects", "subj1", "feedbackReports", "fbNew"),
      ...SERVER_ONLY_SUBJECT_SUBCOLS.map((c) =>
        doc(dbB, "users", "userA", "subjects", "subj1", c, "itemNew")
      ),
    ]) {
      await assertFails(setDoc(fresh, { name: "Evil", status: "known", reason: "Evil" }));
    }
  });

  it("enforces owner reads, denies server-controlled field/collection writes, and locks down publicPacks & moderation collections", async () => {
    const dbA = testEnv.authenticatedContext("userA").firestore();
    const adminClientDb = testEnv
      .authenticatedContext("adminUser", { admin: true })
      .firestore();

    // Owner allowed reads across own collections
    await assertSucceeds(getDoc(doc(dbA, "users", "userA")));
    await assertSucceeds(getDoc(doc(dbA, "users", "userA", "usage", "2026-12-06")));
    await assertSucceeds(getDoc(doc(dbA, "users", "userA", "publishedPacks", "pack1")));
    await assertSucceeds(getDoc(doc(dbA, "users", "userA", "subjects", "subj1")));
    await assertSucceeds(getDoc(doc(dbA, "users", "userA", "subjects", "subj1", "progress", "t1")));
    await assertSucceeds(
      getDoc(doc(dbA, "users", "userA", "subjects", "subj1", "feedbackReports", "fb1"))
    );
    for (const c of SERVER_ONLY_SUBJECT_SUBCOLS) {
      await assertSucceeds(
        getDoc(doc(dbA, "users", "userA", "subjects", "subj1", c, "item1"))
      );
      await assertFails(
        setDoc(doc(dbA, "users", "userA", "subjects", "subj1", c, "item2"), { text: "ClientWrite" })
      );
      await assertFails(
        updateDoc(doc(dbA, "users", "userA", "subjects", "subj1", c, "item1"), { text: "Tamper" })
      );
      await assertFails(
        deleteDoc(doc(dbA, "users", "userA", "subjects", "subj1", c, "item1"))
      );
    }

    // Server-controlled fields on users, subjects, usage, publishedPacks, progress, feedbackReports
    await assertFails(updateDoc(doc(dbA, "users", "userA"), { streakCount: 999 }));
    await assertFails(updateDoc(doc(dbA, "users", "userA"), { lastStudyDate: "2026-12-06" }));
    await assertFails(
      updateDoc(doc(dbA, "users", "userA"), { rightsAcceptedAt: new Date() })
    );
    await assertFails(
      updateDoc(doc(dbA, "users", "userA"), { rightsVersion: "tampered" })
    );
    await assertFails(
      updateDoc(doc(dbA, "users", "userA"), { deletionState: { status: "completed" } })
    );
    await assertFails(
      updateDoc(doc(dbA, "users", "userA"), { deletedAt: new Date() })
    );
    await assertFails(
      updateDoc(doc(dbA, "users", "userA"), { email: "spoofed@example.com" })
    );
    // Allowed owner profile update still succeeds when server fields are untouched
    await assertSucceeds(updateDoc(doc(dbA, "users", "userA"), { displayName: "Alice Updated" }));
    // Owner cannot set server-controlled consent/deletion fields on fresh user doc create
    const dbFresh = testEnv.authenticatedContext("userFresh").firestore();
    await assertFails(
      setDoc(doc(dbFresh, "users", "userFresh"), {
        displayName: "Fresh",
        rightsAcceptedAt: new Date(),
      })
    );
    await assertSucceeds(
      setDoc(doc(dbFresh, "users", "userFresh"), {
        displayName: "Fresh",
        rightsAcceptedAt: null,
      })
    );
    await assertFails(deleteDoc(doc(dbA, "users", "userA")));
    await assertFails(
      setDoc(doc(dbA, "users", "userA", "usage", "2026-12-06"), { uploadsCount: 0 })
    );
    await assertFails(
      setDoc(doc(dbA, "users", "userA", "publishedPacks", "p2"), { packId: "p2" })
    );
    await assertFails(
      updateDoc(doc(dbA, "users", "userA", "subjects", "subj1"), { documentCount: 0 })
    );
    await assertFails(
      updateDoc(doc(dbA, "users", "userA", "subjects", "subj1"), { publishedPackId: "pack1" })
    );
    await assertFails(
      setDoc(doc(dbA, "users", "userA", "subjects", "subjPublishedSpoof"), {
        name: "Spoof",
        publishedPackId: "pack1",
      })
    );
    await assertFails(
      updateDoc(doc(dbA, "users", "userA", "subjects", "subj1"), {
        sourceType: "linked",
        packId: "pack1",
      })
    );
    await assertFails(
      setDoc(doc(dbA, "users", "userA", "subjects", "subjLinked"), {
        name: "Spoof",
        sourceType: "linked",
        packId: "pack1",
      })
    );
    await assertFails(
      setDoc(doc(dbA, "users", "userA", "subjects", "subj1", "progress", "t2"), {
        status: "known",
        leitnerBox: 5,
        masteryPct: 100,
      })
    );
    await assertFails(
      updateDoc(doc(dbA, "users", "userA", "subjects", "subj1", "feedbackReports", "fb1"), {
        reason: "Changed",
      })
    );

    // Client SDK deny-all on top-level publicPacks, moderation, and _rateLimits (even for admin claim)
    for (const db of [dbA, adminClientDb]) {
      for (const r of [
        doc(db, "_rateLimits", "rl_1"),
        doc(db, "publicPacks", "pack1"),
        doc(db, "publicPacks", "pack1", "topics", "item1"),
        doc(db, "publicPacks", "pack1", "chunks", "item1"),
        doc(db, "publicPacks", "pack1", "questions", "item1"),
        doc(db, "publicPacks", "pack1", "lessons", "item1"),
        doc(db, "publicPacks", "pack1", "reports", "item1"),
        doc(db, "publicPacks", "pack1", "_internal", "item1"),
        doc(db, "blockedPublishers", "userBad"),
        doc(db, "copyrightReports", "cr1"),
      ]) {
        await assertFails(getDoc(r));
        await assertFails(setDoc(r, { title: "Tampered" }));
      }
    }
  });
});
