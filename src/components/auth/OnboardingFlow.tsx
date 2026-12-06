"use client";

import { useState } from "react";
import { Upload, Sparkles, Flame, ArrowRight } from "lucide-react";
import { useAuth } from "@/components/auth/AuthProvider";

const SLIDES = [
  {
    icon: Upload,
    title: "Drop your notes & PYQs",
    body: "Upload lecture PDFs, slides, DOCX, or photos of past-year papers for any subject.",
  },
  {
    icon: Flame,
    title: "See what actually repeats",
    body: "StudyReels maps every past question to your syllabus and ranks high-weightage topics.",
  },
  {
    icon: Sparkles,
    title: "Swipe, quiz, and remember",
    body: "Revise one crisp 60-second card at a time with cited sources and quick quizzes.",
  },
];

export function OnboardingFlow({ onComplete }: { onComplete: () => void }) {
  const { authedFetch } = useAuth();
  const [step, setStep] = useState(0);
  const [saving, setSaving] = useState(false);

  async function finish() {
    setSaving(true);
    try {
      await authedFetch("/api/onboarding", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ onboardingCompleted: true }),
      });
    } catch {
      // Allow proceeding into app even on transient network errors
    } finally {
      setSaving(false);
      onComplete();
    }
  }

  const slide = SLIDES[step];
  const Icon = slide.icon;
  const isLast = step === SLIDES.length - 1;

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-between px-5 py-8">
      <div className="flex items-center justify-between">
        <div className="flex gap-1.5" aria-label={`Step ${step + 1} of ${SLIDES.length}`}>
          {SLIDES.map((_, idx) => (
            <span
              key={idx}
              className={`h-1.5 rounded-full transition-all ${
                idx === step ? "w-7 bg-accent" : "w-2 bg-border"
              }`}
            />
          ))}
        </div>
        <button
          type="button"
          onClick={finish}
          disabled={saving}
          className="min-h-[44px] px-3 text-sm font-medium text-text-muted hover:text-text"
        >
          Skip
        </button>
      </div>

      <div className="my-auto flex flex-col items-start py-10">
        <div className="mb-6 flex h-14 w-14 items-center justify-center rounded-2xl bg-accent/15 text-accent">
          <Icon className="h-7 w-7" />
        </div>
        <h1 className="text-2xl font-bold tracking-tight">{slide.title}</h1>
        <p className="mt-3 text-base leading-relaxed text-text-muted">{slide.body}</p>
      </div>

      <div className="pt-4">
        <button
          type="button"
          onClick={() => (isLast ? finish() : setStep((s) => s + 1))}
          disabled={saving}
          className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-2xl bg-accent px-5 text-base font-semibold text-accent-fg hover:opacity-95"
        >
          {isLast ? "Create your first subject" : "Next"}
          <ArrowRight className="h-5 w-5" />
        </button>
      </div>
    </div>
  );
}
