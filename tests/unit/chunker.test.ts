import { describe, expect, it } from "vitest";
import { chunkExtractedPages } from "@/lib/ingestion/chunker";

describe("Heading-aware page-preserving chunker", () => {
  it("preserves page numbers and extracts headings", () => {
    const pages = [
      {
        pageNumber: 3,
        text: [
          "UNIT 3: NORMALISATION",
          "Normalisation removes redundant data and update anomalies.",
          "1.1 First Normal Form",
          "Each column must hold atomic values without repeating groups.",
        ].join("\n"),
      },
      {
        pageNumber: 4,
        text: "1.2 Boyce-Codd Normal Form\nEvery determinant must be a candidate key.",
      },
    ];

    const chunks = chunkExtractedPages(pages, 0);
    expect(chunks.length).toBeGreaterThanOrEqual(2);
    expect(chunks[0].pageNumber).toBe(3);
    expect(chunks[0].headingPath).toBe("UNIT 3: NORMALISATION");
    const bcnfChunk = chunks.find((c) => c.pageNumber === 4);
    expect(bcnfChunk).toBeDefined();
    expect(bcnfChunk?.headingPath).toBe("1.2 Boyce-Codd Normal Form");
  });

  it("splits long pages into multiple chunks while carrying heading context", () => {
    const longBody = Array(40)
      .fill("Transactions must satisfy ACID properties for concurrency control.")
      .join("\n");

    const chunks = chunkExtractedPages(
      [{ pageNumber: 7, text: `# Transactions\n${longBody}` }],
      5
    );

    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks[0].chunkIndex).toBe(5);
    expect(chunks[1].chunkIndex).toBe(6);
    expect(chunks[1].pageNumber).toBe(7);
    expect(chunks[1].headingPath).toBe("Transactions");
  });
});
