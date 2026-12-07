import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { getSiteLegalConfig } from "@/lib/site-config";

export default function TermsPage() {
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
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Terms of Use</h1>
          <p className="mt-1 text-xs text-text-muted">
            Last updated: {config.legalLastUpdated} • Service operated by {config.operatorName}
          </p>
        </div>

        <section className="space-y-2">
          <h2 className="text-base font-semibold">1. Eligibility, Personal Study Use &amp; Uploads</h2>
          <p className="text-sm leading-relaxed text-text-muted">
            PadhaDo is intended for college and adult learners aged 18 or older. Upload
            only notes, slides, and question papers that you created or have the right to
            use for personal study. Do not upload unlawful material or someone else&apos;s
            private personal information. When you process files or generate lessons,
            extracted text excerpts and scanned page images are sent to Google Gemini to
            create your syllabus and study cards.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-base font-semibold">2. Public Library Publishing Rules</h2>
          <p className="text-sm leading-relaxed text-text-muted">
            Publishing to the Public Library is strictly opt-in. When you publish a study pack,
            you represent and warrant that: (a) you authored the material or hold explicit
            permission to share it publicly; (b) you have reviewed and removed or redacted any
            personal details (emails, phone numbers, or roll/enrollment numbers) of yourself or
            other students; and (c) you agree to license the snapshot under your chosen open
            license (CC BY-NC-SA 4.0 by default). Never publish scanned commercial textbooks,
            paid coaching material, answer keys you do not own, or restricted exam papers.
          </p>
        </section>

        <section id="copyright" className="space-y-2.5 border-t border-border pt-4">
          <h2 className="text-base font-semibold">3. Copyright &amp; Takedown Process</h2>
          <p className="text-sm leading-relaxed text-text-muted">
            {config.operatorName} respects intellectual property rights and responds promptly to
            copyright complaints:
          </p>
          <ol className="list-decimal space-y-1.5 pl-5 text-sm leading-relaxed text-text-muted">
            <li>
              <span className="font-medium text-text">Submit a notice:</span> Use the{" "}
              <span className="font-medium text-text">Report copyright infringement</span> form on
              the pack&apos;s detail page
              {config.copyrightEmail ? (
                <>
                  {" "}
                  or email{" "}
                  <a
                    href={`mailto:${config.copyrightEmail}`}
                    className="font-medium text-accent underline underline-offset-2"
                  >
                    {config.copyrightEmail}
                  </a>
                </>
              ) : null}
              . Include the pack link or title, clear identification of the copyrighted work, your
              contact information, and a good-faith statement that the use is unauthorized and
              that your notice is accurate.
            </li>
            <li>
              <span className="font-medium text-text">Review &amp; removal:</span>{" "}
              {config.contactSlaConfirmed
                ? "Complete notices are reviewed promptly (typically within 24–72 hours)."
                : "Verified reports submitted via the pack page (and monitored email once configured) are reviewed by moderators."}{" "}
              Verified infringing packs are taken down from the Public Library and all
              linked dashboards, while students keep only their private study progress records.
            </li>
            <li>
              <span className="font-medium text-text">Counter-notice:</span> If your pack was
              removed in error, submit a written explanation with proof of authorship or sharing
              permission via the{" "}
              <Link href="/contact" className="font-medium text-accent underline underline-offset-2">
                Contact &amp; Grievance page
              </Link>
              .
            </li>
            <li>
              <span className="font-medium text-text">Repeat infringers:</span> Accounts that
              repeatedly or willfully publish infringing content are permanently blocked from
              publishing.
            </li>
          </ol>
        </section>

        <section className="space-y-2 border-t border-border pt-4">
          <h2 className="text-base font-semibold">4. AI-Generated Content Disclaimer</h2>
          <p className="text-sm leading-relaxed text-text-muted">
            Lessons and quizzes are generated with source page references so you can verify
            explanations against your own notes. Always verify critical formulas, definitions, and
            exam rules against official course material.
          </p>
        </section>

        <section className="space-y-2 border-t border-border pt-4">
          <h2 className="text-base font-semibold">5. Grievance Redressal &amp; Contact</h2>
          <p className="text-sm leading-relaxed text-text-muted">
            Questions, moderation appeals, and legal grievances are handled via{" "}
            <Link href="/contact" className="font-medium text-accent underline underline-offset-2">
              Contact &amp; Grievance Redressal
            </Link>
            {config.grievanceEmail ? (
              <>
                {" "}
                ({config.grievanceOfficerName ?? "Grievance Officer"}:{" "}
                <a
                  href={`mailto:${config.grievanceEmail}`}
                  className="font-medium text-accent underline underline-offset-2"
                >
                  {config.grievanceEmail}
                </a>
                )
              </>
            ) : null}
            .
          </p>
        </section>
      </div>
    </main>
  );
}
