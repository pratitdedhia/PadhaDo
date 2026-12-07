"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Bookmark,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  Clock,
  FileCheck2,
  Flame,
  Heart,
  Lock,
  Menu,
  MoonStar,
  Repeat,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  X,
} from "lucide-react";
import { useAuth } from "@/components/auth/AuthProvider";
import { InteractiveSampleDemo } from "@/components/landing/InteractiveSampleDemo";
import { ThemeToggle } from "@/components/ui/ThemeToggle";
import {
  DAILY_CAPS,
  MAX_FILES_PER_SUBJECT,
  MAX_FILE_SIZE_MB,
  UNVERIFIED_DAILY_CAPS,
} from "@/lib/limits/study-limits";

const HOW_IT_WORKS = [
  {
    step: "1",
    title: "Upload notes and PYQs",
    desc: "Add your class PDFs, slides, Word docs, or photos of past-year papers.",
  },
  {
    step: "2",
    title: "We find the most important topics",
    desc: "Past questions are matched to your syllabus so you see what repeats most.",
  },
  {
    step: "3",
    title: "Swipe through short lessons",
    desc: "Learn one clear concept at a time in fast 60-second cards built for your phone.",
  },
  {
    step: "4",
    title: "Quiz yourself and revise weak spots",
    desc: "Quick check-ins bring tricky topics back before exam day.",
  },
];

const FEATURES = [
  {
    icon: TrendingUp,
    title: "PYQ analysis with topic ranking",
    desc: "Spot the highest-scoring chapters at a glance based on frequency, marks, and recent papers.",
  },
  {
    icon: Sparkles,
    title: "Reel-style lessons",
    desc: "Swipe up and down through crisp cards instead of scrolling endless 100-page PDFs.",
  },
  {
    icon: FileCheck2,
    title: "Answers only from your material",
    desc: "Every card sticks to your uploaded notes and shows the exact file and page number.",
  },
  {
    icon: Repeat,
    title: "Quizzes and spaced revision",
    desc: "Short 3 to 5 question quizzes keep weak topics coming back until they stick.",
  },
  {
    icon: MoonStar,
    title: "Night-Before-Exam mode",
    desc: "Tell us how many hours you have left and get a focused priority playlist.",
  },
  {
    icon: Lock,
    title: "Private by default",
    desc: "Your notes and papers stay private in your account unless you choose to publish a pack to the Public Library.",
  },
];

const FAQS = [
  {
    q: "Is it free?",
    a: "Yes. You can create a free account, organise your subjects, upload notes and past-year papers, and study on your phone.",
  },
  {
    q: "What files can I upload?",
    a: `You can upload PDFs, Word documents (DOCX), PowerPoint slides (PPTX), and clear photos or scans (PNG, JPG, WEBP) up to ${MAX_FILE_SIZE_MB} MB each.`,
  },
  {
    q: "Which AI does PadhaDo use?",
    a: "PadhaDo uses Google Gemini to extract scanned page text, build syllabus topic maps, and generate short lessons and practice quizzes. Only extracted study text, prompts, and images of scanned pages are sent to Google Gemini. When PadhaDo is deployed on Google's Paid Services tier, Google does not use your prompts or uploads to train its models; PadhaDo is intended for college/adult learners aged 18+.",
  },
  {
    q: "How much can I upload?",
    a: `You can keep up to ${MAX_FILES_PER_SUBJECT} files per subject (up to ${MAX_FILE_SIZE_MB} MB each). Verified accounts get ${DAILY_CAPS.uploadsCount} file uploads, ${DAILY_CAPS.ocrPages} scanned pages, ${DAILY_CAPS.lessonGenerations} AI lessons/quizzes, and ${DAILY_CAPS.publishesCount} Public Library publishes per day (new unverified accounts start at half: ${UNVERIFIED_DAILY_CAPS.uploadsCount} uploads, ${UNVERIFIED_DAILY_CAPS.ocrPages} scanned pages, and ${UNVERIFIED_DAILY_CAPS.lessonGenerations} AI lessons/quizzes daily). Daily allowances reset automatically at midnight UTC (00:00 UTC).`,
  },
  {
    q: "Storage & limits — are my original files kept on servers?",
    a: "Original PDFs, slides, Word docs, and photos are not stored on our servers — only the extracted study text needed to build your lessons and quizzes is saved privately in your account. If you ever reach a daily free limit, PadhaDo shows a gentle notice explaining when it resets tomorrow instead of failing unexpectedly.",
  },
  {
    q: "Is my material private?",
    a: "Yes. Everything you upload stays private unless you explicitly choose to publish a study pack to the Public Library. Nothing is ever used to train AI models.",
  },
  {
    q: "Is it accurate?",
    a: "Every lesson and quiz answer is written strictly from your uploaded material and includes a page reference. If your notes do not cover something, PadhaDo tells you plainly instead of guessing.",
  },
  {
    q: "Does it work on my phone?",
    a: "Yes. PadhaDo is built mobile-first so you can swipe, listen, and revise with one hand on any phone.",
  },
  {
    q: "Which subjects does it work for?",
    a: "Any college or university subject—whether that is DBMS, Operating Systems, Engineering Maths, Economics, Biology, or Law.",
  },
];

