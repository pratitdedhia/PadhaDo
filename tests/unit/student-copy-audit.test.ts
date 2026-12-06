import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = path.resolve(__dirname, "../..");

function collectUiFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "api") continue;
      results.push(...collectUiFiles(full));
    } else if (entry.name.endsWith(".tsx") || entry.name.endsWith(".ts")) {
      results.push(full);
    }
  }
  return results;
}

describe("Student-facing UI copy audit", () => {
  const uiFiles = [
    ...collectUiFiles(path.join(ROOT, "src/app")),
    ...collectUiFiles(path.join(ROOT, "src/components")),
  ];

  const forbiddenTerms = [
    /\bPhase\s*\d/i,
    /\blocalhost\b/i,
    /\bUUID\b/,
    /\bFirestore\b/i,
    /\bSpark plan\b/i,
    /\bembeddings\b/i,
    /\bsecurity headers\b/i,
    /\.env\.local/,
    /padhado-ed5b3/,
    /Server offline/i,
  ];

  it("removes the root index.html dev hub", () => {
    expect(fs.existsSync(path.join(ROOT, "index.html"))).toBe(false);
  });

  it("contains zero internal developer jargon in student-facing UI", () => {
    for (const file of uiFiles) {
      const content = fs.readFileSync(file, "utf8");
      for (const pattern of forbiddenTerms) {
        expect(
          content,
          `Found internal term ${pattern} in ${path.relative(ROOT, file)}`
        ).not.toMatch(pattern);
      }
    }
  });
});
