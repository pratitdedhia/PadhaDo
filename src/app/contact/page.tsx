import Link from "next/link";
import { ArrowLeft, Mail, ShieldAlert, Scale } from "lucide-react";
import { getSiteLegalConfig } from "@/lib/site-config";

export default function ContactPage() {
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

      <div className="mt-6 space-y-6 rounded-3xl border border-border bg-surface p-6">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent/15 text-accent">
            <Mail className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Contact &amp; Grievance Redressal</h1>
            <p className="text-xs text-text-muted">Operator: {config.operatorName}</p>
          </div>
        </div>

        <section className="space-y-2">
          <h2 className="text-base font-semibold">General Support &amp; Lesson Feedback</h2>
          <p className="text-sm leading-relaxed text-text-muted">
            Spotted an inaccuracy in a generated lesson or quiz? Sign in and tap{" "}
            <span className="font-medium text-text">Report mistake</span> inside any lesson
            card for one-tap review and regeneration.
          </p>
          {config.contactEmail && (
            <p className="text-sm text-text-muted">
              Support email:{" "}
              <a
                href={`mailto:${config.contactEmail}`}
                className="font-medium text-accent underline underline-offset-2"
              >
                {config.contactEmail}
              </a>
            </p>
          )}
        </section>

        <section className="space-y-2 border-t border-border pt-4">
          <div className="flex items-center gap-2">
            <Scale className="h-4 w-4 text-accent" />
            <h2 className="text-base font-semibold">Copyright &amp; Content Takedowns</h2>
          </div>
          <p className="text-sm leading-relaxed text-text-muted">
            To request removal of copyrighted or improper Public Library material, use the{" "}
            <span className="font-medium text-text">Report copyright infringement</span> form on
            that pack&apos;s page or follow our{" "}
            <Link href="/terms#copyright" className="font-medium text-accent underline underline-offset-2">
              Copyright &amp; Takedown Process
            </Link>
            .
          </p>
          {config.copyrightEmail && (
            <p className="text-sm text-text-muted">
              Copyright / DMCA notices:{" "}
              <a
                href={`mailto:${config.copyrightEmail}`}
                className="font-medium text-accent underline underline-offset-2"
              >
                {config.copyrightEmail}
              </a>
            </p>
          )}
        </section>

        <section className="space-y-2 border-t border-border pt-4">
          <div className="flex items-center gap-2">
            <ShieldAlert className="h-4 w-4 text-accent" />
            <h2 className="text-base font-semibold">Grievance Officer &amp; Security Reports</h2>
          </div>
          <p className="text-sm leading-relaxed text-text-muted">
            {config.contactSlaConfirmed
              ? "For complaints regarding personal data, account privacy, unsafe content, security issues, or moderation decisions, our monitored Grievance Officer inbox acknowledges requests within 48 hours and aims to resolve them within 15 days."
              : "For privacy, security, unsafe content, or moderation complaints, check the configured operator contact below or use our in-app moderation and account tools."}
          </p>
          <div className="rounded-2xl border border-border bg-bg p-3.5 text-sm text-text-muted space-y-1">
            <p>
              <span className="font-medium text-text">Designated Role:</span>{" "}
              {config.grievanceOfficerName ?? "Grievance Officer"} ({config.operatorName})
            </p>
            {config.grievanceEmail ? (
              <p>
                <span className="font-medium text-text">Grievance email:</span>{" "}
                <a
                  href={`mailto:${config.grievanceEmail}`}
                  className="font-medium text-accent underline underline-offset-2"
                >
                  {config.grievanceEmail}
                </a>
              </p>
            ) : (
              <div className="space-y-3 text-xs leading-relaxed">
                <p className="text-text-muted">
                  Direct operator email contact has not been configured for this
                  deployment yet. While an inbox address is being added, use these
                  built-in support and moderation tools:
                </p>
                <ul className="space-y-2 text-text">
                  <li>
                    <span className="font-semibold">Lesson mistakes &amp; feedback:</span>{" "}
                    Open any subject from{" "}
                    <Link
                      href="/dashboard"
                      className="text-accent underline underline-offset-2"
                    >
                      Dashboard
                    </Link>{" "}
                    and use <span className="font-medium">Report mistake</span> on the
                    lesson card.
                  </li>
                  <li>
                    <span className="font-semibold">
                      Public Library &amp; copyright reports:
                    </span>{" "}
                    Open a shared pack in{" "}
                    <Link
                      href="/library"
                      className="text-accent underline underline-offset-2"
                    >
                      Public Library
                    </Link>{" "}
                    to submit a moderation or copyright report, or review takedown
                    steps on the{" "}
                    <Link
                      href="/terms#copyright"
                      className="text-accent underline underline-offset-2"
                    >
                      Terms page
                    </Link>
                    .
                  </li>
                  <li>
                    <span className="font-semibold">Privacy, export &amp; deletion:</span>{" "}
                    Export your notes or delete your account anytime in{" "}
                    <Link
                      href="/settings"
                      className="text-accent underline underline-offset-2"
                    >
                      Settings
                    </Link>
                    .
                  </li>
                </ul>
              </div>
            )}
            {config.grievanceAddress && (
              <p>
                <span className="font-medium text-text">Postal address:</span>{" "}
                {config.grievanceAddress}
              </p>
            )}
          </div>
        </section>
      </div>
    </main>
  );
}
