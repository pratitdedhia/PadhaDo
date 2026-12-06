"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Clock,
  FileText,
  Loader2,
  RotateCcw,
  ShieldCheck,
  Trash2,
  UploadCloud,
} from "lucide-react";
import { useAuth } from "@/components/auth/AuthProvider";
import { PageSkeleton } from "@/components/ui/PageSkeleton";
import { AppShell } from "@/components/navigation/AppShell";
import { UsageMeter } from "@/components/ui/UsageMeter";
import { VerifiedEmailBanner } from "@/components/auth/VerifiedEmailBanner";
import { extractFileInBrowser } from "@/lib/ingestion/client-extract";
import {
  detectFileTypeByContent,
  isDocumentKindAllowedForPaper,
  MAX_FILES_PER_SUBJECT,
  MAX_FILE_SIZE_BYTES,
  UPLOAD_HEADER_MAX_BYTES,
  verifyUploadedFileHeader,
} from "@/lib/ingestion/file-validation";

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export interface DocumentItem {
  id: string;
  subjectId: string;
  kind: "notes" | "pyq";
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  paperYear: number | null;
  status: "uploaded" | "processing" | "ready" | "failed";
  errorMessage: string | null;
  pageCount: number | null;
  createdAt: string;
}

const MAX_MB = Math.round(MAX_FILE_SIZE_BYTES / (1024 * 1024));
const MAX_FILES = MAX_FILES_PER_SUBJECT;
const PAGES_PER_BATCH = 4;

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function StatusBadge({
  status,
  progress,
}: {
  status: DocumentItem["status"];
  progress?: number;
}) {
  if (status === "ready") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-xs font-medium text-emerald-400">
        <CheckCircle2 className="h-3.5 w-3.5" />
        Processed
      </span>
    );
  }
  if (status === "processing") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-accent/15 px-2.5 py-0.5 text-xs font-medium text-accent">
        <Loader2 className="h-3.5 w-3.5 animate-spin" />
        {typeof progress === "number" ? `Reading ${progress}%` : "Processing"}
      </span>
    );
  }
  if (status === "failed") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/15 px-2.5 py-0.5 text-xs font-medium text-rose-400">
        <AlertCircle className="h-3.5 w-3.5" />
        Needs retry
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-slate-500/15 px-2.5 py-0.5 text-xs font-medium text-text-muted">
      <Clock className="h-3.5 w-3.5" />
      Uploaded
    </span>
  );
}

