import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  DEMO_LESSON_CARDS,
  DEMO_QUIZ_QUESTIONS,
} from "@/lib/demo/sample-lesson";
import {
  DAILY_CAPS,
  MAX_FILES_PER_SUBJECT,
  MAX_FILE_SIZE_MB,
  UNVERIFIED_DAILY_CAPS,
} from "@/lib/limits/study-limits";

const ROOT = path.resolve(__dirname, "../..");

function collectTsFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectTsFiles(full));
    } else if (entry.name.endsWith(".tsx") || entry.name.endsWith(".ts")) {
      results.push(full);
    }
  }
  return results;
}

describe("Product polish, demo safety, naming, limits, and accessibility wiring", () => {
  it("provides valid static sample demo lessons and quiz questions without user data", () => {
    expect(DEMO_LESSON_CARDS.length).toBeGreaterThanOrEqual(2);
    for (const card of DEMO_LESSON_CARDS) {
      expect(card.topic.length).toBeGreaterThan(3);
      expect(card.simpleBody.length).toBeGreaterThan(20);
      expect(card.examPoints.length).toBeGreaterThanOrEqual(2);
      expect(card.sourceLabel).not.toMatch(/@|uid|users\//i);
    }

    expect(DEMO_QUIZ_QUESTIONS.length).toBeGreaterThanOrEqual(2);
    for (const q of DEMO_QUIZ_QUESTIONS) {
      expect(q.options.length).toBeGreaterThanOrEqual(3);
      expect(q.correctIndex).toBeGreaterThanOrEqual(0);
      expect(q.correctIndex).toBeLessThan(q.options.length);
      expect(q.explanation.length).toBeGreaterThan(10);
    }
  });

  it("removes unintended StudyReels branding in user-facing UI while keeping theme compatibility keys", () => {
    const files = [
      ...collectTsFiles(path.join(ROOT, "src/app")),
      ...collectTsFiles(path.join(ROOT, "src/components")),
    ];

    for (const file of files) {
      const content = fs.readFileSync(file, "utf8");
      const scrubbed = content.replace(/studyreels-theme(?:-change)?/g, "");
      expect(
        scrubbed,
        `Found unintended StudyReels copy in ${path.relative(ROOT, file)}`
      ).not.toMatch(/StudyReels/i);
    }
  });

  it("keeps upload and daily generation limits coherent and surfaced from study-limits", () => {
    expect(MAX_FILES_PER_SUBJECT).toBeGreaterThan(0);
    expect(MAX_FILE_SIZE_MB).toBeGreaterThan(0);
    expect(UNVERIFIED_DAILY_CAPS.publishesCount).toBe(0);
    expect(DAILY_CAPS.publishesCount).toBeGreaterThan(0);

    for (const key of Object.keys(DAILY_CAPS) as (keyof typeof DAILY_CAPS)[]) {
      expect(UNVERIFIED_DAILY_CAPS[key]).toBeLessThanOrEqual(DAILY_CAPS[key]);
    }

    const usageMeterSource = fs.readFileSync(
      path.join(ROOT, "src/components/ui/UsageMeter.tsx"),
      "utf8"
    );
    expect(usageMeterSource).toContain("@/lib/limits/study-limits");
  });

  it("wires useModalAccessibility into all modal dialogs", () => {
    const modalFiles = [
      "src/components/feed/LearnFeedClient.tsx",
      "src/components/library/PublishPackModal.tsx",
      "src/components/subjects/SubjectsHomeClient.tsx",
    ];
    for (const relPath of modalFiles) {
      const content = fs.readFileSync(path.join(ROOT, relPath), "utf8");
      expect(content).toContain("useModalAccessibility");
      expect(content).toContain('role="dialog"');
    }
  });

  it("avoids dead-end email notice on /contact and surfaces working support routes", () => {
    const contactSource = fs.readFileSync(
      path.join(ROOT, "src/app/contact/page.tsx"),
      "utf8"
    );
    expect(contactSource).not.toContain(
      "Direct email contact has not been published for this deployment yet."
    );
    expect(contactSource).toContain("/library");
    expect(contactSource).toContain("/settings");
    expect(contactSource).toContain("/terms#copyright");
  });
});
