import { describe, expect, it } from "vitest";
import {
  aiTopicOutlineSchema,
  TOPIC_OUTLINE_LIMITS,
} from "@/lib/validation/phase2-3";
import { persistGeneratedTopicsSafely } from "@/lib/topics/persist-topics";

function buildMaxValidOutline() {
  // 10 units * 4 chapters * 3 topics = 10 + 40 + 120 = 170 total nodes (exact max boundary)
  return {
    units: Array.from({ length: TOPIC_OUTLINE_LIMITS.maxUnits }, (_, uIdx) => ({
      title: `Unit ${uIdx + 1}`,
      chapters: Array.from({ length: 4 }, (_, cIdx) => ({
        title: `Chapter ${uIdx + 1}.${cIdx + 1}`,
        topics: Array.from({ length: 3 }, (_, tIdx) => ({
          title: `Topic ${uIdx + 1}.${cIdx + 1}.${tIdx + 1}`,
          estimatedMinutes: 4,
        })),
      })),
    })),
  };
}

describe("Item 5: Bounded topic generation & safe chunked persistence", () => {
  it("accepts the maximum bounded outline and rejects outlines exceeding total limits", () => {
    const maxValid = buildMaxValidOutline();
    expect(aiTopicOutlineSchema.safeParse(maxValid).success).toBe(true);

    // Adding one more topic exceeds 120 leaf topics / 170 total nodes
    const overTopics = buildMaxValidOutline();
    overTopics.units[0].chapters[0].topics.push({
      title: "Extra Overflow Topic",
      estimatedMinutes: 3,
    });
    expect(aiTopicOutlineSchema.safeParse(overTopics).success).toBe(false);
  });

  it("preserves question mappings by topic title, cleans stale topics in chunked batches, and rolls back safely on mid-chunk failure", async () => {
    const existingTopicsMap = new Map<string, Record<string, unknown>>([
      ["old_t_keep", { level: "topic", title: "BCNF Normalisation" }],
      ["old_t_drop", { level: "topic", title: "Removed Syllabus Topic" }],
    ]);
    const existingQuestionsMap = new Map<string, Record<string, unknown>>([
      ["q_keep", { questionText: "Explain BCNF", topicId: "old_t_keep" }],
      ["q_drop", { questionText: "Explain Old Topic", topicId: "old_t_drop" }],
    ]);

    let nextId = 0;
    const makeTopicRef = (id: string) => ({
      id,
      col: "topics",
    });
    const makeQuestionRef = (id: string) => ({
      id,
      col: "questions",
    });

    const subjectRef = {
      collection: (name: string) => {
        if (name === "topics") {
          return {
            doc: (id?: string) => makeTopicRef(id ?? `new_topic_${++nextId}`),
            get: async () => ({
              docs: Array.from(existingTopicsMap.entries()).map(([id, data]) => ({
                id,
                ref: makeTopicRef(id),
                data: () => data,
              })),
            }),
          };
        }
        if (name === "questions") {
          return {
            get: async () => ({
              docs: Array.from(existingQuestionsMap.entries()).map(([id, data]) => ({
                id,
                ref: makeQuestionRef(id),
                data: () => data,
              })),
            }),
          };
        }
        return {};
      },
    };

    let failCommitOnCall = -1;
    let commitCall = 0;

    const fakeDb = {
      batch: () => {
        const ops: Array<() => void> = [];
        return {
          set: (ref: { id: string; col: string }, data: Record<string, unknown>) => {
            ops.push(() => existingTopicsMap.set(ref.id, data));
          },
          update: (ref: { id: string; col: string }, data: Record<string, unknown>) => {
            ops.push(() => {
              const prev = existingQuestionsMap.get(ref.id) || {};
              existingQuestionsMap.set(ref.id, { ...prev, ...data });
            });
          },
          delete: (ref: { id: string; col: string }) => {
            ops.push(() => existingTopicsMap.delete(ref.id));
          },
          commit: async () => {
            commitCall += 1;
            if (commitCall === failCommitOnCall) {
              throw new Error("Simulated Firestore write failure");
            }
            for (const op of ops) op();
          },
        };
      },
    };

    // Simulate failure on the very first Stage 1 commit before all topics save
    failCommitOnCall = 1;
    await expect(
      persistGeneratedTopicsSafely({
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        db: fakeDb as any,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        subjectRef: subjectRef as any,
        outline: {
          units: [
            {
              title: "Unit 1",
              chapters: [
                {
                  title: "Chapter 1",
                  topics: [{ title: "BCNF Normalisation", estimatedMinutes: 4 }],
                },
              ],
            },
          ],
        },
      })
    ).rejects.toThrow("Simulated Firestore write failure");

    // Existing topics & question mappings remain 100% intact after Stage 1 failure
    expect(existingTopicsMap.has("old_t_keep")).toBe(true);
    expect(existingTopicsMap.has("old_t_drop")).toBe(true);
    expect(existingQuestionsMap.get("q_keep")?.topicId).toBe("old_t_keep");

    // Now allow full commit: preserves BCNF question mapping & unlinks removed topic
    failCommitOnCall = -1;
    const stats = await persistGeneratedTopicsSafely({
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      db: fakeDb as any,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      subjectRef: subjectRef as any,
      outline: {
        units: [
          {
            title: "Unit 1",
            chapters: [
              {
                title: "Chapter 1",
                topics: [{ title: "BCNF Normalisation", estimatedMinutes: 4 }],
              },
            ],
          },
        ],
      },
    });

    expect(stats.preservedMappings).toBe(1);
    expect(stats.unlinkedMappings).toBe(1);
    expect(existingTopicsMap.has("old_t_keep")).toBe(false);
    expect(existingTopicsMap.has("old_t_drop")).toBe(false);
    const preservedId = existingQuestionsMap.get("q_keep")?.topicId as string;
    expect(preservedId).toMatch(/^new_topic_/);
    expect(existingQuestionsMap.get("q_drop")?.topicId).toBeNull();
  });
});
