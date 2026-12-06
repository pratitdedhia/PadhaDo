import Link from "next/link";
import { ArrowLeft, ShieldCheck } from "lucide-react";
import { getSiteLegalConfig } from "@/lib/site-config";

export default function PrivacyPage() {
  const config = getSiteLegalConfig();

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
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Privacy Policy</h1>
            <p className="text-xs text-text-muted">
              Last updated: {config.legalLastUpdated} • Operator: {config.operatorName}
            </p>
          </div>
        </div>

        <section className="space-y-2">
          <h2 className="text-base font-semibold">1. Private Study Workspace by Default</h2>
          <p className="text-sm leading-relaxed text-text-muted">
            Your uploaded notes, question papers, topic maps, and study progress belong to
            your account and remain strictly private unless you explicitly publish a study pack
            to the Public Library. {config.operatorName} never sells your data or trains AI
            models on your files.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-base font-semibold">2. What Public Library Sharing Includes</h2>
          <p className="text-sm leading-relaxed text-text-muted">
            When you opt in to publish a pack, only the pack title, description, license, topic
            hierarchy, past-year questions, lessons, and optional study text are copied into the
            public snapshot. Before publishing, PadhaDo scans content for personal details such
            as email addresses, phone numbers, and student roll or enrollment numbers. Your
            email, account ID, original filenames, quiz scores, and study streaks are never
            published.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-base font-semibold">3. AI Processing &amp; Storage</h2>
          <p className="text-sm leading-relaxed text-text-muted">
            When you upload material or generate lessons and quizzes, only the extracted study
            text needed for the request is sent to our AI provider solely to build your syllabus
            topics, grounded lessons, and practice quizzes. Offline lesson caches saved on your
            device are automatically cleared when you sign out or delete your account.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-base font-semibold">4. Export &amp; Permanent Deletion</h2>
          <p className="text-sm leading-relaxed text-text-muted">
            You can export a copy of your account study records, delete any individual subject,
            unpublish any shared pack, or permanently delete your entire account from{" "}
            <Link href="/settings" className="font-medium text-accent underline underline-offset-2">
              Settings
            </Link>{" "}
            at any time.
          </p>
        </section>

        <section className="space-y-2 border-t border-border pt-4">
          <h2 className="text-base font-semibold">5. Grievance Officer &amp; Privacy Contact</h2>
          <p className="text-sm leading-relaxed text-text-muted">
            If you have questions about how your data is handled, want correction or removal of
            personal information, or need to raise a privacy grievance, contact our{" "}
            {config.grievanceOfficerName ?? "Grievance Officer"} via{" "}
            <Link href="/contact" className="font-medium text-accent underline underline-offset-2">
              the Contact &amp; Grievance page
            </Link>
            {config.grievanceEmail ? (
              <>
                {" "}
                or at{" "}
                <a
                  href={`mailto:${config.grievanceEmail}`}
                  className="font-medium text-accent underline underline-offset-2"
                >
                  {config.grievanceEmail}
                </a>
              </>
            ) : null}
            . Valid grievances are acknowledged within 48 hours and resolved within 15 days.
          </p>
        </section>
      </div>
    </main>
  );
}
