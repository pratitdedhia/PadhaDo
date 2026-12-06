import { describe, expect, it } from "vitest";
import {
  buildRandomizedStoragePath,
  detectFileTypeByContent,
  isDocumentKindAllowedForPaper,
} from "@/lib/ingestion/file-validation";

function asciiBytes(text: string): Uint8Array {
  return new Uint8Array(Buffer.from(text, "ascii"));
}

describe("detectFileTypeByContent", () => {
  it("detects valid PDF magic bytes", () => {
    const pdf = asciiBytes("%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>");
    const result = detectFileTypeByContent(pdf);
    expect(result).toEqual({
      kind: "pdf",
      mimeType: "application/pdf",
      extension: "pdf",
    });
  });

  it("detects PNG, JPEG, and WEBP magic bytes", () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
    const jpg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]);
    const webp = asciiBytes("RIFF1234WEBP");

    expect(detectFileTypeByContent(png)?.kind).toBe("png");
    expect(detectFileTypeByContent(jpg)?.kind).toBe("jpeg");
    expect(detectFileTypeByContent(webp)?.kind).toBe("webp");
  });

  it("detects DOCX and PPTX OOXML ZIP containers", () => {
    const docx = new Uint8Array([
      0x50, 0x4b, 0x03, 0x04,
      ...asciiBytes("...[Content_Types].xml...word/document.xml..."),
    ]);
    const pptx = new Uint8Array([
      0x50, 0x4b, 0x03, 0x04,
      ...asciiBytes("...[Content_Types].xml...ppt/presentation.xml..."),
    ]);

    expect(detectFileTypeByContent(docx)?.kind).toBe("docx");
    expect(detectFileTypeByContent(pptx)?.kind).toBe("pptx");
  });

  it("rejects spoofed files and arbitrary ZIPs", () => {
    const fakePdf = asciiBytes("<html><script>alert(1)</script></html>");
    const exe = new Uint8Array([0x4d, 0x5a, 0x90, 0x00, 0, 0, 0, 0, 0, 0, 0, 0]);
    const plainZip = new Uint8Array([
      0x50, 0x4b, 0x03, 0x04,
      ...asciiBytes("payload.exe"),
    ]);

    expect(detectFileTypeByContent(fakePdf)).toBeNull();
    expect(detectFileTypeByContent(exe)).toBeNull();
    expect(detectFileTypeByContent(plainZip)).toBeNull();
  });

  it("restricts PYQs to PDF and image formats", () => {
    expect(isDocumentKindAllowedForPaper("pyq", "pdf")).toBe(true);
    expect(isDocumentKindAllowedForPaper("pyq", "jpeg")).toBe(true);
    expect(isDocumentKindAllowedForPaper("pyq", "docx")).toBe(false);
    expect(isDocumentKindAllowedForPaper("notes", "docx")).toBe(true);
    expect(isDocumentKindAllowedForPaper("notes", "pptx")).toBe(true);
  });

  it("creates randomized storage paths scoped to user and subject", () => {
    const p1 = buildRandomizedStoragePath("user-1", "subj-1", "pdf");
    const p2 = buildRandomizedStoragePath("user-1", "subj-1", "pdf");
    expect(p1).toMatch(/^user-1\/subj-1\/[0-9a-f-]{36}\.pdf$/);
    expect(p1).not.toBe(p2);
  });
});
