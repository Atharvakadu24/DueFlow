import type { ReactNode } from "react";
import Link from "next/link";
import { Logo } from "@/components/brand/logo";
import { ThemeToggle } from "@/components/shell/theme-toggle";

interface AuthShellProps {
  readonly mode: "signin" | "signup";
  readonly children: ReactNode;
}

export function AuthShell({ mode, children }: AuthShellProps) {
  const isSignIn = mode === "signin";

  return (
    <div className="grid min-h-screen w-full bg-[#F4F3EF] text-[#171614] lg:grid-cols-[1.08fr_0.92fr] dark:bg-[#121110] dark:text-[#EDEBE6]">
      {/* Left: Full-height Living Ledger editorial showcase */}
      <aside
        aria-label="Dueflow overview"
        className="relative hidden flex-col justify-between overflow-hidden border-r border-[#2E2C29] bg-[#171614] px-10 py-10 text-[#EDEBE6] lg:flex xl:px-16 xl:py-12"
      >
        {/* Subtle ledger grid */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-20"
          style={{
            backgroundImage:
              "linear-gradient(to right, rgba(237, 235, 230, 0.08) 1px, transparent 1px), linear-gradient(to bottom, rgba(237, 235, 230, 0.08) 1px, transparent 1px)",
            backgroundSize: "56px 56px",
          }}
        />

        {/* Top brand */}
        <div className="relative z-10 flex items-center justify-between gap-4">
          <Link
            href="/"
            aria-label="Dueflow home"
            className="dueflow-float inline-flex items-center text-[#EDEBE6] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#EDEBE6]"
          >
            <Logo variant="full" size={34} wordmarkClassName="text-2xl" />
          </Link>
          <span className="inline-flex items-center gap-2 rounded-[2px] border border-[#2E2C29] bg-[#1F1E1C] px-3 py-1 font-mono text-[11px] uppercase tracking-wider text-[#E8A317]">
            <span
              aria-hidden="true"
              className="dueflow-signal-pulse inline-block h-1.5 w-1.5 rounded-full bg-[#E8A317]"
            />
            The Living Ledger
          </span>
        </div>

        {/* Center editorial + animated chart */}
        <div className="relative z-10 my-auto space-y-8 py-10">
          <div className="space-y-4">
            <h1 className="max-w-xl font-display text-4xl font-semibold leading-[1.08] tracking-tight text-[#EDEBE6] xl:text-5xl">
              {isSignIn
                ? "See your cash gap before it happens."
                : "Turn your receivables ledger into a 56-day forecast."}
            </h1>
            <p className="max-w-lg text-base leading-relaxed text-[#9C9890] xl:text-lg">
              Probabilistic cash-flow simulation, invoice chase prioritisation, and deterministic
              bank reconciliation — built for finance teams.
            </p>
          </div>

          {/* Animated Living Ledger forecast panel */}
          <div
            aria-hidden="true"
            className="dueflow-card-enter max-w-xl rounded-[4px] border border-[#2E2C29] bg-[#1F1E1C] p-6 xl:p-7"
          >
            <div className="flex items-center justify-between border-b border-[#2E2C29] pb-3.5 font-mono text-xs uppercase tracking-wider text-[#9C9890]">
              <span>8-Week Runway Projection</span>
              <span className="text-[#E8A317]">P10 · P50 · P90</span>
            </div>

            <svg viewBox="0 0 460 132" className="mt-4 h-32 w-full text-[#EDEBE6]" fill="none">
              {/* Buffer threshold */}
              <line
                x1="0"
                y1="94"
                x2="460"
                y2="94"
                stroke="#EDEBE6"
                strokeOpacity="0.22"
                strokeDasharray="5 5"
              />
              {/* P10-P90 uncertainty fan */}
              <path
                d="M10 74 C 110 66, 215 48, 315 32 L 450 18 L 450 86 C 335 88, 220 104, 10 74 Z"
                fill="#EDEBE6"
                fillOpacity="0.07"
              />
              {/* Secondary sample paths */}
              <path
                d="M10 74 C 95 72, 185 88, 275 74 C 345 64, 398 62, 450 56"
                stroke="#EDEBE6"
                strokeOpacity="0.22"
                strokeWidth="1.25"
              />
              <path
                d="M10 74 C 105 64, 200 44, 300 34 C 365 28, 410 24, 450 22"
                stroke="#EDEBE6"
                strokeOpacity="0.22"
                strokeWidth="1.25"
              />
              {/* Animated median ink path */}
              <path
                d="M10 74 C 92 70, 172 82, 250 62 C 320 44, 385 40, 450 32"
                stroke="#EDEBE6"
                strokeWidth="2.5"
                strokeLinecap="round"
                className="dueflow-path-animate"
              />
              {/* Signal highlight dot */}
              <circle cx="250" cy="62" r="5" fill="#E8A317" className="dueflow-signal-pulse" />
            </svg>

            <div className="mt-4 grid grid-cols-3 gap-4 border-t border-[#2E2C29] pt-4">
              <div>
                <p className="font-mono text-[11px] uppercase tracking-wider text-[#9C9890]">
                  Horizon
                </p>
                <p className="mt-0.5 font-mono text-base font-semibold text-[#EDEBE6]">56 Days</p>
              </div>
              <div>
                <p className="font-mono text-[11px] uppercase tracking-wider text-[#9C9890]">
                  Precision
                </p>
                <p className="mt-0.5 font-mono text-base font-semibold text-[#EDEBE6]">
                  Integer Paise
                </p>
              </div>
              <div>
                <p className="font-mono text-[11px] uppercase tracking-wider text-[#9C9890]">
                  Priority
                </p>
                <p className="mt-0.5 font-mono text-base font-semibold text-[#E8A317]">
                  Shortfall First
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Bottom strip */}
        <div className="relative z-10 flex flex-wrap items-center justify-between gap-4 border-t border-[#2E2C29] pt-5 font-mono text-xs text-[#9C9890]">
          <span>1. Import CSV/XLSX · 2. Simulate Runway · 3. Prioritise Chase</span>
          <Link
            href="/demo"
            className="text-[#EDEBE6] underline decoration-[#E8A317] underline-offset-4 hover:text-[#E8A317]"
          >
            Explore synthetic demo →
          </Link>
        </div>
      </aside>

      {/* Right: Auth form column */}
      <div className="relative flex min-h-screen flex-col justify-between px-5 py-6 sm:px-10 lg:px-12 xl:px-16">
        <header className="flex items-center justify-between gap-3">
          <Link
            href="/"
            aria-label="Dueflow home"
            className="dueflow-float inline-flex items-center text-[#171614] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#171614] lg:hidden dark:text-[#EDEBE6] dark:focus-visible:outline-[#EDEBE6]"
          >
            <Logo variant="full" size={26} wordmarkClassName="text-xl" />
          </Link>

          <div className="ml-auto flex items-center gap-2.5">
            <Link
              href="/demo"
              className="rounded-[4px] border border-[#DBD8D0] bg-[#FCFBF8] px-3.5 py-2 text-xs font-medium text-[#171614] transition-colors hover:border-[#9C9890] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#171614] dark:border-[#2E2C29] dark:bg-[#1A1918] dark:text-[#EDEBE6] dark:hover:border-[#66625B] dark:focus-visible:outline-[#EDEBE6]"
            >
              Live demo
            </Link>
            <ThemeToggle />
          </div>
        </header>

        <main className="dueflow-card-enter my-auto flex w-full flex-col items-center justify-center py-8">
          <div className="w-full max-w-[460px]">{children}</div>
        </main>

        <footer className="text-center font-mono text-xs text-[#66625B] dark:text-[#9C9890]">
          Tenant-isolated PostgreSQL RLS · Human-reviewed collection drafts
        </footer>
      </div>
    </div>
  );
}
