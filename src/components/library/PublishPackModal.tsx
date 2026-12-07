"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Globe,
  Loader2,
  Trash2,
  X,
} from "lucide-react";
import { useAuth } from "@/components/auth/AuthProvider";
import { VerifiedEmailBanner } from "@/components/auth/VerifiedEmailBanner";
import { ActionErrorBanner } from "@/components/ui/ActionErrorBanner";
import { useModalAccessibility } from "@/lib/client/use-modal-a11y";
import {
  getCatchErrorMessage,
  getResponseErrorMessage,
} from "@/lib/client/api-error";
import { LICENSE_OPTIONS } from "@/lib/validation/library";
import type { PiiScanSummary } from "@/lib/library/pii-scan";

interface PreviewPayload {
  subjectId: string;
  subjectName: string;
  topicCount: number;
  noteChunkCount: number;
  pyqCount: number;
  lessonCount: number;
  sampleTopicTitles: string[];
  piiFindings?: PiiScanSummary;
  piiFindingsWithoutNotes?: PiiScanSummary;
  existingPack: {
    id: string;
    title: string;
    description: string;
    subjectName: string;
    university: string;
    branch: string;
    semester: string;
    license: string;
    includeNoteText: boolean;
    authorName: string;
    version: number;
  } | null;
}

