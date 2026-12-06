import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, it } from "vitest";
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import { doc, getDoc, setDoc, updateDoc } from "firebase/firestore";

const PROJECT_ID = "padhado-ed5b3";
const RULES_PATH = path.resolve(__dirname, "../../firestore.rules");

let testEnv: RulesTestEnvironment;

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
      await setDoc(doc(db, "users", "userA"), {
        displayName: "Alice",
        onboardingCompleted: true,
        streakCount: 3,
      });
      await setDoc(doc(db, "users", "userA", "subjects", "subj1"), {
        name: "DBMS",
        documentCount: 1,
      });
      await setDoc(doc(db, "users", "userA", "usage", "2026-12-06"), {
        aiCalls: 5,
        uploadsCount: 1,
      });
      await setDoc(doc(db, "users", "userA", "subjects", "subj1", "chunks", "c1"), {
        text: "BCNF definition",
        pageNumber: 2,
      });
    });
  });

  afterAll(async () => {
    if (testEnv) await testEnv.cleanup();
  });

  it("denies all unauthenticated reads and writes", async () => {
    const unauthDb = testEnv.unauthenticatedContext().firestore();
    await assertFails(getDoc(doc(unauthDb, "users", "userA")));
    await assertFails(getDoc(doc(unauthDb, "users", "userA", "subjects", "subj1")));
    await assertFails(
      setDoc(doc(unauthDb, "users", "userA", "subjects", "subj2"), { name: "OS" })
    );
    await assertFails(setDoc(doc(unauthDb, "_rateLimits", "x"), { count: 1 }));
  });

  it("prevents User B from reading or writing any of User A's data", async () => {
    const dbB = testEnv.authenticatedContext("userB").firestore();

    await assertFails(getDoc(doc(dbB, "users", "userA")));
    await assertFails(getDoc(doc(dbB, "users", "userA", "subjects", "subj1")));
    await assertFails(
      getDoc(doc(dbB, "users", "userA", "subjects", "subj1", "chunks", "c1"))
    );
    await assertFails(
      setDoc(doc(dbB, "users", "userA", "subjects", "subjHacked"), { name: "Evil" })
    );
    await assertFails(
      updateDoc(doc(dbB, "users", "userA", "subjects", "subj1"), { name: "Hacked" })
    );
  });

  it("allows User A to read own data and blocks client writes to server-controlled fields", async () => {
    const dbA = testEnv.authenticatedContext("userA").firestore();

    await assertSucceeds(getDoc(doc(dbA, "users", "userA", "subjects", "subj1")));
    await assertSucceeds(getDoc(doc(dbA, "users", "userA", "usage", "2026-12-06")));

    // Server-controlled collections & fields must reject client writes
    await assertFails(
      setDoc(doc(dbA, "users", "userA", "usage", "2026-12-06"), { aiCalls: 0 })
    );
    await assertFails(
      setDoc(doc(dbA, "users", "userA", "subjects", "subj1", "chunks", "c2"), {
        text: "Injected",
      })
    );
    await assertFails(
      setDoc(doc(dbA, "users", "userA", "subjects", "subj1", "lessons", "l1"), {
        title: "Fake lesson",
      })
    );
    await assertFails(updateDoc(doc(dbA, "users", "userA"), { streakCount: 999 }));
    await assertFails(
      updateDoc(doc(dbA, "users", "userA", "subjects", "subj1"), { documentCount: 0 })
    );
    await assertFails(
      setDoc(doc(dbA, "users", "userA", "subjects", "subj1", "progress", "t1"), {
        status: "known",
        leitnerBox: 5,
        masteryPct: 100,
      })
    );
  });
});
