/**
 * Default maximum characters sent in a single PYQ extraction call.
 * Keeps individual prompts under LLM context limits while processing full papers > 28,000 chars.
 */
export const DEFAULT_PYQ_SEGMENT_MAX_CHARS = 24000;

export interface ExtractedPyqQuestion {
  questionNumber: string;
  marks: number;
  year?: number | null;
  questionText: string;
}

/**
 * Splits long past-year paper text into ordered segments under `maxChars` without
 * dropping tail pages on papers longer than 28,000 characters.
 */
export function segmentPyqText(
  fullText: string,
  maxChars: number = DEFAULT_PYQ_SEGMENT_MAX_CHARS
): string[] {
  const trimmed = fullText.trim();
  if (!trimmed) return [];
  if (trimmed.length <= maxChars) return [trimmed];

  const blocks = trimmed.split(/\n{2,}/);
  const segments: string[] = [];
  let current = "";

  for (const block of blocks) {
    if (block.length > maxChars) {
      if (current.trim().length > 0) {
        segments.push(current.trim());
        current = "";
      }
      for (let i = 0; i < block.length; i += maxChars) {
        segments.push(block.slice(i, i + maxChars).trim());
      }
      continue;
    }

    const candidate = current ? `${current}\n\n${block}` : block;
    if (candidate.length > maxChars && current.trim().length > 0) {
      segments.push(current.trim());
      current = block;
    } else {
      current = candidate;
    }
  }

  if (current.trim().length > 0) {
    segments.push(current.trim());
  }

  return segments;
}

/**
 * Deduplicates questions across adjacent segments using normalized question number + leading text.
 */
export function dedupeExtractedQuestions<T extends ExtractedPyqQuestion>(
  items: T[]
): T[] {
  const seen = new Set<string>();
  const out: T[] = [];

  for (const item of items) {
    const key = `${item.questionNumber.trim().toLowerCase()}|${item.questionText
      .trim()
      .toLowerCase()
      .replace(/\s+/g, " ")
      .slice(0, 80)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }

  return out;
}
