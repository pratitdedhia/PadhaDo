"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  BookOpen,
  Copyright,
  Flag,
  Loader2,
  PlusCircle,
  ShieldAlert,
  Users,
} from "lucide-react";
import { useAuth } from "@/components/auth/AuthProvider";
import { PageSkeleton } from "@/components/ui/PageSkeleton";
import { AppShell } from "@/components/navigation/AppShell";
import { VerifiedEmailBanner } from "@/components/auth/VerifiedEmailBanner";
import { ActionErrorBanner } from "@/components/ui/ActionErrorBanner";
import { getSiteLegalConfig } from "@/lib/site-config";
import {
  getCatchErrorMessage,
  getResponseErrorMessage,
} from "@/lib/client/api-error";
import type { PublicPackDto } from "@/lib/library/allowlist";
import { REPORT_REASONS } from "@/lib/validation/library";

interface TopicPreview {
  id: string;
  title: string;
  level: string;
}

const REASON_LABELS: Record<(typeof REPORT_REASONS)[number], string> = {
  copyright: "Copyrighted textbook or unpermitted paper",
  personal_info: "Contains someone's personal information",
  inappropriate: "Inappropriate or offensive content",
  spam: "Spam or repeated junk text",
  wrong_content: "Wrong subject or misleading notes",
};

