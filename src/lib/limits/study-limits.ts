export {
  MAX_FILES_PER_SUBJECT,
  MAX_FILE_SIZE_BYTES,
} from "@/lib/ingestion/file-validation";

export const MAX_FILE_SIZE_MB = 25;

export const DAILY_CAPS = {
  uploadsCount: 60,
  ocrPages: 400,
  embeddingCalls: 600,
  lessonGenerations: 100,
  publishesCount: 3,
} as const;

export type DailyQuotaKind = keyof typeof DAILY_CAPS;

export const UNVERIFIED_DAILY_CAPS: Record<DailyQuotaKind, number> = {
  uploadsCount: 30,
  ocrPages: 200,
  embeddingCalls: 300,
  lessonGenerations: 50,
  publishesCount: 0,
};

export function getEffectiveDailyCaps(
  emailVerified: boolean
): Record<DailyQuotaKind, number> {
  return emailVerified ? DAILY_CAPS : UNVERIFIED_DAILY_CAPS;
}
