"use client";

import { AlertCircle, RefreshCw } from "lucide-react";

export function ActionErrorBanner({
  error,
  onRetry,
  retryLabel = "Retry",
  className = "",
}: {
  error: string | null;
  onRetry?: () => void;
  retryLabel?: string;
  className?: string;
}) {
  if (!error) return null;

  return (
    <div
      role="alert"
      className={`flex items-start justify-between gap-3 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-800 dark:text-rose-200 ${className}`}
    >
      <div className="flex items-start gap-2.5 leading-snug">
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
        <span>{error}</span>
      </div>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex min-h-[32px] shrink-0 items-center gap-1.5 rounded-lg border border-rose-500/40 bg-surface px-2.5 text-xs font-semibold text-rose-700 hover:bg-rose-500/10 dark:text-rose-200"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          {retryLabel}
        </button>
      )}
    </div>
  );
}
