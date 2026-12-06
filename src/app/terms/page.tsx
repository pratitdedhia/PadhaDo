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
          PadhaDo is designed for personal study and exam revision. Upload only notes,
          slides, and question papers that you have the right to use.
        </p>
        <p className="text-sm leading-relaxed text-text-muted">
          If you choose to publish a study pack to the Public Library, you confirm that you
          authored the material or hold permission to share it, that it contains no personal
          information of other people, and that it is licensed under your selected open
          license (CC BY-NC-SA 4.0 by default). Never publish copyrighted textbooks,
          commercial test banks, or third-party papers without permission.
        </p>
        <h2 className="pt-2 text-base font-semibold">Copyright &amp; Takedown Policy</h2>
        <p className="text-sm leading-relaxed text-text-muted">
          Rights holders can request prompt removal using the &quot;Report copyright
          infringement&quot; form on any library pack page or by emailing{" "}
          <span className="font-medium text-text">copyright@padhado.app</span> (or{" "}
          <span className="font-medium text-text">support@padhado.app</span>) with the
          pack link, identification of the copyrighted work, contact details, and a
          good-faith ownership statement. Packs reported by multiple students are hidden
          automatically pending moderator review, and verified takedown notices are
          processed promptly with repeat infringers blocked from publishing.
        </p>
        <p className="text-sm leading-relaxed text-text-muted">
          Lessons and quizzes are generated from study material with page references so
          you can always verify answers against your original notes.
        </p>
      </div>
    </main>
  );
}
