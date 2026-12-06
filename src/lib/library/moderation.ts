export const MIN_REPORTER_ACCOUNT_AGE_DAYS = 7;
export const REPORT_AUTO_HIDE_SMALL_PACK_THRESHOLD = 3;
export const REPORT_AUTO_HIDE_MEDIUM_PACK_THRESHOLD = 5;
export const REPORT_POPULAR_PACK_ADMIN_CONFIRM_USERS = 50;
export const REPORT_MEDIUM_PACK_USERS = 10;

export function getAccountAgeDays(
  creationTime?: string | null,
  nowMs: number = Date.now()
): number {
  if (!creationTime || typeof creationTime !== "string") return 0;
  const createdMs = Date.parse(creationTime);
  if (!Number.isFinite(createdMs)) return 0;
  return Math.max(0, (nowMs - createdMs) / 86_400_000);
}

export interface AutoHideEvaluation {
  shouldAutoHide: boolean;
  requiresAdminConfirmation: boolean;
  threshold: number | null;
}

export function evaluatePackAutoHide(params: {
  usersCount: number;
  eligibleReportCount: number;
}): AutoHideEvaluation {
  const usersCount = Math.max(0, Number(params.usersCount || 0));
  const eligibleReportCount = Math.max(
    0,
    Number(params.eligibleReportCount || 0)
  );

  if (usersCount >= REPORT_POPULAR_PACK_ADMIN_CONFIRM_USERS) {
    return {
      shouldAutoHide: false,
      requiresAdminConfirmation: eligibleReportCount >= REPORT_AUTO_HIDE_MEDIUM_PACK_THRESHOLD,
      threshold: null,
    };
  }

  const threshold =
    usersCount >= REPORT_MEDIUM_PACK_USERS
      ? REPORT_AUTO_HIDE_MEDIUM_PACK_THRESHOLD
      : REPORT_AUTO_HIDE_SMALL_PACK_THRESHOLD;

  return {
    shouldAutoHide: eligibleReportCount >= threshold,
    requiresAdminConfirmation: false,
    threshold,
  };
}
