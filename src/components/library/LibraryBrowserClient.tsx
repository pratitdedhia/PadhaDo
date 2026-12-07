"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { BookOpen, Globe, Loader2, Search, Users } from "lucide-react";
import { useAuth } from "@/components/auth/AuthProvider";
import { PageSkeleton } from "@/components/ui/PageSkeleton";
import { AppShell } from "@/components/navigation/AppShell";
import { VerifiedEmailBanner } from "@/components/auth/VerifiedEmailBanner";
import { ActionErrorBanner } from "@/components/ui/ActionErrorBanner";
import {
  getCatchErrorMessage,
  getResponseErrorMessage,
} from "@/lib/client/api-error";
import type { PublicPackDto } from "@/lib/library/allowlist";

export function LibraryBrowserClient() {
  const router = useRouter();
  const { user, loading: authLoading, configured, emailVerified, authedFetch } = useAuth();

  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [packs, setPacks] = useState<PublicPackDto[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [q, setQ] = useState("");
  const [branch, setBranch] = useState("");
  const [semester, setSemester] = useState("");
  const [university, setUniversity] = useState("");
  const [sort, setSort] = useState<"newest" | "popular">("newest");

  const fetchPacks = useCallback(
    async (cursor?: string | null) => {
      if (!emailVerified) return;
      await Promise.resolve();
      if (cursor) {
        setLoadingMore(true);
      } else {
        setLoading(true);
      }
      setError(null);
      try {
        const sp = new URLSearchParams();
        if (q.trim()) sp.set("q", q.trim());
        if (branch.trim()) sp.set("branch", branch.trim());
        if (semester.trim()) sp.set("semester", semester.trim());
        if (university.trim()) sp.set("university", university.trim());
        sp.set("sort", sort);
        if (cursor) sp.set("cursor", cursor);

        const res = await authedFetch(`/api/library?${sp.toString()}`);
        if (!res.ok) {
          setError(
            await getResponseErrorMessage(res, "Could not load the Public Library.")
          );
          return;
        }
        const json = await res.json();
        const incoming: PublicPackDto[] = json.packs ?? [];
        setPacks((prev) => (cursor ? [...prev, ...incoming] : incoming));
        setNextCursor(json.nextCursor ?? null);
      } catch (err) {
        setError(getCatchErrorMessage(err, "loading the Public Library"));
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [authedFetch, branch, emailVerified, q, semester, sort, university]
  );

  useEffect(() => {
    if (!configured) {
      router.replace("/login");
      return;
    }
    if (authLoading) return;
    if (!user) {
      router.replace("/login?next=/library");
      return;
    }
    let active = true;
    async function init() {
      if (!emailVerified || !active) return;
      const res = await authedFetch(`/api/library?sort=${sort}`).catch(() => null);
      if (!res || !active) return;
      const json = await res.json().catch(() => null);
      if (active && res.ok && json) {
        setPacks(json.packs ?? []);
        setNextCursor(json.nextCursor ?? null);
      }
    }
    void init();
    return () => {
      active = false;
    };
  }, [authLoading, authedFetch, configured, emailVerified, router, sort, user]);

  if (authLoading || !user) return <PageSkeleton />;

  return (
    <AppShell
      title="Public Library"
      subtitle="Study packs shared by students"
      backHref="/dashboard"
      backLabel="Back to subjects"
    >
      <div className="space-y-4">
        <VerifiedEmailBanner actionLabel="publishing and the Public Library" />

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void fetchPacks();
          }}
          className="rounded-2xl border border-border bg-surface p-3.5 space-y-2.5"
        >
          <div className="flex gap-2">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-text-muted" />
              <input
                type="search"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search title, subject, university..."
                className="min-h-[42px] w-full rounded-xl border border-border bg-bg pl-9 pr-3 text-sm text-text"
              />
            </div>
            <button
              type="submit"
              disabled={!emailVerified}
              className="min-h-[42px] rounded-xl bg-accent px-4 text-xs font-semibold text-accent-fg disabled:opacity-50"
            >
              Search
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <input
              type="text"
              value={university}
              onChange={(e) => setUniversity(e.target.value)}
              placeholder="University"
              className="min-h-[38px] rounded-xl border border-border bg-bg px-2.5 text-xs text-text"
            />
            <input
              type="text"
              value={branch}
              onChange={(e) => setBranch(e.target.value)}
              placeholder="Branch"
              className="min-h-[38px] rounded-xl border border-border bg-bg px-2.5 text-xs text-text"
            />
            <input
              type="text"
              value={semester}
              onChange={(e) => setSemester(e.target.value)}
              placeholder="Semester"
              className="min-h-[38px] rounded-xl border border-border bg-bg px-2.5 text-xs text-text"
            />
            <select
              value={sort}
              onChange={(e) => setSort(e.target.value as "newest" | "popular")}
              className="min-h-[38px] rounded-xl border border-border bg-bg px-2.5 text-xs text-text"
            >
              <option value="newest">Newest first</option>
              <option value="popular">Most added</option>
            </select>
          </div>
        </form>

        <ActionErrorBanner error={error} onRetry={() => void fetchPacks(null)} />

        {loading ? (
          <div className="flex items-center justify-center py-8 text-xs text-text-muted">
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            Loading shared packs...
          </div>
        ) : packs.length === 0 ? (
          <div className="rounded-3xl border border-dashed border-border bg-surface p-6 text-center space-y-2">
            <Globe className="mx-auto h-7 w-7 text-accent" />
            <p className="text-sm font-semibold">No public packs match yet</p>
            <p className="text-xs text-text-muted">
              Try clearing your filters, or open one of your subjects to publish your own pack.
            </p>
          </div>
        ) : (
          <ul className="space-y-3">
            {packs.map((pack) => (
              <li key={pack.id}>
                <Link
                  href={`/library/${pack.id}`}
                  className="block rounded-2xl border border-border bg-surface p-4 hover:border-accent/60 space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-text truncate">{pack.title}</p>
                      <p className="text-xs text-text-muted">
                        {pack.subjectName} • {pack.branch} • {pack.semester}
                        {pack.university ? ` • ${pack.university}` : ""}
                      </p>
                    </div>
                    <span className="shrink-0 rounded-full bg-surface-elevated px-2.5 py-0.5 text-[11px] font-medium text-text-muted">
                      {pack.license}
                    </span>
                  </div>

                  <p className="line-clamp-2 text-xs leading-relaxed text-text-muted">
                    {pack.description}
                  </p>

                  <div className="flex flex-wrap items-center gap-3 text-[11px] text-text-muted pt-1">
                    <span className="inline-flex items-center gap-1">
                      <BookOpen className="h-3.5 w-3.5 text-accent" />
                      {pack.topicCount} topics • {pack.questionCount} PYQs
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Users className="h-3.5 w-3.5 text-accent" />
                      {pack.usersCount} using it
                    </span>
                    {pack.authorName && <span>By {pack.authorName}</span>}
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}

        {nextCursor && (
          <button
            type="button"
            disabled={loadingMore}
            onClick={() => void fetchPacks(nextCursor)}
            className="flex min-h-[44px] w-full items-center justify-center rounded-xl border border-border bg-surface text-xs font-semibold text-text hover:border-accent/60"
          >
            {loadingMore ? "Loading more..." : "Load more packs"}
          </button>
        )}
      </div>
    </AppShell>
  );
}