export function LandingPageClient() {
  const { user, loading } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const menuBtnRef = useRef<HTMLButtonElement | null>(null);
  const isSignedIn = !loading && Boolean(user);

  useEffect(() => {
    if (!menuOpen) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setMenuOpen(false);
        requestAnimationFrame(() => menuBtnRef.current?.focus());
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [menuOpen]);

  return (
    <div className="min-h-dvh bg-bg text-text flex flex-col">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-xl focus:bg-accent focus:px-4 focus:py-2.5 focus:text-sm focus:font-semibold focus:text-accent-fg"
      >
        Skip to main content
      </a>
      {/* Sticky Top Navbar */}
      <header className="sticky top-0 z-30 border-b border-border bg-bg/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <Link
            href="/"
            className="flex min-h-[44px] items-center gap-2.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-accent text-accent-fg">
              <BookOpen className="h-5 w-5" />
            </div>
            <span className="text-lg font-bold tracking-tight">PadhaDo</span>
          </Link>

          {/* Desktop Center Links */}
          <nav aria-label="Primary navigation" className="hidden items-center gap-6 md:flex">
            <a
              href="#sample-demo"
              className="text-sm font-medium text-text-muted hover:text-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              Sample demo
            </a>
            <a
              href="#how-it-works"
              className="text-sm font-medium text-text-muted hover:text-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              How it works
            </a>
            <a
              href="#features"
              className="text-sm font-medium text-text-muted hover:text-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              Features
            </a>
            <a
              href="#faq"
              className="text-sm font-medium text-text-muted hover:text-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              FAQ
            </a>
          </nav>

          {/* Right Actions */}
          <div className="flex items-center gap-2">
            <ThemeToggle />

            {isSignedIn ? (
              <Link
                href="/dashboard"
                className="inline-flex min-h-[44px] items-center justify-center rounded-xl bg-accent px-4 text-sm font-semibold text-accent-fg hover:opacity-95"
              >
                Go to dashboard
              </Link>
            ) : (
              <>
                <Link
                  href="/login"
                  className="hidden min-h-[44px] items-center justify-center rounded-xl px-3 text-sm font-semibold text-text hover:bg-surface-elevated sm:inline-flex"
                >
                  Log in
                </Link>
                <Link
                  href="/register"
                  className="inline-flex min-h-[44px] shrink-0 items-center justify-center whitespace-nowrap rounded-xl bg-accent px-3 text-xs font-semibold text-accent-fg hover:opacity-95 sm:px-3.5 sm:text-sm"
                >
                  Sign up free
                </Link>
              </>
            )}

            <button
              ref={menuBtnRef}
              type="button"
              onClick={() => setMenuOpen((o) => !o)}
              aria-expanded={menuOpen}
              aria-controls="mobile-primary-drawer"
              aria-label={menuOpen ? "Close menu" : "Open menu"}
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-border bg-surface-elevated text-text md:hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              {menuOpen ? <X className="h-5 w-5" aria-hidden="true" /> : <Menu className="h-5 w-5" aria-hidden="true" />}
            </button>
          </div>
        </div>

        {/* Mobile Hamburger Drawer */}
        {menuOpen && (
          <nav
            id="mobile-primary-drawer"
            aria-label="Mobile navigation"
            className="border-t border-border bg-surface px-4 py-3 md:hidden"
          >
            <div className="flex flex-col gap-1">
              <a
                href="#sample-demo"
                onClick={() => setMenuOpen(false)}
                className="flex min-h-[44px] items-center rounded-xl px-3 text-sm font-medium text-text hover:bg-surface-elevated"
              >
                Sample demo
              </a>
              <a
                href="#how-it-works"
                onClick={() => setMenuOpen(false)}
                className="flex min-h-[44px] items-center rounded-xl px-3 text-sm font-medium text-text hover:bg-surface-elevated"
              >
                How it works
              </a>
              <a
                href="#features"
                onClick={() => setMenuOpen(false)}
                className="flex min-h-[44px] items-center rounded-xl px-3 text-sm font-medium text-text hover:bg-surface-elevated"
              >
                Features
              </a>
              <a
                href="#faq"
                onClick={() => setMenuOpen(false)}
                className="flex min-h-[44px] items-center rounded-xl px-3 text-sm font-medium text-text hover:bg-surface-elevated"
              >
                FAQ
              </a>
              {!isSignedIn && (
                <Link
                  href="/login"
                  onClick={() => setMenuOpen(false)}
                  className="flex min-h-[44px] items-center rounded-xl px-3 text-sm font-semibold text-accent hover:bg-surface-elevated sm:hidden"
                >
                  Log in
                </Link>
              )}
            </div>
          </nav>
        )}
      </header>

      <main id="main-content" tabIndex={-1} className="flex-1 focus:outline-none">
        {/* a) Hero */}
        <section className="mx-auto max-w-6xl px-4 pt-10 pb-14 sm:px-6 md:py-16">
          <div className="grid items-center gap-10 md:grid-cols-12">
            <div className="space-y-6 md:col-span-7">
              <h1 className="text-3xl font-bold leading-tight tracking-tight sm:text-4xl lg:text-5xl">
                Study smarter. Learn your syllabus in{" "}
                <span className="text-accent">60-second reels</span>.
              </h1>

              <p className="max-w-xl text-base leading-relaxed text-text-muted sm:text-lg">
                Upload your notes and past-year papers, see exactly which topics matter
                most, and learn them in short swipeable lessons.
              </p>

              <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                <Link
                  href={isSignedIn ? "/dashboard" : "/register"}
                  className="inline-flex min-h-[50px] items-center justify-center gap-2 rounded-2xl bg-accent px-6 text-base font-semibold text-accent-fg shadow-sm hover:opacity-95"
                >
                  {isSignedIn ? "Go to dashboard" : "Get started free"}
                  <ArrowRight className="h-5 w-5" />
                </Link>
                <a
                  href="#how-it-works"
                  className="inline-flex min-h-[50px] items-center justify-center rounded-2xl border border-border bg-surface px-6 text-base font-semibold text-text hover:bg-surface-elevated"
                >
                  See how it works
                </a>
              </div>
            </div>

            {/* Phone Mockup of Reel-Style Lesson Card */}
            <div className="mx-auto w-full max-w-[320px] md:col-span-5">
              <div
                aria-label="Preview of a PadhaDo swipeable lesson card"
                className="rounded-[30px] border border-border bg-surface p-4 shadow-xl"
              >
                {/* Top progress bar */}
                <div className="mb-3 flex items-center justify-between gap-3">
                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-elevated">
                    <div className="h-full w-2/3 rounded-full bg-accent" />
                  </div>
                  <span className="text-[11px] font-medium text-text-muted">
                    ~8 min left
                  </span>
                </div>

                <div className="flex items-center justify-between text-xs text-text-muted">
                  <span className="font-medium text-accent">DBMS • Unit 3</span>
                  <span className="rounded-full bg-accent/15 px-2.5 py-0.5 text-[11px] font-semibold text-accent">
                    High Priority
                  </span>
                </div>

                <h2 className="mt-3 text-lg font-bold leading-snug">
                  Boyce-Codd Normal Form (BCNF)
                </h2>

                <p className="mt-2.5 text-sm leading-relaxed text-text-muted">
                  A table is in BCNF if every determinant is a candidate key. Even when
                  it satisfies 3NF, overlapping candidate keys can still leak duplicate
                  facts—splitting into smaller tables fixes update anomalies for good.
                </p>

                <div className="mt-3 rounded-xl border border-border bg-bg p-3">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-text-muted">
                    Quick rule
                  </p>
                  <p className="mt-1 text-xs font-medium text-text">
                    For every functional dependency X → Y, X must be a superkey.
                  </p>
                </div>

                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-surface-elevated px-3 py-2 text-xs">
                  <span className="font-semibold text-text">PYQ: 2024 • 10 Marks</span>
                  <span className="text-text-muted">Unit3_Notes.pdf, p. 14</span>
                </div>

                {/* Visual Mockup Action Link -> Interactive Demo */}
                <div className="mt-4 flex items-center justify-between gap-2">
                  <a
                    href="#sample-demo"
                    className="inline-flex min-h-[44px] items-center rounded-xl border border-border bg-bg px-3 text-xs font-semibold text-text hover:border-accent/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                  >
                    Sample preview • Try interactive demo
                  </a>
                  <div className="flex items-center gap-1.5 text-text-muted">
                    <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-border bg-bg">
                      <Heart className="h-4 w-4 text-accent" />
                    </span>
                    <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-border bg-bg">
                      <Bookmark className="h-4 w-4" />
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* b) The Problem */}
        <section className="border-y border-border bg-surface/60">
          <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
            <h2 className="text-xl font-bold tracking-tight sm:text-2xl">
              Why exam prep feels overwhelming
            </h2>
            <div className="mt-6 grid gap-4 md:grid-cols-3">
              <div className="rounded-2xl border border-border bg-surface p-5">
                <p className="text-base font-semibold">Too much to study.</p>
                <p className="mt-1 text-sm text-text-muted">
                  Five units, hundreds of slides, and endless PDFs pile up right before exams.
                </p>
              </div>
              <div className="rounded-2xl border border-border bg-surface p-5">
                <p className="text-base font-semibold">No idea what&apos;s important.</p>
                <p className="mt-1 text-sm text-text-muted">
                  It&apos;s hard to tell which chapters repeat every year and which barely show up.
                </p>
              </div>
              <div className="rounded-2xl border border-border bg-surface p-5">
                <p className="text-base font-semibold">Long lectures lose attention.</p>
                <p className="mt-1 text-sm text-text-muted">
                  Two-hour videos are exhausting when you just need crisp revision on your phone.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Interactive Sample Product Demo (Static, No Sign-In Required) */}
        <InteractiveSampleDemo isSignedIn={isSignedIn} />

        {/* c) How It Works (4 Steps) */}
        <section id="how-it-works" className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
          <div className="max-w-2xl">
            <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">
              How it works
            </h2>
            <p className="mt-2 text-sm text-text-muted sm:text-base">
              Go from messy folders to focused revision in four quick steps.
            </p>
          </div>

          <ol className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {HOW_IT_WORKS.map((item) => (
              <li
                key={item.step}
                className="rounded-2xl border border-border bg-surface p-5"
              >
                <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-accent/15 text-sm font-bold text-accent">
                  {item.step}
                </span>
                <h3 className="mt-4 text-base font-semibold">{item.title}</h3>
                <p className="mt-1.5 text-sm text-text-muted">{item.desc}</p>
              </li>
            ))}
          </ol>
        </section>

        {/* d) Features (6 Cards) */}
        <section id="features" className="border-t border-border bg-surface/40">
          <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
            <div className="max-w-2xl">
              <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">
                Built for how you actually revise
              </h2>
              <p className="mt-2 text-sm text-text-muted sm:text-base">
                Every feature is designed to save time and keep you focused on marks.
              </p>
            </div>

            <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {FEATURES.map((feat) => {
                const Icon = feat.icon;
                return (
                  <div
                    key={feat.title}
                    className="rounded-2xl border border-border bg-surface p-5"
                  >
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent/15 text-accent">
                      <Icon className="h-5 w-5" />
                    </div>
                    <h3 className="mt-4 text-base font-semibold">{feat.title}</h3>
                    <p className="mt-1.5 text-sm leading-relaxed text-text-muted">
                      {feat.desc}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* e) Night-Before-Exam Highlight */}
        <section className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
          <div className="rounded-3xl border border-accent/35 bg-surface p-6 sm:p-10">
            <div className="grid items-center gap-6 md:grid-cols-12">
              <div className="space-y-3 md:col-span-7">
                <div className="inline-flex items-center gap-2 rounded-full bg-accent/15 px-3 py-1 text-xs font-semibold text-accent">
                  <Clock className="h-3.5 w-3.5" />
                  Night-Before-Exam mode
                </div>
                <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">
                  Only 6 hours left? Tell us, and we&apos;ll build your priority
                  playlist.
                </h2>
                <p className="text-sm leading-relaxed text-text-muted sm:text-base">
                  Enter the hours you have before your paper. PadhaDo packs the highest
                  scoring, most repeated topics into your time budget and clearly shows
                  what it left out.
                </p>
              </div>

              <div className="space-y-2.5 rounded-2xl border border-border bg-bg p-4 md:col-span-5">
                <div className="flex items-center justify-between text-xs font-semibold">
                  <span>6-Hour Priority Playlist</span>
                  <span className="text-accent">14 high-weightage topics</span>
                </div>
                <div className="flex items-center justify-between rounded-xl bg-surface p-3 text-xs">
                  <span className="font-medium">1. Normalisation &amp; BCNF</span>
                  <span className="text-text-muted">40 min • 22 marks</span>
                </div>
                <div className="flex items-center justify-between rounded-xl bg-surface p-3 text-xs">
                  <span className="font-medium">2. Deadlocks &amp; 2PL Locking</span>
                  <span className="text-text-muted">35 min • 18 marks</span>
                </div>
                <div className="flex items-center justify-between rounded-xl bg-surface p-3 text-xs">
                  <span className="font-medium">3. B+ Tree Indexing</span>
                  <span className="text-text-muted">30 min • 15 marks</span>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* f) Trust and Privacy */}
        <section className="border-y border-border bg-surface/60">
          <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
            <div className="flex flex-col gap-4 rounded-3xl border border-border bg-surface p-6 sm:flex-row sm:items-start sm:gap-5">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-accent/15 text-accent">
                <ShieldCheck className="h-6 w-6" />
              </div>
              <div className="space-y-2">
                <h2 className="text-xl font-bold tracking-tight">
                  Your notes stay yours
                </h2>
                <p className="text-sm leading-relaxed text-text-muted">
                  Everything you upload stays private to your account unless you choose to
                  publish a study pack to the Public Library. Publishing shares only a
                  curated snapshot of your topics, questions, and optional note text—never
                  your filenames, email, or scores.
                </p>
                <p className="text-sm leading-relaxed text-text-muted">
                  To turn your files into topic maps, lessons, and quizzes, extracted text
                  and scanned page images are sent securely to Google Gemini under its
                  configured Paid Services data-use tier (no model training on paid-tier
                  traffic). PadhaDo is built for college/adult learners aged 18+, and you
                  can export or permanently delete your data anytime.
                </p>
                <ul className="flex flex-wrap gap-4 pt-1 text-xs font-medium text-text">
                  <li className="inline-flex items-center gap-1.5">
                    <CheckCircle2 className="h-4 w-4 text-accent" />
                    Private by default
                  </li>
                  <li className="inline-flex items-center gap-1.5">
                    <CheckCircle2 className="h-4 w-4 text-accent" />
                    Source page shown on every card
                  </li>
                  <li className="inline-flex items-center gap-1.5">
                    <CheckCircle2 className="h-4 w-4 text-accent" />
                    Delete anytime
                  </li>
                </ul>
              </div>
            </div>
          </div>
        </section>

        {/* g) FAQ Accordion */}
        <section id="faq" className="mx-auto max-w-4xl px-4 py-14 sm:px-6">
          <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">
            Frequently asked questions
          </h2>

          <div className="mt-6 space-y-3">
            {FAQS.map((item, idx) => {
              const isOpen = openFaq === idx;
              return (
                <div
                  key={item.q}
                  className="rounded-2xl border border-border bg-surface"
                >
                  <button
                    type="button"
                    id={`faq-btn-${idx}`}
                    aria-expanded={isOpen}
                    aria-controls={`faq-panel-${idx}`}
                    onClick={() => setOpenFaq(isOpen ? null : idx)}
                    className="flex min-h-[52px] w-full items-center justify-between gap-4 px-5 py-3.5 text-left text-base font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                  >
                    <span>{item.q}</span>
                    <ChevronDown
                      className={`h-5 w-5 shrink-0 text-text-muted transition-transform ${
                        isOpen ? "rotate-180" : ""
                      }`}
                      aria-hidden="true"
                    />
                  </button>
                  {isOpen && (
                    <div
                      id={`faq-panel-${idx}`}
                      role="region"
                      aria-labelledby={`faq-btn-${idx}`}
                      className="border-t border-border px-5 py-4 text-sm leading-relaxed text-text-muted"
                    >
                      {item.a}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>

        {/* h) Final Call to Action */}
        <section className="mx-auto max-w-4xl px-4 pb-16 sm:px-6">
          <div className="rounded-3xl border border-border bg-surface p-8 text-center">
            <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-accent/15 text-accent">
              <Flame className="h-6 w-6" />
            </div>
            <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">
              Ready to revise smarter tonight?
            </h2>
            <p className="mx-auto mt-2 max-w-md text-sm text-text-muted sm:text-base">
              Upload your first notes and past-year paper in two minutes and start
              swiping.
            </p>
            <div className="mt-6 flex flex-col justify-center gap-3 sm:flex-row">
              <Link
                href={isSignedIn ? "/dashboard" : "/register"}
                className="inline-flex min-h-[50px] items-center justify-center gap-2 rounded-2xl bg-accent px-7 text-base font-semibold text-accent-fg hover:opacity-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                {isSignedIn ? "Go to dashboard" : "Sign up free"}
                <ArrowRight className="h-5 w-5" aria-hidden="true" />
              </Link>
              <Link
                href="/library"
                className="inline-flex min-h-[50px] items-center justify-center gap-2 rounded-2xl border border-border bg-surface px-6 text-sm font-semibold text-text hover:border-accent/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                Public Library {isSignedIn ? "" : "(requires sign-in)"}
              </Link>
            </div>
          </div>
        </section>
      </main>

      {/* Simple Footer */}
      <footer className="border-t border-border bg-surface/50">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 px-4 py-6 text-sm text-text-muted sm:flex-row sm:px-6">
          <div className="flex items-center gap-2 font-semibold text-text">
            <BookOpen className="h-4 w-4 text-accent" />
            <span>PadhaDo</span>
          </div>
          <div className="flex items-center gap-6">
            <Link href="/privacy" className="min-h-[44px] inline-flex items-center hover:text-text">
              Privacy
            </Link>
            <Link href="/terms" className="min-h-[44px] inline-flex items-center hover:text-text">
              Terms
            </Link>
            <Link href="/contact" className="min-h-[44px] inline-flex items-center hover:text-text">
              Contact
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
