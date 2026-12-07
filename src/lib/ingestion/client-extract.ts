"use client";

import mammoth from "mammoth";
import { MAX_OCR_IMAGE_BASE64_CHARS } from "@/lib/ingestion/batch-limits";
import { extractPptxBuffer } from "@/lib/ingestion/pptx-extract";

export interface ClientExtractedPage {
  pageNumber: number;
  text: string;
  headingHint?: string | null;
  ocrImageBase64?: string | null;
  ocrMimeType?: string | null;
}

function checkNotAborted(signal?: AbortSignal) {
  if (signal?.aborted) {
    throw new DOMException("File processing cancelled.", "AbortError");
  }
}

function encodeCanvasWithinOcrBudget(
  canvas: HTMLCanvasElement,
  initialQuality: number
): string {
  const qualities = [initialQuality, 0.7, 0.54, 0.42];
  for (const q of qualities) {
    const dataUrl = canvas.toDataURL("image/jpeg", q);
    const b64 = dataUrl.split(",")[1] || "";
    if (b64.length <= MAX_OCR_IMAGE_BASE64_CHARS) {
      return b64;
    }
  }
  throw new Error(
    "A scanned page image is too detailed to upload safely. Try cropping or lowering image resolution."
  );
}

async function fileToResizedJpegBase64(
  file: Blob,
  maxWidth = 1500,
  signal?: AbortSignal
): Promise<{ base64: string; mimeType: string }> {
  checkNotAborted(signal);
  const bitmap = await createImageBitmap(file);
  try {
    checkNotAborted(signal);
    const scale = bitmap.width > maxWidth ? maxWidth / bitmap.width : 1;
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas context unavailable");
    ctx.drawImage(bitmap, 0, 0, width, height);

    const base64 = encodeCanvasWithinOcrBudget(canvas, 0.84);
    return {
      base64,
      mimeType: "image/jpeg",
    };
  } finally {
    bitmap.close();
  }
}

async function extractPdfPages(
  file: File,
  signal?: AbortSignal
): Promise<ClientExtractedPage[]> {
  checkNotAborted(signal);
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";

  const arrayBuffer = await file.arrayBuffer();
  checkNotAborted(signal);
  const loadingTask = pdfjs.getDocument({ data: new Uint8Array(arrayBuffer) });
  const abortCleanup = () => {
    void loadingTask.destroy().catch(() => undefined);
  };
  signal?.addEventListener("abort", abortCleanup, { once: true });

  try {
    const pdf = await loadingTask.promise;
    const pages: ClientExtractedPage[] = [];

    for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
      checkNotAborted(signal);
      const page = await pdf.getPage(pageNum);
      const content = await page.getTextContent();
      const strings = content.items
        .map((item) => ("str" in item ? item.str : ""))
        .filter(Boolean);
      const text = strings.join(" ").replace(/\s+/g, " ").trim();

      if (text.replace(/\s+/g, "").length >= 25) {
        pages.push({ pageNumber: pageNum, text });
      } else {
        // Scanned or image-only PDF page -> render within OCR budget
        const viewport = page.getViewport({ scale: 1.5 });
        const canvas = document.createElement("canvas");
        canvas.width = Math.min(1500, Math.round(viewport.width));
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
          checkNotAborted(signal);
          const base64 = encodeCanvasWithinOcrBudget(canvas, 0.82);
          pages.push({
            pageNumber: pageNum,
            text: text || "",
            ocrImageBase64: base64,
            ocrMimeType: "image/jpeg",
          });
        } else {
          pages.push({ pageNumber: pageNum, text });
        }
      }
    }

    return pages;
  } finally {
    signal?.removeEventListener("abort", abortCleanup);
    await loadingTask.destroy().catch(() => undefined);
  }
}

async function extractDocxPages(
  file: File,
  signal?: AbortSignal
): Promise<ClientExtractedPage[]> {
  checkNotAborted(signal);
  const arrayBuffer = await file.arrayBuffer();
  checkNotAborted(signal);
  const result = await mammoth.extractRawText({ arrayBuffer });
  checkNotAborted(signal);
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

async function extractPptxPages(
  file: File,
  signal?: AbortSignal
): Promise<ClientExtractedPage[]> {
  checkNotAborted(signal);
  const buffer = await file.arrayBuffer();
  return extractPptxBuffer(buffer, { signal });
}

export async function extractFileInBrowser(
  file: File,
  mimeType: string,
  options?: { signal?: AbortSignal }
): Promise<ClientExtractedPage[]> {
  const signal = options?.signal;
  checkNotAborted(signal);

  if (mimeType === "application/pdf") {
    return extractPdfPages(file, signal);
  }
  if (
    mimeType ===
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
  ) {
    return extractDocxPages(file, signal);
  }
  if (
    mimeType ===
    "application/vnd.openxmlformats-officedocument.presentationml.presentation"
  ) {
    return extractPptxPages(file, signal);
  }
  if (mimeType.startsWith("image/")) {
    const resized = await fileToResizedJpegBase64(file, 1500, signal);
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
