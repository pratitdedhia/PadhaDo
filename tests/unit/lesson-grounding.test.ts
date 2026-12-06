import { describe, expect, it } from "vitest";
import {
  aiLessonOutputSchema,
  aiQuizOutputSchema,
} from "@/lib/validation/phase4-5";

describe("Grounded lesson & quiz structured JSON schemas", () => {
  it("validates grounded lesson JSON including insufficientMaterial flag and citations", () => {
    const valid = aiLessonOutputSchema.safeParse({
      title: "BCNF",
      insufficientMaterial: false,
      simpleExplanation:
        "A table is in BCNF when every determinant is a superkey so update anomalies cannot occur.",
      examAnswer: "For every non-trivial dependency X -> Y, X is a superkey.",
      visualAid: {
        kind: "formula",
        label: "BCNF rule",
        content: "X -> Y => X is Superkey",
      },
      citedChunkIndexes: [0, 2],
    });
    expect(valid.success).toBe(true);
  });

  it("validates 3-to-5 question quiz JSON with source labels", () => {
    const validQuiz = aiQuizOutputSchema.safeParse({
      questions: [
        {
          topicId: "t1",
          prompt: "What must X be in BCNF for every non-trivial X -> Y?",
          options: ["Superkey", "Foreign key", "Weak key", "Attribute"],
          correctIndex: 0,
          explanation: "BCNF requires every determinant X to be a superkey.",
          sourceLabel: "Unit3.pdf, p. 14",
        },
        {
          topicId: "t1",
          prompt: "Which normal form is strictly stronger than 3NF?",
          options: ["1NF", "2NF", "BCNF", "UNF"],
          correctIndex: 2,
          explanation: "Every BCNF relation is in 3NF, not vice versa.",
          sourceLabel: "Unit3.pdf, p. 14",
        },
        {
          topicId: "t2",
          prompt: "Strict 2PL releases exclusive locks when?",
          options: ["Immediately", "At commit/abort", "Before read", "Never"],
          correctIndex: 1,
          explanation: "Strict 2PL holds exclusive locks until commit.",
          sourceLabel: "Unit4.pdf, p. 4",
        },
      ],
    });
    expect(validQuiz.success).toBe(true);
  });
});
