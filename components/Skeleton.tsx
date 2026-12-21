// Grey placeholder shapes shown while a screen's first data loads, so the
// layout appears at once instead of a "Loading…" line that then jumps.
// Only used when nothing is saved on the phone yet (see lib/cache.ts).

export function SkeletonBlock({ className = "" }: { className?: string }) {
  return <div aria-hidden className={"animate-pulse rounded-xl bg-raised2 " + className} />;
}

/** A column of card-shaped rows, like the Plans or Cards lists. */
export function ListSkeleton({ rows = 4, label = "Loading" }: { rows?: number; label?: string }) {
  return (
    <div role="status" aria-label={label} className="space-y-2">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="card p-3 flex items-center justify-between gap-3">
          <div className="flex-1 min-w-0 space-y-2">
            <SkeletonBlock className="h-4 w-2/3" />
            <SkeletonBlock className="h-3 w-1/3" />
          </div>
          <SkeletonBlock className="h-10 w-16 rounded-full" />
        </div>
      ))}
    </div>
  );
}

/** The whole app before the saved sign-in has been read: header bar + a few cards. */
export function AppSkeleton() {
  return (
    <div role="status" aria-label="Loading" className="max-w-3xl mx-auto px-4"
      style={{ paddingTop: "max(0.75rem, env(safe-area-inset-top))" }}>
      <div className="flex items-center justify-between h-11 mb-4">
        <SkeletonBlock className="h-8 w-24" />
        <SkeletonBlock className="h-11 w-11 rounded-full" />
      </div>
      <div className="space-y-4">
        <SkeletonBlock className="h-24 rounded-[24px]" />
        <SkeletonBlock className="h-64 rounded-[20px]" />
        <SkeletonBlock className="h-16 rounded-[20px]" />
      </div>
    </div>
  );
}
