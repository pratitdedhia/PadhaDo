"use client";

import Link from "next/link";
import { ArrowRight, BookOpen, Globe, ShieldCheck } from "lucide-react";
import { ThemeToggle } from "@/components/ui/ThemeToggle";

export function LibraryAuthGate({ nextPath = "/library" }: { nextPath?: string }) {
  const encodedNext = encodeURIComponent(nextPath);

  return (
    <div className="min-h-dvh bg-bg text-text flex flex-col">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-xl focus:bg-accent focus:px-4 focus:py-2.5 focus:text-sm focus:font-semibold focus:text-accent-fg"
      >
        Skip to main content
      </a>

      <header className="border-b border-border bg-bg/95 px-4 py-3">
        <div className="mx-auto flex max-w-2xl items-center justify-between gap-3">
          <Link
            href="/"
            className="flex min-h-[44px] items-center gap-2 font-bold tracking-tight focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-accent text-accent-fg">
              <BookOpen className="h-5 w-5" aria-hidden="true" />
            </span>
            <span>PadhaDo</span>
          </Link>
          <ThemeToggle />
        </div>
      </header>

      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto flex w-full max-w-xl flex-1 flex-col justify-center px-4 py-10 focus:outline-none"
      >
        <div className="rounded-3xl border border-border bg-surface p-6 sm:p-8 space-y-5">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-accent/15 text-accent">
            <Globe className="h-6 w-6" aria-hidden="true" />
          </div>

          <div className="space-y-2">
            <h1 className="text-2xl font-bold tracking-tight">
              Public Library requires sign-in
            </h1>
            <p className="text-sm leading-relaxed text-text-muted">
              PadhaDo&apos;s Public Library holds study packs voluntarily shared by students.
              To protect student contributors from automated scraping and spam, browsing or
              importing shared packs requires a free signed-in account with a verified
              email address.
            </p>
          </div>

          <div className="flex items-start gap-2.5 rounded-2xl border border-border bg-bg p-3.5 text-xs text-text-muted">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
            <p>
              Want to try a lesson before signing up? Our interactive static sample lesson
              and quiz work right away without an account.
            </p>
          </div>

          <div className="flex flex-col gap-2.5 sm:flex-row">
            <Link
              href={`/login?next=${encodedNext}`}
              className="inline-flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-2xl bg-accent px-5 text-sm font-semibold text-accent-fg hover:opacity-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              Sign in to browse
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
            <Link
              href={`/register?next=${encodedNext}`}
              className="inline-flex min-h-[48px] flex-1 items-center justify-center rounded-2xl border border-border bg-bg px-5 text-sm font-semibold text-text hover:border-accent/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              Create free account
            </Link>
          </div>

          <div className="pt-1 text-center">
            <Link
              href="/#sample-demo"
              className="inline-flex min-h-[44px] items-center justify-center text-xs font-semibold text-accent underline underline-offset-4"
            >
              Try interactive sample lesson without signing in
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}
