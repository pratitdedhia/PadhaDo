"use client";

import { HelpCircle } from "lucide-react";

export function AnalysisExplainerCard({
  defaultOpen = false,
  className = "",
}: {
  defaultOpen?: boolean;
  className?: string;
}) {
  return (
    <details
      open={defaultOpen || undefined}
      className={`group rounded-2xl border border-border bg-surface p-3.5 text-xs ${className}`}
    >
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 font-semibold text-text">
        <span className="inline-flex items-center gap-2">
          <HelpCircle className="h-4 w-4 shrink-0 text-accent" />
          How analysis &amp; topic priority work
        </span>
        <span className="text-[11px] font-medium text-accent group-open:hidden">
          Show example
        </span>
        <span className="hidden text-[11px] font-medium text-text-muted group-open:inline">
          Hide
        </span>
      </summary>

      <div className="mt-2.5 space-y-2 border-t border-border pt-2.5 leading-relaxed text-text-muted">
        <p>
          We extract every question from your past-year papers, match it to the matching
          topic in your syllabus notes, and score each topic using:
        </p>
        <p className="rounded-xl border border-border bg-bg px-3 py-2 font-semibold text-text">
          Importance = how often a topic appears × marks × how recent the paper is
        </p>
        <p>
          <span className="font-semibold text-text">Worked example:</span> Suppose{" "}
          <em>BCNF</em> appeared twice (average 9 marks, latest paper in 2025):{" "}
          <span className="font-medium text-text">2 × 9 × 0.92 ≈ 16.6</span>. Meanwhile,{" "}
          <em>Deadlock Detection</em> appeared once in 2021 for 4 marks:{" "}
          <span className="font-medium text-text">1 × 4 × 0.60 = 2.4</span>. Because{" "}
          <em>BCNF</em> scores higher, it rises to the top of your ranking and study reels.
        </p>
      </div>
    </details>
  );
}
