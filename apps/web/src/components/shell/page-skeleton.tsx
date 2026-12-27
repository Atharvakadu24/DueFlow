export function PageSkeleton() {
  return (
    <div
      className="min-h-screen bg-slate-50 p-6 dark:bg-[#070B14]"
      aria-busy="true"
      aria-label="Loading workspace"
    >
      <div className="mx-auto max-w-[1280px] space-y-6">
        <div className="h-8 w-64 animate-pulse rounded-lg bg-slate-200 dark:bg-slate-800" />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div
              key={i}
              className="h-24 animate-pulse rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-[#0E1524]"
            />
          ))}
        </div>
        <div className="h-72 animate-pulse rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-[#0E1524]" />
      </div>
    </div>
  );
}
