"use client";

import Link from "next/link";

export default function AppError({
  reset,
}: {
  readonly error: Error & { digest?: string };
  readonly reset: () => void;
}) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-[#F4F3EF] px-4 text-[#171614] dark:bg-[#121110] dark:text-[#EDEBE6]">
      <div className="w-full max-w-md rounded-[4px] border border-[#DBD8D0] bg-[#FCFBF8] p-6 dark:border-[#2E2C29] dark:bg-[#1A1918]">
        <p className="font-mono text-[10px] uppercase tracking-wider text-[#DC2626] dark:text-[#EF4444]">
          Application error
        </p>
        <h1 className="mt-1 font-display text-xl font-semibold">
          Something went wrong while loading this ledger view
        </h1>
        <p className="mt-2 text-xs leading-relaxed text-[#66625B] dark:text-[#9C9890]">
          No financial records were modified. Retry loading the page or return to the Runway
          dashboard.
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => reset()}
            className="rounded-[4px] bg-[#171614] px-3.5 py-2 text-xs font-medium text-[#FCFBF8] dark:bg-[#EDEBE6] dark:text-[#121110]"
          >
            Try again
          </button>
          <Link
            href="/dashboard"
            className="rounded-[4px] border border-[#DBD8D0] bg-[#F4F3EF] px-3.5 py-2 text-xs font-medium text-[#171614] dark:border-[#2E2C29] dark:bg-[#121110] dark:text-[#EDEBE6]"
          >
            Back to Runway
          </Link>
        </div>
      </div>
    </div>
  );
}
