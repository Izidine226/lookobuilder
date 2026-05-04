import { Skeleton } from '@/components/ui/skeleton';

export default function Loading() {
  return (
    <div className="mx-auto flex max-w-7xl gap-4 p-6">
      {/* SceneNavSidebar */}
      <aside className="hidden w-[260px] shrink-0 flex-col gap-2 rounded-lg border p-3 lg:flex">
        <Skeleton className="h-3 w-16" />
        <Skeleton className="h-5 w-32" />
        <div className="mt-2 space-y-2">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="flex gap-2 rounded-md border p-2">
              <Skeleton className="size-14 shrink-0 rounded" />
              <div className="flex-1 space-y-1.5">
                <Skeleton className="h-3 w-3/4" />
                <Skeleton className="h-3 w-12" />
              </div>
            </div>
          ))}
        </div>
      </aside>

      <div className="min-w-0 flex-1">
        {/* Header */}
        <header className="mb-4 flex flex-wrap items-center gap-2">
          <Skeleton className="h-8 w-20" />
          <Skeleton className="h-8 w-28" />
          <Skeleton className="h-6 w-16" />
          <Skeleton className="h-8 w-24" />
          <div className="min-w-0 flex-1 space-y-1.5">
            <Skeleton className="h-7 w-2/3" />
            <Skeleton className="h-3 w-40" />
          </div>
          <Skeleton className="h-9 w-32" />
        </header>

        {/* Adapter trigger */}
        <div className="mt-2">
          <Skeleton className="h-9 w-56" />
        </div>

        {/* Action / Dialogue / Library */}
        <div className="mt-3 grid gap-4 md:grid-cols-[1fr_1fr_280px]">
          <CardSkeleton textareaRows={10} withChips />
          <CardSkeleton textareaRows={14} />
          <div className="space-y-3 rounded-lg border p-4">
            <Skeleton className="h-5 w-32" />
            <Skeleton className="h-3 w-full" />
            <div className="flex gap-2">
              <Skeleton className="h-7 w-14" />
              <Skeleton className="h-7 w-14" />
              <Skeleton className="h-7 w-14" />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Skeleton className="aspect-square" />
              <Skeleton className="aspect-square" />
              <Skeleton className="aspect-square" />
              <Skeleton className="aspect-square" />
            </div>
          </div>
        </div>

        {/* AI helpers row */}
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <Skeleton className="h-9 w-52" />
          <Skeleton className="h-9 w-60" />
        </div>

        {/* Phase 1 — start + end keyframes */}
        <div className="mt-4 grid gap-3 lg:grid-cols-2">
          <FramePanelSkeleton />
          <FramePanelSkeleton />
        </div>

        {/* Phase 2 — video panel */}
        <div className="mt-4 rounded-lg border p-4">
          <div className="mb-3 flex items-start justify-between gap-3">
            <div className="space-y-1.5">
              <Skeleton className="h-5 w-44" />
              <Skeleton className="h-3 w-72" />
            </div>
            <div className="flex items-center gap-2">
              <Skeleton className="h-8 w-28" />
              <Skeleton className="h-8 w-24" />
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-[auto_1fr]">
            <div className="flex gap-2">
              <Skeleton className="aspect-[9/16] w-16" />
              <Skeleton className="aspect-[9/16] w-16" />
            </div>
            <Skeleton className="h-20 w-full" />
          </div>
          <Skeleton className="mx-auto mt-3 aspect-[9/16] w-full max-w-[320px]" />
        </div>

        {/* Omni preview */}
        <div className="mt-4 rounded-lg border p-4">
          <Skeleton className="mb-2 h-5 w-40" />
          <Skeleton className="h-24 w-full" />
        </div>
      </div>
    </div>
  );
}

function CardSkeleton({
  textareaRows,
  withChips,
}: {
  textareaRows: number;
  withChips?: boolean;
}) {
  return (
    <div className="space-y-3 rounded-lg border p-4">
      <div className="flex items-start justify-between gap-2">
        <div className="space-y-1.5">
          <Skeleton className="h-5 w-28" />
          <Skeleton className="h-3 w-56" />
        </div>
        <Skeleton className="h-7 w-20" />
      </div>
      <Skeleton style={{ height: `${textareaRows * 1.5}rem` }} />
      <Skeleton className="h-7 w-32" />
      {withChips && (
        <div className="flex flex-wrap gap-1">
          {Array.from({ length: 11 }).map((_, i) => (
            <Skeleton key={i} className="h-7 w-20" />
          ))}
        </div>
      )}
    </div>
  );
}

function FramePanelSkeleton() {
  return (
    <div className="space-y-3 rounded-lg border p-4">
      <Skeleton className="h-5 w-40" />
      <Skeleton className="h-3 w-64" />
      <div className="flex flex-wrap items-center gap-2">
        <Skeleton className="h-9 w-44" />
        <Skeleton className="h-9 w-40" />
        <Skeleton className="h-9 w-28" />
      </div>
      <Skeleton className="h-9 w-32" />
      <Skeleton className="h-24 w-full" />
      <div className="grid grid-cols-4 gap-2">
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="aspect-[9/16]" />
        ))}
      </div>
    </div>
  );
}
