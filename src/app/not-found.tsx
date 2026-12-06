import Link from "next/link";
import { ArrowLeft, BookOpen } from "lucide-react";

export default function NotFoundPage() {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col items-center justify-center px-5 py-10 text-center">
      <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-accent/15 text-accent">
        <BookOpen className="h-7 w-7" />
      </div>
      <h1 className="text-2xl font-bold tracking-tight">Page not found</h1>
      <p className="mt-2 text-sm text-text-muted">
        We couldn&apos;t find the page you were looking for. It may have moved or been
        removed.
      </p>
      <Link
        href="/"
        className="mt-6 inline-flex min-h-[48px] items-center justify-center gap-2 rounded-2xl bg-accent px-6 text-sm font-semibold text-accent-fg"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to home
      </Link>
    </main>
  );
}
