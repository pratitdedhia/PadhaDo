import Link from "next/link";
import { ArrowLeft } from "lucide-react";

export default function TermsPage() {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-2xl flex-col px-4 py-8">
      <Link
        href="/"
        className="inline-flex min-h-[44px] w-fit items-center gap-2 rounded-xl border border-border bg-surface px-3.5 text-sm font-medium hover:bg-surface-elevated"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to home
      </Link>

      <div className="mt-6 space-y-4 rounded-3xl border border-border bg-surface p-6">
        <h1 className="text-2xl font-bold tracking-tight">Terms of Use</h1>
        <p className="text-sm leading-relaxed text-text-muted">
          PadhaDo is designed for personal study and exam revision. Please upload only
          notes, slides, and question papers that you have the right to use.
        </p>
        <p className="text-sm leading-relaxed text-text-muted">
          Lessons and quizzes are generated from your uploaded study material with page
          references so you can always verify answers against your original notes.
        </p>
      </div>
    </main>
  );
}
