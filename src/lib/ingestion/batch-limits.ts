export const MAX_PROCESS_BATCH_BODY_BYTES = 3_500_000; // 3.5 MB (below 4.5 MB Vercel function cap)
export const MAX_OCR_IMAGE_BASE64_CHARS = 2_400_000; // ~1.75 MB binary image per page
export const MAX_OCR_BATCH_BASE64_CHARS = 3_000_000; // ~2.2 MB binary OCR total per batch
export const MAX_CLIENT_BATCH_BYTES = 2_800_000; // Safe client target budget including JSON envelope
export const MAX_PAGES_PER_BATCH = 4;

export interface BatchablePage {
  pageNumber: number;
  text: string;
  headingHint?: string | null;
  ocrImageBase64?: string | null;
  ocrMimeType?: string | null;
}

/**
 * Estimates serialized byte size of a page entry inside `process-batch`.
 */
export function estimatePagePayloadBytes(page: BatchablePage): number {
  return (
    120 +
    BufferByteLen(page.text) +
    (page.headingHint ? BufferByteLen(page.headingHint) : 0) +
    (page.ocrImageBase64 ? page.ocrImageBase64.length : 0)
  );
}

function BufferByteLen(value: string): number {
  return value.length * 2;
}

/**
 * Groups extracted pages into upload batches bounded by both `MAX_PAGES_PER_BATCH`
 * and `MAX_CLIENT_BATCH_BYTES` so large scanned PDFs never exceed serverless body limits.
 */
export function buildUploadPageBatches<T extends BatchablePage>(
  pages: T[],
  maxPagesPerBatch = MAX_PAGES_PER_BATCH,
  maxBatchBytes = MAX_CLIENT_BATCH_BYTES
): T[][] {
  if (pages.length === 0) return [];
  const batches: T[][] = [];
  let current: T[] = [];
  let currentBytes = 512;

  for (const page of pages) {
    const pageBytes = estimatePagePayloadBytes(page);
    const hasOcr = Boolean(page.ocrImageBase64);
    const batchHasOcr = current.some((p) => Boolean(p.ocrImageBase64));

    const wouldExceedCount = current.length >= maxPagesPerBatch;
    const wouldExceedBytes =
      current.length > 0 && currentBytes + pageBytes > maxBatchBytes;
    const wouldCombineHeavyOcr =
      current.length >= 2 && (hasOcr || batchHasOcr);

    if (wouldExceedCount || wouldExceedBytes || wouldCombineHeavyOcr) {
      batches.push(current);
      current = [page];
      currentBytes = 512 + pageBytes;
    } else {
      current.push(page);
      currentBytes += pageBytes;
    }
  }

  if (current.length > 0) {
    batches.push(current);
  }
  return batches;
}
