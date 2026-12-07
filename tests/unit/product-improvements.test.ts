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
import { evaluateDeploymentReadiness } from "@/lib/security/startup-checks";
import { getSiteLegalConfig } from "@/lib/site-config";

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

describe("Product polish, readiness, discovery, naming, limits, and accessibility wiring", () => {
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

  it("keeps upload and daily generation limits coherent and surfaced on upload & overview", () => {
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

    const overviewSource = fs.readFileSync(
      path.join(ROOT, "src/components/subjects/SubjectOverviewClient.tsx"),
      "utf8"
    );
    expect(overviewSource).toContain("showRulesSummary");
  });

  it("validates Gemini Paid Services, App Check, and monitored contact readiness strictly", () => {
    const incomplete = evaluateDeploymentReadiness({
      NODE_ENV: "production",
      APP_CHECK_ENFORCED: "true",
      NEXT_PUBLIC_RECAPTCHA_SITE_KEY: "recaptcha-key",
      GEMINI_PAID_TIER_CONFIRMED: "false",
      NEXT_PUBLIC_CONTACT_EMAIL: "support@example.com", // placeholder rejected
    });
    expect(incomplete.ready).toBe(false);
    expect(incomplete.missing).toContain("GEMINI_PAID_TIER_CONFIRMED");
    expect(incomplete.missing).toContain("NEXT_PUBLIC_CONTACT_EMAIL");

    const legalUnconfirmed = getSiteLegalConfig({
      NEXT_PUBLIC_CONTACT_EMAIL: "help@padhado.in",
      NEXT_PUBLIC_GRIEVANCE_EMAIL: "grievance@padhado.in",
      NEXT_PUBLIC_CONTACT_SLA_CONFIRMED: "false",
    });
    expect(legalUnconfirmed.contactEmail).toBe("help@padhado.in");
    expect(legalUnconfirmed.contactSlaConfirmed).toBe(false);

    const complete = evaluateDeploymentReadiness({
      NODE_ENV: "production",
      APP_CHECK_ENFORCED: "true",
      NEXT_PUBLIC_RECAPTCHA_SITE_KEY: "recaptcha-key",
      GEMINI_PAID_TIER_CONFIRMED: "true",
      NEXT_PUBLIC_CONTACT_EMAIL: "support@padhado.in",
      NEXT_PUBLIC_GRIEVANCE_EMAIL: "grievance@padhado.in",
      NEXT_PUBLIC_COPYRIGHT_EMAIL: "copyright@padhado.in",
    });
    expect(complete.ready).toBe(true);
    expect(complete.missing).toEqual([]);
  });

  it("wires useModalAccessibility, tablist keyboard handlers, skip links, and visible focus outlines", () => {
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

    const tabFiles = [
      "src/components/landing/InteractiveSampleDemo.tsx",
      "src/components/upload/UploadClient.tsx",
      "src/components/subjects/SubjectOverviewClient.tsx",
    ];
    for (const relPath of tabFiles) {
      const content = fs.readFileSync(path.join(ROOT, relPath), "utf8");
      expect(content).toContain("handleTabListKeyDown");
    }

    const appShellSource = fs.readFileSync(
      path.join(ROOT, "src/components/navigation/AppShell.tsx"),
      "utf8"
    );
    expect(appShellSource).toContain("Skip to main content");
    expect(appShellSource).toContain('aria-current={active ? "page" : undefined}');

    // Ensure no form input suppresses browser focus rings without a focus-visible outline replacement
    const formFiles = [
      "src/app/auth/action/page.tsx",
      "src/app/settings/page.tsx",
      "src/components/auth/AuthFormClient.tsx",
      "src/components/settings/ProfileSection.tsx",
      "src/components/topics/TopicTreeEditor.tsx",
    ];
    for (const relPath of formFiles) {
      const content = fs.readFileSync(path.join(ROOT, relPath), "utf8");
      expect(content).not.toMatch(/focus:outline-none(?!\s+focus-visible:outline)/);
    }
  });

  it("explains Public Library sign-in requirement instead of hiding behind blank redirect", () => {
    const browserSource = fs.readFileSync(
      path.join(ROOT, "src/components/library/LibraryBrowserClient.tsx"),
      "utf8"
    );
    const detailSource = fs.readFileSync(
      path.join(ROOT, "src/components/library/LibraryPackDetailClient.tsx"),
      "utf8"
    );
    expect(browserSource).toContain("LibraryAuthGate");
    expect(detailSource).toContain("LibraryAuthGate");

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
