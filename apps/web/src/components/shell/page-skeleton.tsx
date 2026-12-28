export function PageSkeleton() {
  return (
    <div
      className="min-h-screen bg-[#F4F3EF] p-6 dark:bg-[#121110]"
      aria-busy="true"
      aria-label="Loading ledger workspace"
    >
      <div className="mx-auto max-w-[1280px] space-y-6">
        <div className="h-8 w-64 animate-pulse rounded-[4px] bg-[#DBD8D0] dark:bg-[#2E2C29]" />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div
              key={i}
              className="h-24 animate-pulse rounded-[4px] border border-[#DBD8D0] bg-[#FCFBF8] dark:border-[#2E2C29] dark:bg-[#1A1918]"
            />
          ))}
        </div>
        <div className="h-72 animate-pulse rounded-[4px] border border-[#DBD8D0] bg-[#FCFBF8] dark:border-[#2E2C29] dark:bg-[#1A1918]" />
      </div>
    </div>
  );
}
