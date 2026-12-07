"use client";

import { useState } from "react";
import Link from "next/link";
import {
  Check,
  GitMerge,
  Info,
  Loader2,
  Pencil,
  Plus,
  Scissors,
  Sparkles,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import type { TopicNode } from "@/lib/analytics/filters";
import { ActionErrorBanner } from "@/components/ui/ActionErrorBanner";
import {
  getCatchErrorMessage,
  getResponseErrorMessage,
} from "@/lib/client/api-error";

interface TopicTreeEditorProps {
  subjectId: string;
  topics: TopicNode[];
  totalFileCount: number;
  processedFileCount: number;
  authedFetch: (input: string, init?: RequestInit) => Promise<Response>;
  onRefresh: () => Promise<void>;
}

export function TopicTreeEditor({
  subjectId,
  topics,
  totalFileCount,
  processedFileCount,
  authedFetch,
  onRefresh,
}: TopicTreeEditorProps) {
  const hasProcessedFiles = processedFileCount > 0;
  const [generating, setGenerating] = useState(false);
  const [showFormulaTip, setShowFormulaTip] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [addingParent, setAddingParent] = useState<{
    parentId: string | null;
    level: "unit" | "chapter" | "topic";
  } | null>(null);
  const [newTitle, setNewTitle] = useState("");
  const [mergingId, setMergingId] = useState<string | null>(null);
  const [mergeTargetId, setMergeTargetId] = useState("");
  const [splittingId, setSplittingId] = useState<string | null>(null);
  const [splitTitles, setSplitTitles] = useState<[string, string]>(["", ""]);
  const [error, setError] = useState<string | null>(null);

  const units = topics.filter((t) => t.level === "unit");
  const leafTopics = topics.filter((t) => t.level === "topic");

  async function handleGenerate() {
    setGenerating(true);
    setError(null);
    try {
      const res = await authedFetch("/api/topics/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ subjectId }),
      });
      if (!res.ok) {
        setError(
          await getResponseErrorMessage(res, "Could not generate topic outline.")
        );
        return;
      }
      await onRefresh();
    } catch (err) {
      setError(getCatchErrorMessage(err, "building topic map"));
    } finally {
      setGenerating(false);
    }
  }

  async function mutate(payload: Record<string, unknown>, idKey?: string) {
    setBusyId(idKey ?? "mutating");
    setError(null);
    try {
      const res = await authedFetch("/api/topics", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ subjectId, ...payload }),
      });
      if (!res.ok) {
        setError(await getResponseErrorMessage(res, "Could not update topic."));
        return false;
      }
      await onRefresh();
      return true;
    } catch (err) {
      setError(getCatchErrorMessage(err, "updating topic"));
      return false;
    } finally {
      setBusyId(null);
    }
  }

  async function handleRenameSubmit(topicId: string) {
    if (!editTitle.trim()) return;
    const ok = await mutate({ action: "rename", topicId, title: editTitle.trim() }, topicId);
    if (ok) setEditingId(null);
  }

  async function handleCreateSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!addingParent || !newTitle.trim()) return;
    const ok = await mutate({
      action: "create",
      parentId: addingParent.parentId,
      level: addingParent.level,
      title: newTitle.trim(),
      estimatedMinutes: 3,
    });
    if (ok) {
      setAddingParent(null);
      setNewTitle("");
    }
  }

  async function handleSplitSubmit(topicId: string) {
    if (!splitTitles[0].trim() || !splitTitles[1].trim()) return;
    const ok = await mutate(
      {
        action: "split",
        topicId,
        titles: [splitTitles[0].trim(), splitTitles[1].trim()],
      },
      topicId
    );
    if (ok) {
      setSplittingId(null);
      setSplitTitles(["", ""]);
    }
  }

  async function handleMergeSubmit(sourceTopicId: string) {
    if (!mergeTargetId) return;
    const ok = await mutate(
      { action: "merge", sourceTopicId, targetTopicId: mergeTargetId },
      sourceTopicId
    );
    if (ok) {
      setMergingId(null);
      setMergeTargetId("");
    }
  }

  async function handleDelete(node: TopicNode) {
    if (!window.confirm(`Delete "${node.title}"?`)) return;
    await mutate({ action: "delete", topicId: node.id }, node.id);
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border bg-surface p-4">
        <div className="relative">
          <div className="flex flex-wrap items-center gap-1.5">
            <h2 className="text-sm font-semibold">Syllabus Topic Map</h2>
            <button
              type="button"
              onClick={() => setShowFormulaTip((v) => !v)}
              aria-expanded={showFormulaTip}
              aria-label="How topic importance scores work"
              className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-border bg-bg px-2 text-[11px] font-medium text-text-muted hover:text-text"
            >
              <Info className="h-3.5 w-3.5 text-accent" />
              <span>How scores work</span>
            </button>
          </div>
          <p className="text-xs text-text-muted">
            Rename, split, merge, or add topics anytime—you&apos;re never locked in.
          </p>
          {showFormulaTip && (
            <div
              role="tooltip"
              className="mt-2 rounded-xl border border-border bg-bg p-3 text-xs leading-relaxed text-text-muted"
            >
              <p className="font-semibold text-text">
                Importance = how often it appears × marks × how recent
              </p>
              <p className="mt-1">
                Example: A topic asked 2 times for 9 marks in 2025 scores ~16.6, while one
                asked once in 2021 for 4 marks scores 2.4.
              </p>
            </div>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={generating || !hasProcessedFiles}
            onClick={handleGenerate}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-accent px-4 text-xs font-semibold text-accent-fg disabled:opacity-50"
          >
            {generating ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Building outline...
              </>
            ) : (
              <>
                <Sparkles className="h-4 w-4" />
                {units.length > 0 ? "Regenerate outline" : "Generate Topic Map"}
              </>
            )}
          </button>
          <button
            type="button"
            onClick={() => {
              setAddingParent({ parentId: null, level: "unit" });
              setNewTitle("");
            }}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-border bg-surface-elevated px-3 text-xs font-semibold text-text"
          >
            <Plus className="h-4 w-4" />
            Add Unit
          </button>
        </div>
      </div>

      {!hasProcessedFiles && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-500/40 bg-amber-500/15 p-4 text-xs text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
          <p className="flex-1 leading-relaxed">
            {totalFileCount > 0
              ? `You have ${totalFileCount} uploaded file${totalFileCount === 1 ? "" : "s"} waiting to be processed. Open Upload Files and tap Retry on a file (or re-upload) so we can read it first.`
              : "Upload and process at least one study file first to auto-build your topic map, or add units manually."}
          </p>
          <Link
            href={`/subjects/${subjectId}/upload`}
            className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-xl bg-amber-500/20 px-3 font-semibold text-amber-950 hover:bg-amber-500/30 dark:bg-amber-400/20 dark:text-amber-100 dark:hover:bg-amber-400/30"
          >
            <Upload className="h-3.5 w-3.5" />
            {totalFileCount > 0 ? "Process Files" : "Upload Files"}
          </Link>
        </div>
      )}

      <ActionErrorBanner
        error={error}
        onRetry={() => {
          setError(null);
          void onRefresh();
        }}
      />

      {addingParent && (
        <form
          onSubmit={handleCreateSubmit}
          className="flex flex-wrap items-center gap-2 rounded-2xl border border-accent/40 bg-surface p-3"
        >
          <input
            type="text"
            required
            autoFocus
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            placeholder={`New ${addingParent.level} title`}
            className="min-h-[44px] flex-1 rounded-xl border border-border bg-bg px-3 text-sm text-text focus:border-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          />
          <button
            type="submit"
            disabled={busyId !== null}
            className="min-h-[44px] rounded-xl bg-accent px-4 text-xs font-semibold text-accent-fg"
          >
            Add
          </button>
          <button
            type="button"
            onClick={() => setAddingParent(null)}
            aria-label="Cancel add"
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-border bg-bg text-text-muted"
          >
            <X className="h-4 w-4" />
          </button>
        </form>
      )}

      {units.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-border bg-surface p-6 text-center">
          <p className="text-sm font-semibold">No topics yet</p>
          <p className="mt-1 text-xs text-text-muted">
            Tap &quot;Generate Topic Map&quot; after uploading your notes, or add units
            manually.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {units.map((unit) => {
            const chapters = topics.filter((c) => c.parentId === unit.id);
            return (
              <div
                key={unit.id}
                className="rounded-2xl border border-border bg-surface p-4 space-y-3"
              >
                {/* Unit Row */}
                <div className="flex items-center justify-between gap-2">
                  {editingId === unit.id ? (
                    <div className="flex flex-1 items-center gap-2">
                      <input
                        type="text"
                        value={editTitle}
                        onChange={(e) => setEditTitle(e.target.value)}
                        className="min-h-[44px] flex-1 rounded-xl border border-border bg-bg px-3 text-sm font-semibold"
                      />
                      <button
                        type="button"
                        onClick={() => handleRenameSubmit(unit.id)}
                        aria-label="Save title"
                        className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl bg-accent text-accent-fg"
                      >
                        <Check className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        aria-label="Cancel rename"
                        className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-border text-text-muted"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  ) : (
                    <>
                      <h3 className="text-base font-bold">{unit.title}</h3>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            setAddingParent({ parentId: unit.id, level: "chapter" });
                            setNewTitle("");
                          }}
                          aria-label={`Add chapter to ${unit.title}`}
                          className="inline-flex min-h-[44px] items-center gap-1 rounded-xl border border-border bg-surface-elevated px-2.5 text-xs font-medium text-text"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          Chapter
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingId(unit.id);
                            setEditTitle(unit.title);
                          }}
                          aria-label={`Rename ${unit.title}`}
                          className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-text-muted hover:text-text"
                        >
                          <Pencil className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(unit)}
                          aria-label={`Delete ${unit.title}`}
                          className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-text-muted hover:text-rose-400"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </>
                  )}
                </div>

                {/* Chapters */}
                <div className="space-y-2.5 border-l border-border pl-3">
                  {chapters.map((chapter) => {
                    const chTopics = topics.filter((t) => t.parentId === chapter.id);
                    return (
                      <div key={chapter.id} className="space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          {editingId === chapter.id ? (
                            <div className="flex flex-1 items-center gap-2">
                              <input
                                type="text"
                                value={editTitle}
                                onChange={(e) => setEditTitle(e.target.value)}
                                className="min-h-[44px] flex-1 rounded-xl border border-border bg-bg px-3 text-sm"
                              />
                              <button
                                type="button"
                                onClick={() => handleRenameSubmit(chapter.id)}
                                aria-label="Save chapter"
                                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl bg-accent text-accent-fg"
                              >
                                <Check className="h-4 w-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingId(null)}
                                aria-label="Cancel"
                                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-border text-text-muted"
                              >
                                <X className="h-4 w-4" />
                              </button>
                            </div>
                          ) : (
                            <>
                              <p className="text-sm font-semibold text-text">
                                {chapter.title}
                              </p>
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setAddingParent({
                                      parentId: chapter.id,
                                      level: "topic",
                                    });
                                    setNewTitle("");
                                  }}
                                  aria-label={`Add topic to ${chapter.title}`}
                                  className="inline-flex min-h-[44px] items-center gap-1 rounded-xl border border-border bg-bg px-2.5 text-xs font-medium text-text-muted hover:text-text"
                                >
                                  <Plus className="h-3.5 w-3.5" />
                                  Topic
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingId(chapter.id);
                                    setEditTitle(chapter.title);
                                  }}
                                  aria-label={`Rename ${chapter.title}`}
                                  className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-text-muted hover:text-text"
                                >
                                  <Pencil className="h-4 w-4" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDelete(chapter)}
                                  aria-label={`Delete ${chapter.title}`}
                                  className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-text-muted hover:text-rose-400"
                                >
                                  <Trash2 className="h-4 w-4" />
                                </button>
                              </div>
                            </>
                          )}
                        </div>

                        {/* Leaf Topics */}
                        <ul className="space-y-1.5 pl-2">
                          {chTopics.map((topic) => (
                            <li
                              key={topic.id}
                              className="rounded-xl border border-border bg-bg p-2.5"
                            >
                              {editingId === topic.id ? (
                                <div className="flex items-center gap-2">
                                  <input
                                    type="text"
                                    value={editTitle}
                                    onChange={(e) => setEditTitle(e.target.value)}
                                    className="min-h-[44px] flex-1 rounded-xl border border-border bg-surface px-3 text-sm"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => handleRenameSubmit(topic.id)}
                                    aria-label="Save topic"
                                    className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl bg-accent text-accent-fg"
                                  >
                                    <Check className="h-4 w-4" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setEditingId(null)}
                                    aria-label="Cancel"
                                    className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-border text-text-muted"
                                  >
                                    <X className="h-4 w-4" />
                                  </button>
                                </div>
                              ) : (
                                <div className="flex items-center justify-between gap-2">
                                  <div className="min-w-0">
                                    <p className="text-sm font-medium">{topic.title}</p>
                                    <p className="text-[11px] text-text-muted">
                                      ~{topic.estimatedMinutes} min
                                      {topic.frequency > 0 &&
                                        ` • Asked ${topic.frequency}× (${topic.totalMarks} marks)`}
                                    </p>
                                  </div>

                                  <div className="flex shrink-0 items-center gap-0.5">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setEditingId(topic.id);
                                        setEditTitle(topic.title);
                                      }}
                                      aria-label={`Rename ${topic.title}`}
                                      className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-text-muted hover:text-text"
                                    >
                                      <Pencil className="h-3.5 w-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setSplittingId(
                                          splittingId === topic.id ? null : topic.id
                                        );
                                        setSplitTitles([`${topic.title} (Part 1)`, `${topic.title} (Part 2)`]);
                                      }}
                                      aria-label={`Split ${topic.title}`}
                                      className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-text-muted hover:text-text"
                                    >
                                      <Scissors className="h-3.5 w-3.5" />
                                    </button>
                                    {leafTopics.length > 1 && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setMergingId(
                                            mergingId === topic.id ? null : topic.id
                                          );
                                          const firstOther = leafTopics.find(
                                            (t) => t.id !== topic.id
                                          );
                                          setMergeTargetId(firstOther?.id || "");
                                        }}
                                        aria-label={`Merge ${topic.title}`}
                                        className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-text-muted hover:text-text"
                                      >
                                        <GitMerge className="h-3.5 w-3.5" />
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => handleDelete(topic)}
                                      aria-label={`Delete ${topic.title}`}
                                      className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-text-muted hover:text-rose-400"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </button>
                                  </div>
                                </div>
                              )}

                              {splittingId === topic.id && (
                                <div className="mt-2 space-y-2 border-t border-border pt-2">
                                  <p className="text-xs font-medium text-text-muted">
                                    Split into two topics:
                                  </p>
                                  <input
                                    type="text"
                                    value={splitTitles[0]}
                                    onChange={(e) =>
                                      setSplitTitles([e.target.value, splitTitles[1]])
                                    }
                                    className="min-h-[44px] w-full rounded-xl border border-border bg-surface px-3 text-xs"
                                  />
                                  <input
                                    type="text"
                                    value={splitTitles[1]}
                                    onChange={(e) =>
                                      setSplitTitles([splitTitles[0], e.target.value])
                                    }
                                    className="min-h-[44px] w-full rounded-xl border border-border bg-surface px-3 text-xs"
                                  />
                                  <div className="flex gap-2">
                                    <button
                                      type="button"
                                      onClick={() => handleSplitSubmit(topic.id)}
                                      className="min-h-[44px] rounded-xl bg-accent px-3 text-xs font-semibold text-accent-fg"
                                    >
                                      Confirm Split
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setSplittingId(null)}
                                      className="min-h-[44px] rounded-xl border border-border px-3 text-xs text-text-muted"
                                    >
                                      Cancel
                                    </button>
                                  </div>
                                </div>
                              )}

                              {mergingId === topic.id && (
                                <div className="mt-2 space-y-2 border-t border-border pt-2">
                                  <p className="text-xs font-medium text-text-muted">
                                    Merge &quot;{topic.title}&quot; into:
                                  </p>
                                  <select
                                    value={mergeTargetId}
                                    onChange={(e) => setMergeTargetId(e.target.value)}
                                    className="min-h-[44px] w-full rounded-xl border border-border bg-surface px-3 text-xs"
                                  >
                                    {leafTopics
                                      .filter((t) => t.id !== topic.id)
                                      .map((t) => (
                                        <option key={t.id} value={t.id}>
                                          {t.title}
                                        </option>
                                      ))}
                                  </select>
                                  <div className="flex gap-2">
                                    <button
                                      type="button"
                                      onClick={() => handleMergeSubmit(topic.id)}
                                      className="min-h-[44px] rounded-xl bg-accent px-3 text-xs font-semibold text-accent-fg"
                                    >
                                      Confirm Merge
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setMergingId(null)}
                                      className="min-h-[44px] rounded-xl border border-border px-3 text-xs text-text-muted"
                                    >
                                      Cancel
                                    </button>
                                  </div>
                                </div>
                              )}
                            </li>
                          ))}
                        </ul>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
