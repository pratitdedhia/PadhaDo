import { describe, expect, it } from "vitest";
import { detectPaperYearFromText } from "@/lib/ingestion/year-detector";

describe("PYQ paper year auto-detection", () => {
  it("extracts explicit exam month/year from paper header text", () => {
    const text = "UNIVERSITY OF MUMBAI\nB.Tech Sem V Examination May 2024\nQ1. Explain BCNF.";
    expect(detectPaperYearFromText(text, "paper.pdf", 2027)).toBe(2024);
  });

  it("falls back to explicit 4-digit year in filename if omitted in header", () => {
    const text = "Answer any five questions.\nQ1. Define normalisation.";
    expect(detectPaperYearFromText(text, "DBMS_Nov_2022.pdf", 2027)).toBe(2022);
  });

  it("returns null instead of fabricating a year when none is present", () => {
    const text = "Q1. What is deadlock?\nQ2. Explain 2PL.";
    expect(detectPaperYearFromText(text, "question_bank.pdf", 2027)).toBeNull();
  });
});
