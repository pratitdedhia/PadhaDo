/**
 * Extracts an exam paper year strictly from explicit printed header text
 * or the uploaded filename (never fabricating a year if none is present).
 */
export function detectPaperYearFromText(
  text: string,
  filename?: string,
  maxYear = new Date().getFullYear() + 1
): number | null {
  const minYear = 1990;
  const isValid = (y: number) => Number.isInteger(y) && y >= minYear && y <= maxYear;

  const headerSlice = text.slice(0, 1200);

  // 1. Prefer explicit exam-month/session + year patterns in the paper header
  const contextualPattern =
    /(?:exam(?:ination)?|sem(?:ester)?|session|paper|held\s+in|jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june|july|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s*[-:/,\s]*((?:19|20)\d{2})/gi;
  for (const match of headerSlice.matchAll(contextualPattern)) {
    const yr = Number(match[1]);
    if (isValid(yr)) return yr;
  }

  // 2. Fallback: standalone 4-digit year in the top header of page 1
  const headerYearPattern = /(?:^|\D)((?:199\d|20[0-3]\d))(?:\D|$)/g;
  for (const match of headerSlice.slice(0, 450).matchAll(headerYearPattern)) {
    const yr = Number(match[1]);
    if (isValid(yr)) return yr;
  }

  // 3. Fallback: explicit 4-digit year in filename (e.g., "DBMS_May_2024.pdf")
  if (filename) {
    for (const match of filename.matchAll(headerYearPattern)) {
      const yr = Number(match[1]);
      if (isValid(yr)) return yr;
    }
  }

  return null;
}
