"use client";

import JSZip from "jszip";
import mammoth from "mammoth";

export interface ClientExtractedPage {
  pageNumber: number;
  text: string;
  headingHint?: string | null;
  ocrImageBase64?: string | null;
  ocrMimeType?: string | null;
}

async function fileToResizedJpegBase64(
  file: Blob,
  maxWidth = 1500
): Promise<{ base64: string; mimeType: string }> {
  const bitmap = await createImageBitmap(file);
  const scale = bitmap.width > maxWidth ? maxWidth / bitmap.width : 1;
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas context unavailable");
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();

  const dataUrl = canvas.toDataURL("image/jpeg", 0.84);
  return {
    base64: dataUrl.split(",")[1] || "",
    mimeType: "image/jpeg",
  };
}

async function extractPdfPages(file: File): Promise<ClientExtractedPage[]> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";

  const arrayBuffer = await file.arrayBuffer();
  const loadingTask = pdfjs.getDocument({ data: new Uint8Array(arrayBuffer) });
  const pdf = await loadingTask.promise;
  const pages: ClientExtractedPage[] = [];

  for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
    const page = await pdf.getPage(pageNum);
    const content = await page.getTextContent();
    const strings = content.items
      .map((item) => ("str" in item ? item.str : ""))
      .filter(Boolean);
    const text = strings.join(" ").replace(/\s+/g, " ").trim();

    if (text.replace(/\s+/g, "").length >= 25) {
      pages.push({ pageNumber: pageNum, text });
    } else {
      // Scanned or image-only PDF page -> render for OCR
      const viewport = page.getViewport({ scale: 1.5 });
      const canvas = document.createElement("canvas");
      canvas.width = Math.min(1600, Math.round(viewport.width));
      canvas.height = Math.round(
        (canvas.width / viewport.width) * viewport.height
      );
      const ctx = canvas.getContext("2d");
      if (ctx) {
        const scaledViewport = page.getViewport({
          scale: canvas.width / viewport.width,
        });
        await page.render({
          canvas,
          canvasContext: ctx,
          viewport: scaledViewport,
        }).promise;
        const dataUrl = canvas.toDataURL("image/jpeg", 0.82);
        pages.push({
          pageNumber: pageNum,
          text: text || "",
          ocrImageBase64: dataUrl.split(",")[1] || "",
          ocrMimeType: "image/jpeg",
        });
      } else {
        pages.push({ pageNumber: pageNum, text });
      }
    }
  }

  return pages;
}

async function extractDocxPages(file: File): Promise<ClientExtractedPage[]> {
  const arrayBuffer = await file.arrayBuffer();
  const result = await mammoth.extractRawText({ arrayBuffer });
  const raw = result.value || "";
  const blocks = raw.split(/\n{2,}/);
  const pages: ClientExtractedPage[] = [];

  let current = "";
  let pageNum = 1;
  for (const block of blocks) {
    const trimmed = block.trim();
    if (!trimmed) continue;
    if (current.length + trimmed.length > 2200 && current.length > 0) {
      pages.push({ pageNumber: pageNum++, text: current });
      current = trimmed;
    } else {
      current = current ? `${current}\n\n${trimmed}` : trimmed;
    }
  }
  if (current) {
    pages.push({ pageNumber: pageNum, text: current });
  }
  return pages.length > 0 ? pages : [{ pageNumber: 1, text: "" }];
}

async function extractPptxPages(file: File): Promise<ClientExtractedPage[]> {
  const zip = await JSZip.loadAsync(await file.arrayBuffer());
  const slideNames = Object.keys(zip.files)
    .filter((name) => /^ppt\/slides\/slide\d+\.xml$/i.test(name))
    .sort((a, b) => {
      const na = Number(a.match(/slide(\d+)\.xml/i)?.[1] || 0);
      const nb = Number(b.match(/slide(\d+)\.xml/i)?.[1] || 0);
      return na - nb;
    });

  const parser = new DOMParser();
  const pages: ClientExtractedPage[] = [];

  for (let i = 0; i < slideNames.length; i++) {
    const xmlStr = await zip.files[slideNames[i]].async("string");
    const doc = parser.parseFromString(xmlStr, "application/xml");
    const nodes = Array.from(doc.getElementsByTagName("a:t"));
    const lines = nodes.map((n) => (n.textContent || "").trim()).filter(Boolean);
    const text = lines.join("\n");
    pages.push({
      pageNumber: i + 1,
      headingHint: lines[0] || `Slide ${i + 1}`,
      text,
    });
  }

  return pages.length > 0 ? pages : [{ pageNumber: 1, text: "" }];
}

export async function extractFileInBrowser(
  file: File,
  mimeType: string
): Promise<ClientExtractedPage[]> {
  if (mimeType === "application/pdf") {
    return extractPdfPages(file);
  }
  if (
    mimeType ===
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
  ) {
    return extractDocxPages(file);
  }
  if (
    mimeType ===
    "application/vnd.openxmlformats-officedocument.presentationml.presentation"
  ) {
    return extractPptxPages(file);
  }
  if (mimeType.startsWith("image/")) {
    const resized = await fileToResizedJpegBase64(file);
    return [
      {
        pageNumber: 1,
        text: "",
        ocrImageBase64: resized.base64,
        ocrMimeType: resized.mimeType,
      },
    ];
  }

  throw new Error("Unsupported file format for extraction.");
}
