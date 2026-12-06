import Link from "next/link";
import { ArrowLeft, Mail } from "lucide-react";

export default function ContactPage() {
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
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent/15 text-accent">
            <Mail className="h-5 w-5" />
          </div>
          <h1 className="text-2xl font-bold tracking-tight">Contact</h1>
        </div>
        <p className="text-sm leading-relaxed text-text-muted">
          Have feedback, spotted an issue, or want to suggest a feature for PadhaDo?
          Sign in and use the mistake report button inside any lesson, or reach out at{" "}
          <span className="font-medium text-text">support@padhado.app</span>.
        </p>
      </div>
    </main>
  );
}