export function PublishPackModal({
  subjectId,
  subjectName,
  open,
  onClose,
  onPublished,
}: {
  subjectId: string;
  subjectName: string;
  open: boolean;
  onClose: () => void;
  onPublished: (packId: string | null) => void;
}) {
  const { authedFetch, emailVerified } = useAuth();
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [unpublishing, setUnpublishing] = useState(false);
  const [preview, setPreview] = useState<PreviewPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [previewTick, setPreviewTick] = useState(0);
  const dialogPanelRef = useRef<HTMLDivElement | null>(null);
  useModalAccessibility(open, dialogPanelRef, onClose);

  const [title, setTitle] = useState(`${subjectName} Complete Study Pack`);
  const [university, setUniversity] = useState("");
  const [branch, setBranch] = useState("");
  const [semester, setSemester] = useState("");
  const [packSubjectName, setPackSubjectName] = useState(subjectName);
  const [description, setDescription] = useState("");
  const [license, setLicense] = useState<(typeof LICENSE_OPTIONS)[number]>("CC-BY-NC-SA-4.0");
  const [includeNoteText, setIncludeNoteText] = useState(true);
  const [showAuthorName, setShowAuthorName] = useState(false);
  const [redactPii, setRedactPii] = useState(false);
  const [confirmOwnWork, setConfirmOwnWork] = useState(false);
  const [confirmNoPii, setConfirmNoPii] = useState(false);
  const [acceptTerms, setAcceptTerms] = useState(false);

  useEffect(() => {
    if (!open || !emailVerified) return;
    let active = true;
    async function loadPreview() {
      setLoading(true);
      setError(null);
      try {
        const res = await authedFetch(
          `/api/library/publish/preview?subjectId=${encodeURIComponent(subjectId)}`
        );
        if (!active) return;
        if (!res.ok) {
          setError(
            await getResponseErrorMessage(res, "Could not load publish preview.")
          );
          return;
        }
        const json = await res.json();
        const p: PreviewPayload = json.preview;
        setPreview(p);
        setRedactPii(false);
        if (p.existingPack) {
          setTitle(p.existingPack.title);
          setUniversity(p.existingPack.university);
          setBranch(p.existingPack.branch);
          setSemester(p.existingPack.semester);
          setPackSubjectName(p.existingPack.subjectName);
          setDescription(p.existingPack.description);
          setIncludeNoteText(p.existingPack.includeNoteText);
          setShowAuthorName(Boolean(p.existingPack.authorName));
          if (LICENSE_OPTIONS.includes(p.existingPack.license as (typeof LICENSE_OPTIONS)[number])) {
            setLicense(p.existingPack.license as (typeof LICENSE_OPTIONS)[number]);
          }
        }
      } catch (err) {
        if (active) setError(getCatchErrorMessage(err, "loading publish preview"));
      } finally {
        if (active) setLoading(false);
      }
    }
    void loadPreview();
    return () => {
      active = false;
    };
  }, [authedFetch, emailVerified, open, subjectId, previewTick]);

  if (!open) return null;

  async function handlePublish(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const res = await authedFetch("/api/library/publish", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          subjectId,
          title,
          university,
          branch,
          semester,
          subjectName: packSubjectName,
          description,
          license,
          includeNoteText,
          showAuthorName,
          redactPii,
          confirmOwnWork,
          confirmNoPii,
          acceptTerms,
        }),
      });
      if (!res.ok) {
        setError(await getResponseErrorMessage(res, "Could not publish this subject."));
        return;
      }
      const json = await res.json();
      onPublished(json.pack?.id ?? null);
      onClose();
    } catch (err) {
      setError(getCatchErrorMessage(err, "publishing this subject"));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleUnpublish() {
    if (!preview?.existingPack) return;
    if (!window.confirm("Remove this pack from the Public Library? Linked students will lose access to it.")) {
      return;
    }
    setUnpublishing(true);
    setError(null);
    try {
      const res = await authedFetch(
        `/api/library/${preview.existingPack.id}/unpublish`,
        { method: "POST" }
      );
      if (!res.ok) {
        setError(await getResponseErrorMessage(res, "Could not unpublish pack."));
        return;
      }
      onPublished(null);
      onClose();
    } catch (err) {
      setError(getCatchErrorMessage(err, "unpublishing pack"));
    } finally {
      setUnpublishing(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="publish-pack-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-0 sm:items-center sm:p-4"
    >
      <div
        ref={dialogPanelRef}
        tabIndex={-1}
        className="max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-t-3xl border border-border bg-surface p-5 sm:rounded-3xl space-y-4 focus:outline-none"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Globe className="h-5 w-5 text-accent" aria-hidden="true" />
            <h2 id="publish-pack-title" className="text-base font-bold">
              {preview?.existingPack
                ? `Update Library Pack (v${preview.existingPack.version})`
                : "Publish to Public Library"}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close publish dialog"
            className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-border text-text-muted hover:text-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <VerifiedEmailBanner actionLabel="publishing and the Public Library" />

        <div className="rounded-2xl border border-amber-500/40 bg-amber-500/15 p-3.5 text-xs text-amber-900 dark:bg-amber-500/10 dark:text-amber-200 flex items-start gap-2.5">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700 dark:text-amber-400" />
          <p className="leading-relaxed">
            Nothing is shared unless you publish. Never publish copyrighted textbooks, paid
            coaching handouts, or anyone else&apos;s papers or personal details.
          </p>
        </div>

        {loading && (
          <div className="flex items-center gap-2 text-xs text-text-muted py-4">
            <Loader2 className="h-4 w-4 animate-spin" />
            Loading what will be shared...
          </div>
        )}

        {preview && (
          <div className="rounded-2xl border border-border bg-surface-elevated p-3.5 space-y-2 text-xs">
            <p className="font-semibold text-text">Preview of public snapshot</p>
            <div className="grid grid-cols-2 gap-2 text-text-muted sm:grid-cols-4">
              <div>
                <span className="font-semibold text-text">{preview.topicCount}</span> topics
              </div>
              <div>
                <span className="font-semibold text-text">
                  {includeNoteText ? preview.noteChunkCount : 0}
                </span>{" "}
                note sections
              </div>
              <div>
                <span className="font-semibold text-text">{preview.pyqCount}</span> PYQs
              </div>
              <div>
                <span className="font-semibold text-text">{preview.lessonCount}</span> lessons
              </div>
            </div>
            {preview.sampleTopicTitles.length > 0 && (
              <p className="text-[11px] text-text-muted">
                Topics: {preview.sampleTopicTitles.slice(0, 5).join(" • ")}
                {preview.sampleTopicTitles.length > 5 ? " ..." : ""}
              </p>
            )}
            <p className="text-[11px] text-text-muted">
              Original filenames, your email, quiz scores, and personal streaks are never included.
            </p>
          </div>
        )}

        {(() => {
          const activePii = includeNoteText
            ? preview?.piiFindings
            : preview?.piiFindingsWithoutNotes;
          if (!activePii || activePii.totalMatches === 0) return null;
          return (
            <div className="rounded-2xl border border-rose-500/40 bg-rose-500/10 p-3.5 space-y-2 text-xs">
              <div className="flex items-start gap-2 text-rose-800 dark:text-rose-200">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <div>
                  <p className="font-semibold">
                    Personal details detected ({activePii.totalMatches}{" "}
                    {activePii.totalMatches === 1 ? "match" : "matches"})
                  </p>
                  <p className="mt-0.5 text-[11px] leading-relaxed">
                    Found{" "}
                    {[
                      activePii.counts.email > 0
                        ? `${activePii.counts.email} email(s)`
                        : null,
                      activePii.counts.phone > 0
                        ? `${activePii.counts.phone} phone number(s)`
                        : null,
                      activePii.counts.enrollment_id > 0
                        ? `${activePii.counts.enrollment_id} roll/enrollment ID(s)`
                        : null,
                    ]
                      .filter(Boolean)
                      .join(", ")}
                    . Remove them from your notes or auto-redact them before publishing.
                  </p>
                </div>
              </div>
              {activePii.samples.length > 0 && (
                <ul className="space-y-1 pl-6 text-[11px] text-rose-800/90 dark:text-rose-200/90">
                  {activePii.samples.slice(0, 5).map((sample, idx) => (
                    <li key={`${sample.category}_${idx}`}>
                      <span className="font-medium">{sample.location}:</span>{" "}
                      <code>{sample.masked}</code>
                    </li>
                  ))}
                </ul>
              )}
              <label className="flex cursor-pointer items-start gap-2.5 border-t border-rose-500/20 pt-2 text-rose-900 dark:text-rose-100">
                <input
                  type="checkbox"
                  checked={redactPii}
                  onChange={(e) => setRedactPii(e.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-rose-600"
                />
                <span>
                  Auto-redact detected emails, phone numbers, and roll/enrollment numbers before publishing.
                </span>
              </label>
            </div>
          );
        })()}

        <ActionErrorBanner
          error={error}
          onRetry={() => {
            setError(null);
            setPreviewTick((n) => n + 1);
          }}
        />

        <form onSubmit={handlePublish} className="space-y-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-text-muted">Pack title</label>
            <input
              type="text"
              required
              minLength={3}
              maxLength={120}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="min-h-[42px] w-full rounded-xl border border-border bg-bg px-3 text-sm text-text"
            />
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="mb-1 block text-xs font-medium text-text-muted">Subject name</label>
              <input
                type="text"
                required
                minLength={2}
                maxLength={80}
                value={packSubjectName}
                onChange={(e) => setPackSubjectName(e.target.value)}
                className="min-h-[42px] w-full rounded-xl border border-border bg-bg px-3 text-sm text-text"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-text-muted">Semester / Year</label>
              <input
                type="text"
                required
                placeholder="e.g. Sem 4"
                maxLength={40}
                value={semester}
                onChange={(e) => setSemester(e.target.value)}
                className="min-h-[42px] w-full rounded-xl border border-border bg-bg px-3 text-sm text-text"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="mb-1 block text-xs font-medium text-text-muted">Branch / Stream</label>
              <input
                type="text"
                required
                placeholder="e.g. Computer Engineering"
                maxLength={80}
                value={branch}
                onChange={(e) => setBranch(e.target.value)}
                className="min-h-[42px] w-full rounded-xl border border-border bg-bg px-3 text-sm text-text"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-text-muted">
                University (optional)
              </label>
              <input
                type="text"
                placeholder="e.g. Mumbai University"
                maxLength={120}
                value={university}
                onChange={(e) => setUniversity(e.target.value)}
                className="min-h-[42px] w-full rounded-xl border border-border bg-bg px-3 text-sm text-text"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-text-muted">Description</label>
            <textarea
              required
              rows={2}
              minLength={10}
              maxLength={800}
              placeholder="What chapters, syllabus units, or exam papers are covered?"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full rounded-xl border border-border bg-bg p-3 text-sm text-text"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-text-muted">License</label>
            <select
              value={license}
              onChange={(e) => setLicense(e.target.value as (typeof LICENSE_OPTIONS)[number])}
              className="min-h-[42px] w-full rounded-xl border border-border bg-bg px-3 text-sm text-text"
            >
              <option value="CC-BY-NC-SA-4.0">CC BY-NC-SA 4.0 (Non-Commercial ShareAlike)</option>
              <option value="CC-BY-NC-4.0">CC BY-NC 4.0 (Non-Commercial Attribution)</option>
              <option value="CC-BY-4.0">CC BY 4.0 (Attribution)</option>
              <option value="CC0-1.0">CC0 1.0 (Public Domain)</option>
            </select>
          </div>

          <div className="space-y-2 rounded-2xl border border-border bg-bg p-3 text-xs">
            <label className="flex cursor-pointer items-center justify-between gap-3">
              <div>
                <p className="font-medium text-text">Include my note text</p>
                <p className="text-[11px] text-text-muted">
                  If off, only the topic map, PYQs, ranking, and lessons are shared.
                </p>
              </div>
              <input
                type="checkbox"
                checked={includeNoteText}
                onChange={(e) => setIncludeNoteText(e.target.checked)}
                className="h-5 w-5 accent-indigo-500"
              />
            </label>

            <label className="flex cursor-pointer items-center justify-between gap-3 border-t border-border pt-2">
              <div>
                <p className="font-medium text-text">Show my name as author (optional)</p>
                <p className="text-[11px] text-text-muted">
                  Off by default. Your email is never shown.
                </p>
              </div>
              <input
                type="checkbox"
                checked={showAuthorName}
                onChange={(e) => setShowAuthorName(e.target.checked)}
                className="h-5 w-5 accent-indigo-500"
              />
            </label>
          </div>

          <div className="space-y-2 text-xs">
            <label className="flex cursor-pointer items-start gap-2.5">
              <input
                type="checkbox"
                checked={confirmOwnWork}
                onChange={(e) => setConfirmOwnWork(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-indigo-500"
              />
              <span>I wrote this material myself or have permission to share it.</span>
            </label>
            <label className="flex cursor-pointer items-start gap-2.5">
              <input
                type="checkbox"
                checked={confirmNoPii}
                onChange={(e) => setConfirmNoPii(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-indigo-500"
              />
              <span>It contains no personal information of other people.</span>
            </label>
            <label className="flex cursor-pointer items-start gap-2.5">
              <input
                type="checkbox"
                checked={acceptTerms}
                onChange={(e) => setAcceptTerms(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-indigo-500"
              />
              <span>
                I accept the{" "}
                <Link href="/terms" className="text-accent underline">
                  Terms of Use
                </Link>
                .
              </span>
            </label>
          </div>

          <div className="flex flex-col gap-2 pt-1 sm:flex-row">
            <button
              type="submit"
              disabled={
                submitting ||
                !emailVerified ||
                !confirmOwnWork ||
                !confirmNoPii ||
                !acceptTerms ||
                Boolean(
                  (includeNoteText
                    ? preview?.piiFindings?.totalMatches
                    : preview?.piiFindingsWithoutNotes?.totalMatches) && !redactPii
                )
              }
              className="flex min-h-[46px] flex-1 items-center justify-center gap-2 rounded-xl bg-accent px-4 text-sm font-semibold text-accent-fg disabled:opacity-50"
            >
              {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Globe className="h-4 w-4" />}
              {preview?.existingPack ? "Publish New Version" : "Publish Pack"}
            </button>

            {preview?.existingPack && (
              <button
                type="button"
                disabled={unpublishing}
                onClick={handleUnpublish}
                className="inline-flex min-h-[46px] items-center justify-center gap-1.5 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 text-xs font-semibold text-rose-700 dark:text-rose-300"
              >
                <Trash2 className="h-4 w-4" />
                {unpublishing ? "Removing..." : "Unpublish"}
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}
