"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Ban, CheckCircle2, Eye, Loader2, Shield, Trash2 } from "lucide-react";
import { useAuth } from "@/components/auth/AuthProvider";
import { PageSkeleton } from "@/components/ui/PageSkeleton";
import { ActionErrorBanner } from "@/components/ui/ActionErrorBanner";
import {
  getCatchErrorMessage,
  getResponseErrorMessage,
} from "@/lib/client/api-error";
import { AppShell } from "@/components/navigation/AppShell";

interface QueueItem {
  id: string;
  title: string;
  subjectName: string;
  visibilityStatus: string;
  reportCount: number;
  usersCount: number;
}

interface CopyrightItem {
  id: string;
  packId: string;
  workTitle: string;
  status: string;
  ownershipStatement: string;
}

interface PackInspection {
  pack: QueueItem & { description: string };
  publisherBlocked: boolean;
  sampleTopics: string[];
  sampleExcerpts: string[];
  reports: Array<{ id: string; reason: string; note: string | null }>;
}

export function AdminQueueClient() {
  const router = useRouter();
  const { user, loading: authLoading, configured, isAdmin, authedFetch } = useAuth();

  const [loading, setLoading] = useState(false);
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [notices, setNotices] = useState<CopyrightItem[]>([]);
  const [selected, setSelected] = useState<PackInspection | null>(null);
  const [reason, setReason] = useState("");
  const [acting, setActing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadQueue = useCallback(async () => {
    try {
      const res = await authedFetch("/api/admin/reports");
      if (!res.ok) {
        setError(await getResponseErrorMessage(res, "Could not load moderation queue."));
        return;
      }
      const json = await res.json();
      setError(null);
      setQueue(json.queue ?? []);
      setNotices(json.copyrightNotices ?? []);
    } catch (err) {
      setError(getCatchErrorMessage(err, "loading moderation queue"));
    } finally {
      setLoading(false);
    }
  }, [authedFetch]);

  useEffect(() => {
    if (!configured) {
      router.replace("/login");
      return;
    }
    if (authLoading || !user || !isAdmin) return;
    let active = true;
    async function init() {
      try {
        const res = await authedFetch("/api/admin/reports");
        if (!active) return;
        if (!res.ok) {
          setError(await getResponseErrorMessage(res, "Could not load moderation queue."));
          return;
        }
        const json = await res.json();
        setQueue(json.queue ?? []);
        setNotices(json.copyrightNotices ?? []);
      } catch (err) {
        if (active) setError(getCatchErrorMessage(err, "loading moderation queue"));
      }
    }
    void init();
    return () => {
      active = false;
    };
  }, [authLoading, authedFetch, configured, isAdmin, router, user]);

  async function inspectPack(packId: string) {
    setError(null);
    try {
      const res = await authedFetch(`/api/admin/packs/${packId}`);
      if (!res.ok) {
        setError(await getResponseErrorMessage(res, "Could not load pack details."));
        return;
      }
      const json = await res.json();
      setSelected(json);
    } catch (err) {
      setError(getCatchErrorMessage(err, "loading pack details"));
    }
  }

  async function takeAction(
    packId: string,
    action: "restore" | "takedown" | "block_publisher"
  ) {
    setActing(true);
    setError(null);
    try {
      const res = await authedFetch(`/api/admin/packs/${packId}/action`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, reason }),
      });
      if (!res.ok) {
        setError(await getResponseErrorMessage(res, "Action failed."));
        return;
      }
      setReason("");
      setSelected(null);
      await loadQueue();
    } catch (err) {
      setError(getCatchErrorMessage(err, "running moderation action"));
    } finally {
      setActing(false);
    }
  }

  if (authLoading || !user || loading) return <PageSkeleton />;

  if (!isAdmin) {
    return (
      <AppShell title="Moderation" backHref="/dashboard" backLabel="Back to dashboard">
        <div className="rounded-2xl border border-border bg-surface p-6 text-center space-y-2">
          <Shield className="mx-auto h-7 w-7 text-text-muted" />
          <p className="text-sm font-semibold">Moderator access required</p>
          <p className="text-xs text-text-muted">
            Your account does not hold review permissions.
          </p>
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell title="Moderation Queue" backHref="/dashboard" backLabel="Back to dashboard">
      <div className="space-y-4">
        <ActionErrorBanner error={error} onRetry={() => void loadQueue()} />

        <section className="space-y-2.5">
          <h2 className="text-sm font-semibold">Flagged or Reported Packs ({queue.length})</h2>
          {queue.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-border bg-surface p-5 text-center text-xs text-text-muted">
              No packs currently flagged for review.
            </div>
          ) : (
            <ul className="space-y-2.5">
              {queue.map((item) => (
                <li
                  key={item.id}
                  className="flex items-center justify-between gap-3 rounded-2xl border border-border bg-surface p-3.5"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold">{item.title}</p>
                    <p className="text-xs text-text-muted">
                      {item.subjectName} • {item.visibilityStatus} • {item.reportCount} reports •{" "}
                      {item.usersCount} learners
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void inspectPack(item.id)}
                    className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-xl border border-border bg-surface-elevated px-3 text-xs font-semibold"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    Inspect
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        {selected && (
          <section className="rounded-2xl border border-accent/40 bg-surface p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold">{selected.pack.title}</h3>
              <span className="text-xs text-text-muted">
                Status: {selected.pack.visibilityStatus}
              </span>
            </div>
            <p className="text-xs text-text-muted">{selected.pack.description}</p>

            {selected.reports.length > 0 && (
              <div className="space-y-1 text-xs">
                <p className="font-semibold">User reports:</p>
                {selected.reports.map((r) => (
                  <p key={r.id} className="rounded-lg bg-bg px-2.5 py-1.5 text-text-muted">
                    {r.reason}
                    {r.note ? `: ${r.note}` : ""}
                  </p>
                ))}
              </div>
            )}

            {selected.sampleExcerpts.length > 0 && (
              <div className="space-y-1 text-xs">
                <p className="font-semibold">Sample note text:</p>
                {selected.sampleExcerpts.slice(0, 3).map((ex, i) => (
                  <p key={i} className="rounded-lg bg-bg px-2.5 py-1.5 text-text-muted">
                    {ex}
                  </p>
                ))}
              </div>
            )}

            <input
              type="text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Moderation note / takedown reason..."
              className="min-h-[40px] w-full rounded-xl border border-border bg-bg px-3 text-xs text-text"
            />

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={acting}
                onClick={() => void takeAction(selected.pack.id, "restore")}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 text-xs font-semibold text-white"
              >
                {acting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                Restore
              </button>
              <button
                type="button"
                disabled={acting}
                onClick={() => void takeAction(selected.pack.id, "takedown")}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-amber-600 px-3.5 text-xs font-semibold text-white"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Take down
              </button>
              <button
                type="button"
                disabled={acting}
                onClick={() => void takeAction(selected.pack.id, "block_publisher")}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 text-xs font-semibold text-white"
              >
                <Ban className="h-3.5 w-3.5" />
                Block publisher &amp; take down
              </button>
            </div>
          </section>
        )}

        {notices.length > 0 && (
          <section className="space-y-2">
            <h2 className="text-sm font-semibold">Copyright Takedown Notices ({notices.length})</h2>
            <ul className="space-y-2 text-xs">
              {notices.map((n) => (
                <li key={n.id} className="rounded-xl border border-border bg-surface p-3 space-y-1">
                  <div className="flex items-center justify-between font-semibold">
                    <span>Pack {n.packId}</span>
                    <span>{n.workTitle || n.status}</span>
                  </div>
                  <p className="text-text-muted">{n.ownershipStatement}</p>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </AppShell>
  );
}