export function LibraryPackDetailClient({ packId }: { packId: string }) {
  const router = useRouter();
  const { user, loading: authLoading, configured, emailVerified, authedFetch } = useAuth();

  const [loading, setLoading] = useState(false);
  const [pack, setPack] = useState<PublicPackDto | null>(null);
  const [sampleTopics, setSampleTopics] = useState<TopicPreview[]>([]);
  const [linkedSubjectId, setLinkedSubjectId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  const [importing, setImporting] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState<(typeof REPORT_REASONS)[number]>("wrong_content");
  const [reportNote, setReportNote] = useState("");
  const [submittingReport, setSubmittingReport] = useState(false);

  const [copyrightOpen, setCopyrightOpen] = useState(false);
  const [claimantName, setClaimantName] = useState("");
  const [claimantEmail, setClaimantEmail] = useState("");
  const [workTitle, setWorkTitle] = useState("");
  const [ownershipStatement, setOwnershipStatement] = useState("");
  const [submittingCopyright, setSubmittingCopyright] = useState(false);

  useEffect(() => {
    if (!configured) {
      router.replace("/login");
      return;
    }
    if (authLoading) return;
    if (!user) {
      router.replace(`/login?next=${encodeURIComponent(`/library/${packId}`)}`);
      return;
    }
    if (!emailVerified) return;

    let active = true;
    async function load() {
      setLoading(true);
      setError(null);
      try {
        const res = await authedFetch(`/api/library/${packId}`);
        if (!active) return;
        if (!res.ok) {
          setError(
            await getResponseErrorMessage(res, "Could not load this study pack.")
          );
          return;
        }
        const json = await res.json();
        setPack(json.pack ?? null);
        setSampleTopics(json.sampleTopics ?? []);
        setLinkedSubjectId(json.linkedSubjectId ?? null);
      } catch (err) {
        if (active) setError(getCatchErrorMessage(err, "loading this study pack"));
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [authLoading, authedFetch, configured, emailVerified, packId, router, user, reloadTick]);

  async function handleImport() {
    setImporting(true);
    setError(null);
    try {
      const res = await authedFetch(`/api/library/${packId}/import`, {
        method: "POST",
      });
      if (!res.ok) {
        setError(
          await getResponseErrorMessage(res, "Could not add this pack to your dashboard.")
        );
        return;
      }
      const json = await res.json();
      router.push(`/subjects/${json.subjectId}`);
    } catch (err) {
      setError(getCatchErrorMessage(err, "adding this pack"));
    } finally {
      setImporting(false);
    }
  }

  async function handleReportSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmittingReport(true);
    setError(null);
    setInfoMsg(null);
    try {
      const res = await authedFetch(`/api/library/${packId}/report`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: reportReason, note: reportNote }),
      });
      if (!res.ok) {
        setError(await getResponseErrorMessage(res, "Could not submit report."));
        return;
      }
      const json = await res.json();
      setInfoMsg(json.message || "Report submitted.");
      setReportOpen(false);
      setReportNote("");
    } catch (err) {
      setError(getCatchErrorMessage(err, "submitting report"));
    } finally {
      setSubmittingReport(false);
    }
  }

  async function handleCopyrightSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmittingCopyright(true);
    setError(null);
    setInfoMsg(null);
    try {
      const res = await authedFetch("/api/library/copyright-report", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          packId,
          claimantName,
          claimantEmail,
          workTitle,
          ownershipStatement,
        }),
      });
      if (!res.ok) {
        setError(await getResponseErrorMessage(res, "Could not send copyright notice."));
        return;
      }
      const json = await res.json();
      setInfoMsg(json.message || "Copyright takedown notice received.");
      setCopyrightOpen(false);
      setOwnershipStatement("");
    } catch (err) {
      setError(getCatchErrorMessage(err, "sending copyright notice"));
    } finally {
      setSubmittingCopyright(false);
    }
  }

  if (authLoading || loading || !user) return <PageSkeleton />;

  return (
    <AppShell
      title={pack?.title || "Study Pack"}
      subtitle={pack ? `${pack.subjectName} • ${pack.branch} • ${pack.semester}` : "Public Library"}
      backHref="/library"
      backLabel="Back to library"
    >
      <div className="space-y-4">
        <VerifiedEmailBanner actionLabel="publishing and the Public Library" />

        <ActionErrorBanner
          error={error}
          onRetry={() => {
            setError(null);
            setReloadTick((n) => n + 1);
          }}
        />

        {infoMsg && (
          <div
            role="status"
            className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-800 dark:text-emerald-300"
          >
            {infoMsg}
          </div>
        )}

        {pack && (
          <>
            <section className="rounded-2xl border border-border bg-surface p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="rounded-full bg-accent/15 px-3 py-1 text-xs font-semibold text-accent">
                  License: {pack.license}
                </span>
                <span className="text-xs text-text-muted">Version {pack.version}</span>
              </div>

              <p className="text-sm leading-relaxed text-text">{pack.description}</p>

              <div className="grid grid-cols-2 gap-2.5 rounded-2xl border border-border bg-bg p-3 text-xs sm:grid-cols-4">
                <div>
                  <p className="text-text-muted">Topics</p>
                  <p className="text-sm font-bold text-text">{pack.topicCount}</p>
                </div>
                <div>
                  <p className="text-text-muted">PYQs</p>
                  <p className="text-sm font-bold text-text">{pack.questionCount}</p>
                </div>
                <div>
                  <p className="text-text-muted">Note sections</p>
                  <p className="text-sm font-bold text-text">
                    {pack.includeNoteText ? pack.chunkCount : "Lessons only"}
                  </p>
                </div>
                <div>
                  <p className="text-text-muted">Students using it</p>
                  <p className="inline-flex items-center gap-1 text-sm font-bold text-text">
                    <Users className="h-3.5 w-3.5 text-accent" />
                    {pack.usersCount}
                  </p>
                </div>
              </div>

              {pack.authorName && (
                <p className="text-xs text-text-muted">Shared by {pack.authorName}</p>
              )}

              <div className="flex flex-wrap gap-2 pt-1">
                {linkedSubjectId ? (
                  <Link
                    href={`/subjects/${linkedSubjectId}`}
                    className="inline-flex min-h-[46px] flex-1 items-center justify-center gap-2 rounded-xl bg-accent px-4 text-sm font-semibold text-accent-fg"
                  >
                    Open in my dashboard
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                ) : (
                  <button
                    type="button"
                    disabled={importing || !emailVerified}
                    onClick={handleImport}
                    className="inline-flex min-h-[46px] flex-1 items-center justify-center gap-2 rounded-xl bg-accent px-4 text-sm font-semibold text-accent-fg disabled:opacity-50"
                  >
                    {importing ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <PlusCircle className="h-4 w-4" />
                    )}
                    {importing ? "Adding..." : "Add to my dashboard"}
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setReportOpen((v) => !v);
                    setCopyrightOpen(false);
                  }}
                  className="inline-flex min-h-[46px] items-center justify-center gap-1.5 rounded-xl border border-border bg-surface-elevated px-3.5 text-xs font-semibold text-text-muted hover:text-text"
                >
                  <Flag className="h-4 w-4" />
                  Report
                </button>
              </div>
            </section>

            {reportOpen && (
              <form
                onSubmit={handleReportSubmit}
                className="rounded-2xl border border-border bg-surface p-4 space-y-3"
              >
                <div className="flex items-center gap-2 text-sm font-semibold">
                  <ShieldAlert className="h-4 w-4 text-amber-400" />
                  <span>Report this pack</span>
                </div>
                <select
                  value={reportReason}
                  onChange={(e) =>
                    setReportReason(e.target.value as (typeof REPORT_REASONS)[number])
                  }
                  className="min-h-[42px] w-full rounded-xl border border-border bg-bg px-3 text-xs text-text"
                >
                  {REPORT_REASONS.map((r) => (
                    <option key={r} value={r}>
                      {REASON_LABELS[r]}
                    </option>
                  ))}
                </select>
                <textarea
                  rows={2}
                  maxLength={600}
                  value={reportNote}
                  onChange={(e) => setReportNote(e.target.value)}
                  placeholder="Optional details for reviewers..."
                  className="w-full rounded-xl border border-border bg-bg p-3 text-xs text-text"
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setReportOpen(false)}
                    className="min-h-[38px] rounded-xl border border-border px-3 text-xs"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={submittingReport}
                    className="min-h-[38px] rounded-xl bg-amber-500 px-4 text-xs font-semibold text-black disabled:opacity-50"
                  >
                    {submittingReport ? "Submitting..." : "Submit report"}
                  </button>
                </div>
              </form>
            )}

            <section className="rounded-2xl border border-border bg-surface p-4 space-y-2.5">
              <div className="flex items-center gap-2">
                <BookOpen className="h-4 w-4 text-accent" />
                <h2 className="text-sm font-semibold">Topics preview</h2>
              </div>
              {sampleTopics.length === 0 ? (
                <p className="text-xs text-text-muted">No preview topics listed.</p>
              ) : (
                <ul className="space-y-1.5 text-xs text-text-muted">
                  {sampleTopics.map((t) => (
                    <li
                      key={t.id}
                      className={
                        t.level === "unit"
                          ? "pt-1 font-semibold text-text"
                          : t.level === "chapter"
                            ? "pl-3 font-medium text-text/90"
                            : "pl-6"
                      }
                    >
                      {t.title}
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="rounded-2xl border border-border bg-surface p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs text-text-muted">
                  <Copyright className="h-4 w-4 text-text-muted" />
                  <span>Are you the copyright holder?</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setCopyrightOpen((v) => !v);
                    setReportOpen(false);
                  }}
                  className="text-xs font-semibold text-accent underline"
                >
                  Report copyright infringement
                </button>
              </div>

              {copyrightOpen && (
                <form onSubmit={handleCopyrightSubmit} className="space-y-2.5 pt-2">
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <input
                      type="text"
                      required
                      value={claimantName}
                      onChange={(e) => setClaimantName(e.target.value)}
                      placeholder="Your full name"
                      className="min-h-[40px] rounded-xl border border-border bg-bg px-3 text-xs text-text"
                    />
                    <input
                      type="email"
                      required
                      value={claimantEmail}
                      onChange={(e) => setClaimantEmail(e.target.value)}
                      placeholder="Contact email"
                      className="min-h-[40px] rounded-xl border border-border bg-bg px-3 text-xs text-text"
                    />
                  </div>
                  <input
                    type="text"
                    value={workTitle}
                    onChange={(e) => setWorkTitle(e.target.value)}
                    placeholder="Title of original copyrighted work"
                    className="min-h-[40px] w-full rounded-xl border border-border bg-bg px-3 text-xs text-text"
                  />
                  <textarea
                    rows={3}
                    required
                    minLength={15}
                    value={ownershipStatement}
                    onChange={(e) => setOwnershipStatement(e.target.value)}
                    placeholder="Identify the copyrighted material and confirm you are the owner or authorized representative."
                    className="w-full rounded-xl border border-border bg-bg p-3 text-xs text-text"
                  />
                  <div className="flex items-center justify-between gap-2 text-[11px] text-text-muted">
                    {getSiteLegalConfig().copyrightEmail ? (
                      <span>
                        Or email{" "}
                        <a
                          href={`mailto:${getSiteLegalConfig().copyrightEmail}`}
                          className="underline hover:text-text"
                        >
                          {getSiteLegalConfig().copyrightEmail}
                        </a>
                      </span>
                    ) : (
                      <Link href="/terms#copyright" className="underline hover:text-text">
                        Read takedown process
                      </Link>
                    )}
                    <button
                      type="submit"
                      disabled={submittingCopyright}
                      className="min-h-[38px] rounded-xl bg-accent px-4 text-xs font-semibold text-accent-fg disabled:opacity-50"
                    >
                      {submittingCopyright ? "Sending..." : "Submit notice"}
                    </button>
                  </div>
                </form>
              )}
            </section>
          </>
        )}
      </div>
    </AppShell>
  );
}
