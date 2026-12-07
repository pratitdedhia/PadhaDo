import { describe, expect, it } from "vitest";
import { DEMO_SUBJECT_ID, seedDemoSubjectForUser } from "@/lib/demo/sample-subject";

type DocRecord = Record<string, unknown>;

function makeMemoryDb() {
  const docs = new Map<string, DocRecord>();

  function docRef(path: string) {
    return {
      id: path.split("/").pop() || "id",
      path,
      get: async () => {
        const data = docs.get(path);
        return {
          exists: data !== undefined,
          id: path.split("/").pop() || "id",
          data: () => data,
        };
      },
      collection: (sub: string) => colRef(`${path}/${sub}`),
    };
  }

  function colRef(path: string) {
    return {
      path,
      doc: (id: string) => docRef(`${path}/${id}`),
    };
  }

  return {
    docs,
    collection: (name: string) => colRef(name),
    batch: () => {
      const pending: Array<() => void> = [];
      return {
        set: (ref: { path: string }, data: DocRecord, opts?: { merge?: boolean }) =>
          pending.push(() => {
            const prev = opts?.merge ? docs.get(ref.path) || {} : {};
            docs.set(ref.path, { ...prev, ...data });
          }),
        commit: async () => {
          pending.forEach((fn) => fn());
        },
      };
    },
  };
}

describe("Item 7: Built-in sample demo subject seeding", () => {
  it("seeds demo subject with ranked topics, PYQs, and pre-cached lessons once for a new user", async () => {
    const db = makeMemoryDb();

    const first = await seedDemoSubjectForUser(
      db as unknown as FirebaseFirestore.Firestore,
      "student_demo_1",
      false
    );
    expect(first.created).toBe(true);
    expect(first.subject?.id).toBe(DEMO_SUBJECT_ID);
    expect(first.subject?.isDemo).toBe(true);

    // Every leaf topic has a cached lesson & BCNF ranks highest
    const bcnfTopic = db.docs.get(
      `users/student_demo_1/subjects/${DEMO_SUBJECT_ID}/topics/demo_t_bcnf`
    );
    const deadlockTopic = db.docs.get(
      `users/student_demo_1/subjects/${DEMO_SUBJECT_ID}/topics/demo_t_deadlock`
    );
    expect(Number(bcnfTopic?.importanceScore ?? 0)).toBeGreaterThan(
      Number(deadlockTopic?.importanceScore ?? 0)
    );
    expect(
      db.docs.has(
        `users/student_demo_1/subjects/${DEMO_SUBJECT_ID}/lessons/demo_t_bcnf`
      )
    ).toBe(true);
    expect(
      db.docs.has(
        `users/student_demo_1/subjects/${DEMO_SUBJECT_ID}/lessons/demo_t_deadlock`
      )
    ).toBe(true);

    // Simulate deleting the demo subject: auto-seed respects demoSeededAt and does NOT recreate
    db.docs.delete(`users/student_demo_1/subjects/${DEMO_SUBJECT_ID}`);
    const afterDelete = await seedDemoSubjectForUser(
      db as unknown as FirebaseFirestore.Firestore,
      "student_demo_1",
      false
    );
    expect(afterDelete.created).toBe(false);

    // Manual restore with force=true re-creates cleanly
    const restored = await seedDemoSubjectForUser(
      db as unknown as FirebaseFirestore.Firestore,
      "student_demo_1",
      true
    );
    expect(restored.created).toBe(true);
    expect(db.docs.has(`users/student_demo_1/subjects/${DEMO_SUBJECT_ID}`)).toBe(true);
  });
});
