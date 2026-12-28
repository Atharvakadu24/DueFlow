export function PageSkeleton() {
  return (
    <div
      className="min-h-screen bg-[#F7F2E7] p-6 dark:bg-[#14110E]"
      aria-busy="true"
      aria-label="Loading ledger workspace"
    >
      <div className="mx-auto max-w-[1280px] space-y-6">
        <div className="h-8 w-64 animate-pulse rounded-[4px] bg-[#DDD3BF] dark:bg-[#362F26]" />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div
              key={i}
              className="h-24 animate-pulse rounded-[4px] border border-[#DDD3BF] bg-[#FFFCF5] dark:border-[#362F26] dark:bg-[#1E1A15]"
            />
          ))}
        </div>
        <div className="h-72 animate-pulse rounded-[4px] border border-[#DDD3BF] bg-[#FFFCF5] dark:border-[#362F26] dark:bg-[#1E1A15]" />
      </div>
    </div>
  );
}
