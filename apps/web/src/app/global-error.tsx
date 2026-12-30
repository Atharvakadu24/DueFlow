"use client";

export default function GlobalError({
  reset,
}: {
  readonly error: Error & { digest?: string };
  readonly reset: () => void;
}) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-[#F4F3EF] font-sans text-[#171614] antialiased dark:bg-[#121110] dark:text-[#EDEBE6]">
        <main
          role="alert"
          aria-labelledby="global-error-heading"
          className="flex min-h-screen items-center justify-center px-4 py-12"
        >
          <div className="w-full max-w-md rounded-[4px] border border-[#DBD8D0] bg-[#FCFBF8] p-6 dark:border-[#2E2C29] dark:bg-[#1A1918]">
            <p className="font-mono text-[10px] font-medium uppercase tracking-wider text-[#DC2626] dark:text-[#EF4444]">
              Application error
            </p>
            <h1 id="global-error-heading" className="mt-1 text-xl font-semibold tracking-tight">
              Something went wrong while loading Dueflow
            </h1>
            <p className="mt-2 text-xs leading-relaxed text-[#66625B] dark:text-[#9C9890]">
              No financial records were modified. Retry loading the application or return to the
              Runway dashboard.
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => reset()}
                className="rounded-[4px] bg-[#171614] px-3.5 py-2 text-xs font-medium text-[#FCFBF8] transition hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#171614] dark:bg-[#EDEBE6] dark:text-[#121110] dark:focus-visible:outline-[#EDEBE6]"
              >
                Try again
              </button>
              <a
                href="/dashboard"
                className="rounded-[4px] border border-[#DBD8D0] bg-[#F4F3EF] px-3.5 py-2 text-xs font-medium text-[#171614] transition hover:border-[#9C9890] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#171614] dark:border-[#2E2C29] dark:bg-[#121110] dark:text-[#EDEBE6] dark:focus-visible:outline-[#EDEBE6]"
              >
                Back to Runway
              </a>
            </div>
          </div>
        </main>
      </body>
    </html>
  );
}
