"use client";

import { useCallback, useEffect, useId, useState } from "react";
import { AlertTriangle, ChevronDown, Gauge } from "lucide-react";
import { useAuth } from "@/components/auth/AuthProvider";
import {
  DAILY_CAPS,
  MAX_FILES_PER_SUBJECT,
  MAX_FILE_SIZE_MB,
  UNVERIFIED_DAILY_CAPS,
} from "@/lib/limits/study-limits";

interface MeterItem {
  kind:
    | "uploadsCount"
    | "ocrPages"
    | "embeddingCalls"
    | "lessonGenerations"
    | "publishesCount";
  label: string;
  used: number;
  limit: number;
  pct: number;
  remaining: number;
  isNearLimit: boolean;
  isAtLimit: boolean;
}

export function UsageMeter({
  compact = false,
  showRulesSummary = false,
}: {
  compact?: boolean;
  showRulesSummary?: boolean;
}) {
  const { authedFetch, user, emailVerified } = useAuth();
  const [meters, setMeters] = useState<MeterItem[]>([]);
  const [isVerified, setIsVerified] = useState<boolean>(emailVerified);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const detailsPanelId = useId();

  const loadUsage = useCallback(async () => {
    if (!user) return;
    try {
      const res = await authedFetch("/api/usage");
      if (!res.ok) return;
      const data = await res.json();
      if (Array.isArray(data.meters)) {
        setMeters(data.meters);
      }
      if (typeof data.isVerified === "boolean") {
        setIsVerified(data.isVerified);
      }
    } catch {
      // Non-blocking UI helper; keep silent on transient network failures
    }
  }, [authedFetch, user]);

  useEffect(() => {
    let active = true;
    async function init() {
      if (!user) return;
      try {
        const res = await authedFetch("/api/usage");
        if (!res.ok || !active) return;
        const data = await res.json();
        if (active && Array.isArray(data.meters)) {
          setMeters(data.meters);
        }
        if (active && typeof data.isVerified === "boolean") {
          setIsVerified(data.isVerified);
        }
      } catch {
        // Ignore transient network failures
      }
    }
    void init();

    const handleRefresh = () => {
      void loadUsage();
    };
    window.addEventListener("padhado-usage-updated", handleRefresh);
    return () => {
      active = false;
      window.removeEventListener("padhado-usage-updated", handleRefresh);
    };
  }, [authedFetch, loadUsage, user]);

  if (meters.length === 0 && !showRulesSummary) return null;

  const atLimit = meters.filter((m) => m.isAtLimit);
  const nearLimit = meters.filter((m) => m.isNearLimit);

  return (
    <section
      aria-label="Today's study allowance"
      className="rounded-2xl border border-border bg-surface p-3.5"
    >
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-text">
          <Gauge className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
          <span>Today&apos;s allowance</span>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-[11px] text-text-muted">
            {isVerified ? "Verified tier • Resets 00:00 UTC" : "Starter tier • Verify email to double"}
          </span>
          <button
            type="button"
            aria-expanded={detailsOpen}
            aria-controls={detailsPanelId}
            onClick={() => setDetailsOpen((prev) => !prev)}
            className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-border bg-bg px-2.5 text-[11px] font-semibold text-text hover:border-accent/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            <span>Limits guide</span>
            <ChevronDown
              className={`h-3.5 w-3.5 transition-transform ${detailsOpen ? "rotate-180" : ""}`}
              aria-hidden="true"
            />
          </button>
        </div>
      </div>

      {detailsOpen && (
        <div
          id={detailsPanelId}
          className="mb-3 rounded-xl border border-border bg-bg p-3 text-xs leading-relaxed text-text-muted space-y-1.5"
        >
          <p className="font-semibold text-text">
            Upload &amp; daily generation limits (resets daily at 00:00 UTC)
          </p>
          <p>
            <span className="font-medium text-text">Per subject:</span> Up to{" "}
            {MAX_FILES_PER_SUBJECT} files ({MAX_FILE_SIZE_MB} MB max per file).
          </p>
          <p>
            <span className="font-medium text-text">
              Verified account{isVerified ? " (your tier)" : ""}:
            </span>{" "}
            {DAILY_CAPS.uploadsCount} uploads, {DAILY_CAPS.ocrPages} scanned pages,{" "}
            {DAILY_CAPS.embeddingCalls} indexed study sections,{" "}
            {DAILY_CAPS.lessonGenerations} AI lessons/quizzes, and{" "}
            {DAILY_CAPS.publishesCount} Public Library publishes per day.
          </p>
          <p>
            <span className="font-medium text-text">
              Starter (unverified email){!isVerified ? " (your tier)" : ""}:
            </span>{" "}
            {UNVERIFIED_DAILY_CAPS.uploadsCount} uploads,{" "}
            {UNVERIFIED_DAILY_CAPS.ocrPages} scanned pages,{" "}
            {UNVERIFIED_DAILY_CAPS.embeddingCalls} indexed study sections, and{" "}
            {UNVERIFIED_DAILY_CAPS.lessonGenerations} AI lessons/quizzes per day
            (verify email to unlock Public Library sharing).
          </p>
        </div>
      )}

      {(atLimit.length > 0 || nearLimit.length > 0) && (
        <div
          role="status"
          className="mb-3 flex items-start gap-2 rounded-xl border border-amber-500/40 bg-amber-500/15 px-3 py-2 text-xs text-amber-900 dark:bg-amber-500/10 dark:text-amber-200"
        >
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-700 dark:text-amber-400" />
          <p>
            {atLimit.length > 0
              ? `You've reached today's allowance for ${atLimit.map((m) => m.label.toLowerCase()).join(", ")}. It resets automatically tomorrow.`
              : `You're getting close to today's limit for ${nearLimit.map((m) => `${m.label.toLowerCase()} (${m.remaining} left)`).join(", ")}.`}
          </p>
        </div>
      )}

      <div className={compact ? "grid grid-cols-2 gap-2.5" : "grid gap-2.5 sm:grid-cols-2"}>
        {meters.map((item) => {
          const barColor = item.isAtLimit
            ? "bg-rose-500"
            : item.isNearLimit
              ? "bg-amber-400"
              : "bg-accent";
          return (
            <div key={item.kind} className="space-y-1">
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span className="truncate font-medium text-text-muted">{item.label}</span>
                <span className="shrink-0 font-semibold tabular-nums text-text">
                  {item.used}/{item.limit}
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-elevated">
                <div
                  className={`h-full rounded-full transition-all ${barColor}`}
                  style={{ width: `${Math.max(item.used > 0 ? 4 : 0, item.pct)}%` }}
                />
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