export function UploadClient({ subjectId }: { subjectId: string }) {
  const router = useRouter();
  const { user, loading: authLoading, configured, authedFetch } = useAuth();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const retryInputRef = useRef<HTMLInputElement>(null);
  const fileCacheRef = useRef<Map<string, File>>(new Map());
  const retryTargetRef = useRef<DocumentItem | null>(null);

  const [loading, setLoading] = useState(true);
  const [subjectName, setSubjectName] = useState("");
  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [progressMap, setProgressMap] = useState<Record<string, number>>({});
  const [kind, setKind] = useState<"notes" | "pyq">("notes");
  const [rightsAcceptedOnAccount, setRightsAcceptedOnAccount] = useState(false);
  const [rightsConfirmed, setRightsConfirmed] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!configured) {
      router.replace("/login");
      return;
    }
    if (authLoading) return;
    if (!user) {
      router.replace(
        `/login?next=${encodeURIComponent(`/subjects/${subjectId}/upload`)}`
      );
      return;
    }

    let cancelled = false;
    async function load() {
      setLoading(true);
      try {
        const [subjRes, docsRes, profileRes] = await Promise.all([
          authedFetch(`/api/subjects/${subjectId}`),
          authedFetch(`/api/documents?subjectId=${encodeURIComponent(subjectId)}`),
          authedFetch("/api/onboarding"),
        ]);
        if (cancelled) return;
        if (!subjRes.ok) {
          router.replace("/dashboard");
          return;
        }
        const sJson = await subjRes.json();
        setSubjectName(sJson.subject?.name || "Subject");
        if (docsRes.ok) {
          const dJson = await docsRes.json();
          setDocuments(dJson.documents ?? []);
        }
        if (profileRes.ok) {
          const pJson = await profileRes.json();
          const accepted = Boolean(pJson.profile?.rightsAccepted);
          setRightsAcceptedOnAccount(accepted);
          if (accepted) setRightsConfirmed(true);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    load();
    return () => {
      cancelled = true;
    };
  }, [configured, authLoading, user, subjectId, authedFetch, router]);

  if (authLoading || loading) {
    return <PageSkeleton />;
  }

  async function runExtractionBatches(doc: DocumentItem, file: File) {
    setDocuments((prev) =>
      prev.map((d) =>
        d.id === doc.id ? { ...d, status: "processing", errorMessage: null } : d
      )
    );
    setProgressMap((prev) => ({ ...prev, [doc.id]: 5 }));

    try {
      const pages = await extractFileInBrowser(file, doc.mimeType);
      const totalPages = Math.max(1, pages.length);
      const totalBatches = Math.max(1, Math.ceil(totalPages / PAGES_PER_BATCH));
      let chunkOffset = 0;

      let detectedYear: number | null = doc.paperYear ?? null;

      for (let b = 0; b < totalBatches; b++) {
        const slice = pages.slice(b * PAGES_PER_BATCH, (b + 1) * PAGES_PER_BATCH);
        const isFinalBatch = b === totalBatches - 1;

        const res = await authedFetch(`/api/documents/${doc.id}/process-batch`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            subjectId,
            batchIndex: b,
            totalBatches,
            totalPages,
            chunkOffset,
            isFinalBatch,
            pages: slice,
          }),
        });

        const json = await res.json();
        if (!res.ok) {
          throw new Error(json.error || "Could not process this file.");
        }

        if (typeof json.paperYear === "number") {
          detectedYear = json.paperYear;
        }
        chunkOffset = Number(json.nextChunkOffset ?? chunkOffset);
        const pct = Number(json.progressPct ?? Math.round(((b + 1) / totalBatches) * 100));
        setProgressMap((prev) => ({ ...prev, [doc.id]: pct }));
      }

      setDocuments((prev) =>
        prev.map((d) =>
          d.id === doc.id
            ? {
                ...d,
                status: "ready",
                pageCount: totalPages,
                paperYear: detectedYear,
                errorMessage: null,
              }
            : d
        )
      );
      setSuccessMsg(`"${doc.originalName}" is ready for topic mapping.`);
      window.dispatchEvent(new Event("padhado-usage-updated"));
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Could not read this file. Tap Retry.";
      setDocuments((prev) =>
        prev.map((d) =>
          d.id === doc.id ? { ...d, status: "failed", errorMessage: msg } : d
        )
      );
      setError(msg);
    }
  }

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const selectedFiles = Array.from(e.target.files ?? []);
    e.target.value = "";
    if (selectedFiles.length === 0) return;

    setError(null);
    setSuccessMsg(null);

    if (!rightsAcceptedOnAccount && !rightsConfirmed) {
      setError("Please tick the one-time confirmation box below before uploading.");
      return;
    }

    if (documents.length + selectedFiles.length > MAX_FILES) {
      setError(
        `You can keep up to ${MAX_FILES} files per subject (${
          MAX_FILES - documents.length
        } slot${MAX_FILES - documents.length === 1 ? "" : "s"} left).`
      );
      return;
    }

    const validatedUploads: Array<{
      file: File;
      detectedKind: ReturnType<typeof detectFileTypeByContent>;
      headerBase64: string;
    }> = [];

    for (const file of selectedFiles) {
      if (file.size <= 0) {
        setError(`"${file.name}" appears to be empty.`);
        return;
      }
      if (file.size > MAX_FILE_SIZE_BYTES) {
        setError(`"${file.name}" is larger than ${MAX_MB} MB.`);
        return;
      }

      const headerSlice = file.slice(0, UPLOAD_HEADER_MAX_BYTES);
      const headerBytes = new Uint8Array(await headerSlice.arrayBuffer());
      let detected = detectFileTypeByContent(headerBytes);

      // For large OOXML files where ZIP central entries sit past 16 KB, inspect tail locally
      if (!detected && (file.name.toLowerCase().endsWith(".docx") || file.name.toLowerCase().endsWith(".pptx"))) {
        const tailStart = Math.max(0, file.size - 65536);
        const tailBytes = new Uint8Array(await file.slice(tailStart).arrayBuffer());
        const combined = new Uint8Array(headerBytes.length + tailBytes.length);
        combined.set(headerBytes, 0);
        combined.set(tailBytes, headerBytes.length);
        const tailDetected = detectFileTypeByContent(combined);
        if (tailDetected) {
          detected = verifyUploadedFileHeader(headerBytes, tailDetected.kind);
        }
      }

      if (!detected) {
        setError(
          `"${file.name}" is not a supported PDF, DOCX, PPTX, PNG, JPG, or WEBP file.`
        );
        return;
      }

      if (!isDocumentKindAllowedForPaper(kind, detected.kind)) {
        setError(
          `"${file.name}" cannot be uploaded as a PYQ. PYQs must be PDF, PNG, JPG, or WEBP.`
        );
        return;
      }

      validatedUploads.push({
        file,
        detectedKind: detected,
        headerBase64: uint8ToBase64(headerBytes),
      });
    }

    setUploading(true);
    try {
      for (const item of validatedUploads) {
        const res = await authedFetch("/api/documents", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            subjectId,
            kind,
            originalName: item.file.name,
            sizeBytes: item.file.size,
            declaredKind: item.detectedKind?.kind,
            rightsConfirmed: true,
            headerBase64: item.headerBase64,
          }),
        });

        const json = await res.json();
        if (!res.ok) {
          setError(json.error || `Upload failed for "${item.file.name}".`);
          break;
        }

        const doc: DocumentItem = json.document;
        setRightsAcceptedOnAccount(true);
        fileCacheRef.current.set(doc.id, item.file);
        setDocuments((prev) => [doc, ...prev]);
        window.dispatchEvent(new Event("padhado-usage-updated"));
        await runExtractionBatches(doc, item.file);
      }
    } catch {
      setError("Network error while uploading. Please try again.");
    } finally {
      setUploading(false);
    }
  }

  async function handleRetry(doc: DocumentItem) {
    setError(null);
    const cached = fileCacheRef.current.get(doc.id);
    if (cached) {
      await runExtractionBatches(doc, cached);
      return;
    }
    retryTargetRef.current = doc;
    retryInputRef.current?.click();
  }

  async function handleRetryFilePicked(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    const targetDoc = retryTargetRef.current;
    retryTargetRef.current = null;
    if (!file || !targetDoc) return;
    fileCacheRef.current.set(targetDoc.id, file);
    await runExtractionBatches(targetDoc, file);
  }

  async function handleDelete(docId: string, name: string) {
    if (!window.confirm(`Remove "${name}"?`)) return;
    const prev = documents;
    setDocuments((d) => d.filter((item) => item.id !== docId));

    try {
      const res = await authedFetch(
        `/api/documents/${docId}?subjectId=${encodeURIComponent(subjectId)}`,
        { method: "DELETE" }
      );
      if (!res.ok) {
        setDocuments(prev);
        setError("Could not delete file.");
      }
    } catch {
      setDocuments(prev);
      setError("Could not delete file.");
    }
  }

  const notesDocs = documents.filter((d) => d.kind === "notes");
  const pyqDocs = documents.filter((d) => d.kind === "pyq");
  const visibleDocs = kind === "notes" ? notesDocs : pyqDocs;
  const readyCount = documents.filter((d) => d.status === "ready").length;
  const pendingCount = documents.filter(
    (d) => d.status === "uploaded" || d.status === "failed"
  ).length;

  return (
    <AppShell
      title="Upload Files"
      subtitle={`${subjectName} • ${documents.length}/${MAX_FILES} files`}
      backHref={`/subjects/${subjectId}`}
      backLabel={`Back to ${subjectName}`}
    >
      <div className="space-y-4">
        <VerifiedEmailBanner actionLabel="upload study material" />
        <UsageMeter compact />
        <div
          role="tablist"
          aria-label="Document type"
          className="grid grid-cols-2 gap-2 rounded-2xl border border-border bg-surface p-1.5"
        >
          <button
            type="button"
            role="tab"
            id="tab-notes"
            aria-controls="panel-uploads"
            aria-selected={kind === "notes"}
            onClick={() => {
              setKind("notes");
              setError(null);
              setSuccessMsg(null);
            }}
            className={`min-h-[44px] rounded-xl px-2 text-sm font-semibold transition-colors ${
              kind === "notes"
                ? "bg-accent text-accent-fg"
                : "text-text-muted hover:text-text"
            }`}
          >
            Study Material ({notesDocs.length})
          </button>
          <button
            type="button"
            role="tab"
            id="tab-pyq"
            aria-controls="panel-uploads"
            aria-selected={kind === "pyq"}
            onClick={() => {
              setKind("pyq");
              setError(null);
              setSuccessMsg(null);
            }}
            className={`min-h-[44px] rounded-xl px-2 text-sm font-semibold transition-colors ${
              kind === "pyq"
                ? "bg-accent text-accent-fg"
                : "text-text-muted hover:text-text"
            }`}
          >
            PYQ Papers ({pyqDocs.length})
          </button>
        </div>

        {rightsAcceptedOnAccount ? (
          <div className="flex items-center gap-2 rounded-2xl border border-border bg-surface/70 px-3.5 py-2.5 text-xs text-text-muted">
            <ShieldCheck className="h-4 w-4 shrink-0 text-accent" />
            <span>
              Private to your account • Processed by an external AI provider • Upload only
              material you have the right to use
            </span>
          </div>
        ) : (
          <div className="rounded-2xl border border-border bg-surface p-4 space-y-3">
            <div className="flex items-start gap-2.5">
              <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-accent" />
              <div className="text-xs leading-relaxed text-text-muted">
                <p className="font-semibold text-text">One-time upload confirmation</p>
                <p className="mt-1">
                  Your files stay private to your account unless you choose to publish a
                  pack, and are never used to train AI models. Uploaded files are processed
                  by an external AI provider to build your lessons.
                </p>
              </div>
            </div>

            <label className="flex min-h-[44px] cursor-pointer items-start gap-3 rounded-xl border border-border bg-bg px-3 py-2.5">
              <input
                type="checkbox"
                checked={rightsConfirmed}
                onChange={(e) => setRightsConfirmed(e.target.checked)}
                className="mt-0.5 h-5 w-5 shrink-0 accent-indigo-500"
              />
              <span className="text-xs leading-snug text-text">
                I confirm that I have the right to upload and use this material for personal
                study.
              </span>
            </label>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-700 dark:text-rose-300"
          >
            {error}
          </div>
        )}

        {successMsg && (
          <div
            role="status"
            className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-800 dark:text-emerald-300"
          >
            {successMsg}
          </div>
        )}

        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept={
            kind === "pyq"
              ? ".pdf,image/png,image/jpeg,image/webp"
              : ".pdf,.docx,.pptx,image/png,image/jpeg,image/webp"
          }
          onChange={handleFileSelect}
          className="sr-only"
          aria-label="Choose files to upload"
        />

        <input
          ref={retryInputRef}
          type="file"
          accept=".pdf,.docx,.pptx,image/png,image/jpeg,image/webp"
          onChange={handleRetryFilePicked}
          className="sr-only"
          aria-label="Re-select file to retry processing"
        />

        <button
          type="button"
          disabled={uploading || documents.length >= MAX_FILES}
          onClick={() => {
            if (!rightsAcceptedOnAccount && !rightsConfirmed) {
              setError(
                "Please tick the one-time confirmation box above before uploading."
              );
              return;
            }
            fileInputRef.current?.click();
          }}
          className="flex min-h-[50px] w-full items-center justify-center gap-2 rounded-2xl bg-accent px-5 text-base font-semibold text-accent-fg disabled:opacity-50"
        >
          {uploading ? (
            <>
              <Loader2 className="h-5 w-5 animate-spin" />
              Uploading...
            </>
          ) : (
            <>
              <UploadCloud className="h-5 w-5" />
              {kind === "pyq" ? "Choose PYQ Paper" : "Choose Study Material"}
            </>
          )}
        </button>

        {pendingCount > 0 && !uploading && (
          <div className="rounded-2xl border border-amber-500/40 bg-amber-500/15 px-4 py-3 text-xs leading-relaxed text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
            {pendingCount} file{pendingCount === 1 ? " is" : "s are"} still waiting to be
            read. Tap <strong>Retry</strong> beside a file to re-select and process it, or
            upload fresh files above.
          </div>
        )}

        {readyCount > 0 && (
          <Link
            href={`/subjects/${subjectId}`}
            className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl border border-accent/40 bg-accent/10 px-4 text-sm font-semibold text-accent hover:bg-accent/15"
          >
            Open Topic Map &amp; PYQ Ranking
            <ArrowRight className="h-4 w-4" />
          </Link>
        )}

        <section
          id="panel-uploads"
          role="tabpanel"
          aria-labelledby={kind === "notes" ? "tab-notes" : "tab-pyq"}
          aria-label={kind === "notes" ? "Uploaded study material" : "Uploaded PYQ papers"}
        >
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-sm font-semibold">
              {kind === "notes"
                ? `Uploaded Study Material (${notesDocs.length})`
                : `Uploaded PYQ Papers (${pyqDocs.length})`}
            </h2>
            <span className="text-xs text-text-muted">Max {MAX_MB} MB each</span>
          </div>

          {visibleDocs.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-border bg-surface p-5 text-center">
              <p className="text-sm font-medium">
                {kind === "pyq"
                  ? "No PYQ papers uploaded yet"
                  : "No study material uploaded yet"}
              </p>
              <p className="mt-1 text-xs text-text-muted">
                {kind === "pyq"
                  ? "Upload your first past-year paper (PDF or photo) and label its year."
                  : "Upload lecture notes (PDF, DOCX, PPTX, or image scans)."}
              </p>
            </div>
          ) : (
            <ul className="space-y-2.5">
              {visibleDocs.map((doc) => (
                <li
                  key={doc.id}
                  className="rounded-2xl border border-border bg-surface p-3.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <FileText className="h-4 w-4 shrink-0 text-accent" />
                        <p className="truncate text-sm font-medium">{doc.originalName}</p>
                      </div>
                      <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-text-muted">
                        <span className="rounded-md bg-accent/15 px-2 py-0.5 font-semibold text-accent">
                          {doc.kind === "pyq" ? "PYQ" : "Notes"}
                        </span>
                        {doc.paperYear && <span>• {doc.paperYear}</span>}
                        <span>• {formatBytes(doc.sizeBytes)}</span>
                        {doc.pageCount && <span>• {doc.pageCount} pages</span>}
                        <StatusBadge
                          status={doc.status}
                          progress={progressMap[doc.id]}
                        />
                      </div>
                      {doc.status === "processing" && (
                        <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-surface-elevated">
                          <div
                            className="h-full rounded-full bg-accent transition-all"
                            style={{ width: `${progressMap[doc.id] ?? 15}%` }}
                          />
                        </div>
                      )}
                      {doc.errorMessage && (
                        <p className="mt-1.5 text-xs text-rose-400">{doc.errorMessage}</p>
                      )}
                    </div>

                    <div className="flex items-center gap-1">
                      {(doc.status === "failed" || doc.status === "uploaded") && (
                        <button
                          type="button"
                          onClick={() => handleRetry(doc)}
                          aria-label={`Process or retry ${doc.originalName}`}
                          className="inline-flex min-h-[44px] items-center gap-1 rounded-xl border border-border bg-surface-elevated px-2.5 text-xs font-semibold text-text hover:border-accent/60"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          Retry
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleDelete(doc.id, doc.originalName)}
                        aria-label={`Delete ${doc.originalName}`}
                        className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-text-muted hover:bg-surface-elevated hover:text-rose-400"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </AppShell>
  );
}
