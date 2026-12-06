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
          Your notes, question papers, and study progress belong strictly to your account.
          PadhaDo never shares your uploaded files with other students or sells your data.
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
