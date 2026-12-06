export function PageSkeleton() {
  return (
    <div
      className="mx-auto flex w-full max-w-lg flex-1 flex-col gap-4 px-4 py-6"
      aria-busy="true"
      aria-label="Loading StudyReels"
    >
      <div className="flex items-center justify-between">
        <div className="h-7 w-36 animate-pulse rounded-lg bg-surface-elevated" />
        <div className="h-11 w-11 animate-pulse rounded-xl bg-surface-elevated" />
      </div>
      <div className="h-24 w-full animate-pulse rounded-2xl bg-surface" />
      <div className="h-24 w-full animate-pulse rounded-2xl bg-surface" />
      <div className="h-24 w-full animate-pulse rounded-2xl bg-surface" />
    </div>
  );
}
