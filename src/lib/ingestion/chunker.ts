export interface ExtractedPageInput {
  pageNumber: number;
  text: string;
  headingHint?: string | null;
}

export interface TextChunk {
  chunkIndex: number;
  pageNumber: number;
  headingPath: string | null;
  text: string;
  tokenCount: number;
}

const MAX_CHUNK_CHARS = 1600;
const MIN_CHUNK_CHARS = 40;

function isLikelyHeading(line: string): boolean {
  const trimmed = line.trim();
  if (trimmed.length < 3 || trimmed.length > 90) return false;
  if (/^#{1,4}\s+\S/.test(trimmed)) return true;
  if (/^(unit|module|chapter|section|topic)\s*[-:.\s]*\d+/i.test(trimmed)) return true;
  if (/^\d+(\.\d+){0,2}\s+[A-Z][A-Za-z0-9\s,&()-]{2,70}$/.test(trimmed)) return true;
  if (
    trimmed === trimmed.toUpperCase() &&
    /[A-Z]{3,}/.test(trimmed) &&
    !/[.;!?]$/.test(trimmed)
  ) {
    return true;
  }
  return false;
}

function cleanHeading(line: string): string {
  return line.replace(/^#{1,4}\s*/, "").trim().slice(0, 140);
}

export function estimateTokenCount(text: string): number {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.round(words * 1.3));
}

/**
 * Splits extracted pages into heading-aware, page-tracked chunks.
 */
export function chunkExtractedPages(
  pages: ExtractedPageInput[],
  startIndex = 0
): TextChunk[] {
  const chunks: TextChunk[] = [];
  let nextIndex = startIndex;
  let activeHeading: string | null = null;

  for (const page of pages) {
    if (page.headingHint) {
      activeHeading = page.headingHint.trim().slice(0, 140);
    }

    const rawLines = page.text
      .replace(/\r\n/g, "\n")
      .split("\n")
      .map((l) => l.trimEnd());

    let buffer = "";
    let sectionHeading = activeHeading;

    const flushBuffer = () => {
      const cleaned = buffer.trim();
      if (!cleaned) return;
      chunks.push({
        chunkIndex: nextIndex++,
        pageNumber: Math.max(1, page.pageNumber),
        headingPath: sectionHeading,
        text: cleaned,
        tokenCount: estimateTokenCount(cleaned),
      });
      buffer = "";
    };

    for (const line of rawLines) {
      const trimmed = line.trim();
      if (!trimmed) {
        if (buffer.length >= MAX_CHUNK_CHARS * 0.7) {
          flushBuffer();
        } else if (buffer) {
          buffer += "\n";
        }
        continue;
      }

      if (isLikelyHeading(trimmed)) {
        if (buffer.trim().length >= MIN_CHUNK_CHARS) {
          flushBuffer();
        }
        sectionHeading = cleanHeading(trimmed);
        activeHeading = sectionHeading;
        buffer = buffer ? `${buffer}\n${sectionHeading}` : sectionHeading;
        continue;
      }

      if (buffer.length + trimmed.length + 1 > MAX_CHUNK_CHARS) {
        flushBuffer();
        // Carry heading context into continuation chunk
        buffer = sectionHeading ? `${sectionHeading}\n${trimmed}` : trimmed;
      } else {
        buffer = buffer ? `${buffer}\n${trimmed}` : trimmed;
      }
    }

    flushBuffer();
  }

  return chunks;
}
