"use client";

import { evaluatePasswordStrength } from "@/lib/validation/password";

export function PasswordStrengthMeter({
  password,
  email,
}: {
  password: string;
  email?: string | null;
}) {
  if (!password) return null;

  const result = evaluatePasswordStrength(password, email);
  const barColors = [
    "bg-rose-500",
    "bg-rose-500",
    "bg-amber-500",
    "bg-emerald-500",
    "bg-emerald-600",
  ];
  const activeColor = barColors[result.score];

  return (
    <div className="mt-2 space-y-1.5" aria-live="polite">
      <div className="flex items-center justify-between text-[11px]">
        <span className="text-text-muted">Password strength</span>
        <span
          className={`font-semibold ${
            result.valid
              ? "text-emerald-700 dark:text-emerald-300"
              : "text-rose-600 dark:text-rose-400"
          }`}
        >
          {result.label}
        </span>
      </div>

      <div className="grid grid-cols-4 gap-1">
        {[1, 2, 3, 4].map((step) => (
          <div
            key={step}
            className={`h-1.5 rounded-full transition-colors ${
              result.score >= step ? activeColor : "bg-border"
            }`}
          />
        ))}
      </div>

      {result.reasons.length > 0 && (
        <ul className="space-y-0.5 text-[11px] text-rose-700 dark:text-rose-300">
          {result.reasons.map((reason) => (
            <li key={reason}>• {reason}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
