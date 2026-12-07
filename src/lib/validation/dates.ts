export const MIN_EXAM_YEAR = 2000;
export const MAX_EXAM_YEAR = 2100;

export const INVALID_EXAM_DATE_MESSAGE = `Enter a valid calendar date (YYYY-MM-DD) between ${MIN_EXAM_YEAR} and ${MAX_EXAM_YEAR}.`;

const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

/**
 * Validates that `value` represents a real Gregorian calendar date in strict `YYYY-MM-DD`
 * format within [MIN_EXAM_YEAR, MAX_EXAM_YEAR]. Rejects impossible dates like `2026-02-30`
 * or `2025-02-29` without relying on JavaScript Date overflow rollovers.
 */
export function isValidCalendarDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  if (year < MIN_EXAM_YEAR || year > MAX_EXAM_YEAR) return false;
  if (month < 1 || month > 12) return false;

  const maxDay =
    month === 2 && isLeapYear(year) ? 29 : DAYS_IN_MONTH[month - 1];
  return day >= 1 && day <= maxDay;
}

export function validateOptionalExamDate(
  value: string | null | undefined
): string | null {
  if (!value || value.trim() === "") return null;
  if (!isValidCalendarDate(value.trim())) {
    return INVALID_EXAM_DATE_MESSAGE;
  }
  return null;
}
