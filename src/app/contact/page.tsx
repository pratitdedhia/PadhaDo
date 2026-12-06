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
            <h2 className="text-base font-semibold">Grievance Officer</h2>
          </div>
          <p className="text-sm leading-relaxed text-text-muted">
            For complaints regarding personal data, account privacy, unsafe content, or
            moderation decisions, our Grievance Officer acknowledges requests within 48 hours
            and aims to resolve them within 15 days.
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
              <p className="text-xs">
                Direct email contact has not been published for this deployment yet. Signed-in
                users can report packs directly in the Public Library or export/delete account data
                in{" "}
                <Link href="/settings" className="text-accent underline underline-offset-2">
                  Settings
                </Link>
                .
              </p>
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
