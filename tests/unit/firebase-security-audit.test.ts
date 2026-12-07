import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { EMBEDDING_DIMENSION } from "@/lib/ai/constants";

const ROOT = path.resolve(__dirname, "../..");

describe("Firebase Rules, Indexes & Secret Isolation Audit", () => {
  const rulesText = fs
    .readFileSync(path.join(ROOT, "firestore.rules"), "utf8")
    .replace(/\r\n/g, "\n");
  const indexesJson = JSON.parse(
    fs.readFileSync(path.join(ROOT, "firestore.indexes.json"), "utf8")
  );

  it("synchronizes EMBEDDING_DIMENSION with firestore.indexes.json vector index", () => {
    expect(EMBEDDING_DIMENSION).toBe(768);
    const chunksIndex = indexesJson.indexes.find(
      (idx: { collectionGroup: string }) => idx.collectionGroup === "chunks"
    );
    expect(chunksIndex).toBeDefined();
    expect(chunksIndex.queryScope).toBe("COLLECTION");
    expect(chunksIndex.fields[0].vectorConfig.dimension).toBe(EMBEDDING_DIMENSION);
  });

  it("enforces default deny and strict users/{userId} ownership in firestore.rules", () => {
    expect(rulesText).toMatch(
      /match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;\s*\}/
    );
    expect(rulesText).toContain("request.auth != null");
    expect(rulesText).toContain("isSignedIn() && request.auth.uid == userId");
  });

  it("blocks client writes to server-controlled collections and fields", () => {
    const serverOnlySubcollections = [
      "usage",
      "documents",
      "jobs",
      "chunks",
      "topics",
      "papers",
      "questions",
      "lessons",
      "quizzes",
      "quizAttempts",
    ];
    for (const col of serverOnlySubcollections) {
      expect(rulesText).toContain(`match /${col}/`);
    }
    expect(rulesText).toContain("'streakCount'");
    expect(rulesText).toContain("'rightsAcceptedAt'");
    expect(rulesText).toContain("'rightsVersion'");
    expect(rulesText).toContain("'deletionState'");
    expect(rulesText).toContain("'deletedAt'");
    expect(rulesText).toContain("'publishedPackId'");
    expect(rulesText).toContain("'documentCount'");
    expect(rulesText).toContain("'leitnerBox'");
    expect(rulesText).toContain("'masteryPct'");
  });

  it("never exposes firebase-admin or private keys to client components", () => {
    const envExample = fs.readFileSync(path.join(ROOT, ".env.example"), "utf8");
    expect(envExample).not.toContain("NEXT_PUBLIC_FIREBASE_PRIVATE_KEY");
    expect(envExample).not.toContain("NEXT_PUBLIC_GEMINI_API_KEY");

    const clientFirebase = fs.readFileSync(
      path.join(ROOT, "src/lib/firebase.ts"),
      "utf8"
    );
    expect(clientFirebase).not.toContain("firebase-admin");
    expect(clientFirebase).not.toContain("getAnalytics");

    const componentsDir = path.join(ROOT, "src/components");
    const files: string[] = [];
    function walk(dir: string) {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (entry.name.endsWith(".ts") || entry.name.endsWith(".tsx")) {
          files.push(full);
        }
      }
    }
    walk(componentsDir);

    for (const file of files) {
      const content = fs.readFileSync(file, "utf8");
      expect(content).not.toContain("firebase-admin");
      expect(content).not.toContain("FIREBASE_PRIVATE_KEY");
    }
  });
});
