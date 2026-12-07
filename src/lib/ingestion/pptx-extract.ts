import JSZip from "jszip";
import {
  PPTX_EXTRACT_TIMEOUT_MS,
  PPTX_MAX_ENTRIES,
  PPTX_MAX_SLIDE_BYTES,
  PPTX_MAX_SLIDES,
  PPTX_MAX_TOTAL_UNCOMPRESSED_BYTES,
} from "@/lib/ingestion/pptx-limits";

export interface ExtractedPptxSlide {
  pageNumber: number;
  headingHint: string;
  text: string;
}

export class PptxExtractionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PptxExtractionError";
  }
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new DOMException("PowerPoint extraction cancelled.", "AbortError");
  }
}

function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

function extractLinesFromSlideXml(xmlStr: string): string[] {
  if (typeof DOMParser !== "undefined") {
    const parser = new DOMParser();
    const doc = parser.parseFromString(xmlStr, "application/xml");
    if (doc.getElementsByTagName("parsererror").length > 0) {
      throw new PptxExtractionError(
        "A slide inside this PowerPoint file could not be read cleanly."
      );
    }
    const nodes = Array.from(doc.getElementsByTagName("a:t"));
    return nodes.map((n) => (n.textContent || "").trim()).filter(Boolean);
  }

  // Fallback for Node test environments without DOMParser
  const lines: string[] = [];
  const regex = /<a:t(?:\s[^>]*)?>([\s\S]*?)<\/a:t>/gi;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(xmlStr)) !== null) {
    const clean = decodeXmlEntities(match[1]).trim();
    if (clean) lines.push(clean);
  }
  return lines;
}

/**
 * Safely extracts text from a `.pptx` ZIP container with strict bounds on entry count,
 * slide count, single-slide XML size, cumulative uncompressed bytes, timeout, and abort signals.
 */
export async function extractPptxBuffer(
  buffer: ArrayBuffer | Uint8Array,
  options?: {
    signal?: AbortSignal;
    timeoutMs?: number;
  }
): Promise<ExtractedPptxSlide[]> {
  throwIfAborted(options?.signal);

  const timeoutMs = options?.timeoutMs ?? PPTX_EXTRACT_TIMEOUT_MS;
  const controller = new AbortController();
  const onParentAbort = () => controller.abort();
  options?.signal?.addEventListener("abort", onParentAbort, { once: true });

  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  const checkCancelled = () => {
    if (timedOut) {
      throw new PptxExtractionError(
        "Reading this PowerPoint file took too long. Split large decks into smaller files and try again."
      );
    }
    throwIfAborted(controller.signal);
  };

  try {
    let zip: JSZip;
    try {
      zip = await JSZip.loadAsync(buffer);
    } catch {
      throw new PptxExtractionError(
        "This PowerPoint file appears damaged or unreadable. Re-save it as a .pptx file and try again."
      );
    }
    checkCancelled();

    const entryKeys = Object.keys(zip.files);
    if (entryKeys.length > PPTX_MAX_ENTRIES) {
      throw new PptxExtractionError(
        `This PowerPoint archive contains too many entries (max ${PPTX_MAX_ENTRIES}).`
      );
    }

    let declaredTotalBytes = 0;
    for (const key of entryKeys) {
      const entry = zip.files[key] as unknown as {
        dir?: boolean;
        _data?: { uncompressedSize?: number };
      };
      if (entry?.dir) continue;
      const declaredSize = Number(entry?._data?.uncompressedSize ?? 0);
      if (Number.isFinite(declaredSize) && declaredSize > 0) {
        declaredTotalBytes += declaredSize;
        if (declaredTotalBytes > PPTX_MAX_TOTAL_UNCOMPRESSED_BYTES) {
          throw new PptxExtractionError(
            "This PowerPoint file expands beyond the 50 MB safety limit. Split it into smaller decks and try again."
          );
        }
      }
    }

    const slideNames = entryKeys
      .filter((name) => /^ppt\/slides\/slide\d+\.xml$/i.test(name))
      .sort((a, b) => {
        const na = Number(a.match(/slide(\d+)\.xml/i)?.[1] || 0);
        const nb = Number(b.match(/slide(\d+)\.xml/i)?.[1] || 0);
        return na - nb;
      });

    if (slideNames.length === 0) {
      throw new PptxExtractionError(
        "No slides were found inside this PowerPoint file."
      );
    }
    if (slideNames.length > PPTX_MAX_SLIDES) {
      throw new PptxExtractionError(
        `This presentation has ${slideNames.length} slides (maximum supported per upload is ${PPTX_MAX_SLIDES}).`
      );
    }

    let cumulativeReadBytes = 0;
    const decoder = new TextDecoder("utf-8", { fatal: false });
    const pages: ExtractedPptxSlide[] = [];

    for (let i = 0; i < slideNames.length; i++) {
      checkCancelled();
      const slideEntry = zip.files[slideNames[i]];
      const rawBytes = await slideEntry.async("uint8array");
      checkCancelled();

      if (rawBytes.byteLength > PPTX_MAX_SLIDE_BYTES) {
        throw new PptxExtractionError(
          `Slide ${i + 1} XML exceeds the 1 MB safety limit.`
        );
      }

      cumulativeReadBytes += rawBytes.byteLength;
      if (cumulativeReadBytes > PPTX_MAX_TOTAL_UNCOMPRESSED_BYTES) {
        throw new PptxExtractionError(
          "Expanded slide content exceeds the 50 MB safety limit."
        );
      }

      const xmlStr = decoder.decode(rawBytes);
      const lines = extractLinesFromSlideXml(xmlStr);
      pages.push({
        pageNumber: i + 1,
        headingHint: lines[0] || `Slide ${i + 1}`,
        text: lines.join("\n"),
      });
    }

    return pages;
  } finally {
    clearTimeout(timer);
    options?.signal?.removeEventListener("abort", onParentAbort);
  }
}
