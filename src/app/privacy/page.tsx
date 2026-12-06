import Link from "next/link";
import { ArrowLeft, ShieldCheck } from "lucide-react";

export default function PrivacyPage() {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-2xl flex-col px-4 py-8">
      <Link
        href="/"
        className="inline-flex min-h-[44px] w-fit items-center gap-2 rounded-xl border border-border bg-surface px-3.5 text-sm font-medium hover:bg-surface-elevated"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to home
      </Link>

      <div className="mt-6 space-y-5 rounded-3xl border border-border bg-surface p-6">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent/15 text-accent">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <h1 className="text-2xl font-bold tracking-tight">Privacy Policy</h1>
        </div>

        <p className="text-sm leading-relaxed text-text-muted">
          Your notes, question papers, and study progress belong to your account and remain
          private unless you explicitly choose to publish a study pack to the Public Library.
          PadhaDo never sells your data or trains AI models on your files.
        </p>
        <p className="text-sm leading-relaxed text-text-muted">
          When you opt in to publish a pack, only the pack title, description, license,
          topics, past-year questions, lessons, and optional study text are copied to the
          library snapshot. Your email, account ID, original filenames, quiz scores, and
          personal streaks are never published.
        </p>
        <p className="text-sm leading-relaxed text-text-muted">
          When you upload material, its extracted text is processed securely by an
          external AI provider solely to build your topic map, lessons, and quizzes.
        </p>
        <p className="text-sm leading-relaxed text-text-muted">
          You can delete any subject or permanently delete your account and all stored
          study material from Settings at any time.
        </p>
      </div>
    </main>
  );
}
