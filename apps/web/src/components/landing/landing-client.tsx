"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { Logo } from "@/components/brand/logo";
import { DarkRunwayChart } from "@/components/demo/dark-runway-chart";
import type { DemoWorkerRequest, DemoWorkerResponse } from "@/lib/demo/forecast.worker";
import { runSyntheticDemoScenario, type DemoSimulationOutput } from "@/lib/demo/synthetic-demo";
import { formatInrFromPaise } from "@/lib/format";

interface LandingClientProps {
  readonly initialData: DemoSimulationOutput;
}

export function LandingClient({ initialData }: LandingClientProps) {
  const [proofData, setProofData] = useState<DemoSimulationOutput>(initialData);
  const [extraDelayDays, setExtraDelayDays] = useState(0);
  const [isComputing, setIsComputing] = useState(false);
  const [heroInView, setHeroInView] = useState(true);

  const heroChartRef = useRef<HTMLDivElement | null>(null);
  const workerRef = useRef<Worker | null>(null);
  const requestIdRef = useRef(0);

  useEffect(() => {
    const el = heroChartRef.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (entry) {
          setHeroInView(entry.isIntersecting);
        }
      },
      { threshold: 0.1 },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (typeof Worker === "undefined") {
      return;
    }
    const worker = new Worker(new URL("../../lib/demo/forecast.worker.ts", import.meta.url));
    worker.onmessage = (event: MessageEvent<DemoWorkerResponse>) => {
      if (event.data.requestId === requestIdRef.current) {
        setProofData(event.data.output);
        setIsComputing(false);
      }
    };
    workerRef.current = worker;
    return () => {
      worker.terminate();
      workerRef.current = null;
    };
  }, []);

  function handleDelayChange(days: number) {
    setExtraDelayDays(days);
    const reqId = ++requestIdRef.current;
    setIsComputing(true);

    const params = { biggestCustomerExtraDelayDays: days };
    if (workerRef.current) {
      const payload: DemoWorkerRequest = { requestId: reqId, params };
      workerRef.current.postMessage(payload);
      return;
    }

    setProofData(runSyntheticDemoScenario(params));
    setIsComputing(false);
  }

  const baselineRiskPct = initialData.horizonBreachProbability * 100;
  const currentRiskPct = proofData.horizonBreachProbability * 100;
  const riskDeltaPoints = Math.round(currentRiskPct - baselineRiskPct);
  const riskDeltaText =
    riskDeltaPoints > 0
      ? `shortfall risk up ${riskDeltaPoints} points`
      : riskDeltaPoints < 0
        ? `shortfall risk down ${Math.abs(riskDeltaPoints)} points`
        : "no change in shortfall risk";

  return (
    <div className="min-h-screen bg-[#121110] text-[#EDEBE6]">
      <header className="border-b border-[#2E2C29]">
        <div className="mx-auto flex max-w-[1280px] items-center justify-between gap-4 px-4 py-4 sm:px-6">
          <Link
            href="/"
            aria-label="Dueflow home"
            className="inline-flex items-center text-[#EDEBE6] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#EDEBE6]"
          >
            <Logo variant="full" size={22} wordmarkClassName="text-lg" />
          </Link>

          <nav className="flex items-center gap-3" aria-label="Primary navigation">
            <Link
              href="/demo"
              className="rounded-[4px] border border-[#2E2C29] px-3 py-1.5 text-sm font-medium text-[#EDEBE6] hover:border-[#9C9890] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#EDEBE6]"
            >
              Live Demo
            </Link>
            <Link
              href="/login"
              className="rounded-[4px] bg-[#EDEBE6] px-3.5 py-1.5 text-sm font-semibold text-[#121110] hover:bg-[#DBD8D0] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#EDEBE6]"
            >
              Sign in
            </Link>
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-[1280px] space-y-20 px-4 py-12 sm:px-6 sm:py-16">
        {/* 1. Hero */}
        <section className="grid items-center gap-10 lg:grid-cols-2">
          <div className="space-y-6">
            <p className="inline-block rounded-[2px] border border-[#E8A317]/40 bg-[#1A1918] px-2.5 py-1 font-mono text-xs uppercase tracking-wider text-[#E8A317]">
              The Living Ledger
            </p>
            <h1 className="font-display text-4xl font-semibold tracking-tight text-[#EDEBE6] sm:text-5xl">
              See your cash gap before it happens.
            </h1>
            <p className="max-w-xl text-base leading-relaxed text-[#9C9890]">
              Start with your account book of money owed. Dueflow turns historical receipts into
              payment curves, curves into thousands of possible outcomes, and settles them into an
              8-week range with one clear name to chase.
            </p>
            <div className="flex flex-wrap gap-3">
              <Link
                href="/demo"
                className="rounded-[4px] bg-[#EDEBE6] px-5 py-2.5 text-sm font-semibold text-[#121110] hover:bg-[#DBD8D0] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#EDEBE6]"
              >
                Try the live demo
              </Link>
              <Link
                href="/login"
                className="rounded-[4px] border border-[#2E2C29] bg-[#1A1918] px-5 py-2.5 text-sm font-medium text-[#EDEBE6] hover:border-[#9C9890] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#EDEBE6]"
              >
                Sign in
              </Link>
            </div>
          </div>

          <div
            ref={heroChartRef}
            className="rounded-[4px] border border-[#2E2C29] bg-[#1A1918] p-5"
          >
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-[#2E2C29] pb-3">
              <span className="font-mono text-xs text-[#EDEBE6]">
                Based on {initialData.simulations.toLocaleString("en-IN")} possible outcomes
              </span>
              <span
                className={`font-mono text-xs font-semibold ${
                  initialData.horizonBreachProbability > 0.25 ? "text-[#EF6A54]" : "text-[#8DBB76]"
                }`}
              >
                Falling below your buffer: {(initialData.horizonBreachProbability * 100).toFixed(1)}
                %
              </span>
            </div>
            <DarkRunwayChart
              asOfDate={initialData.asOfDate}
              openingCashPaise={initialData.openingCashPaise}
              cashBufferPaise={initialData.cashBufferPaise}
              weeklyForecast={initialData.weeklyForecast}
              samplePaths={initialData.heroSamplePaths}
              animatePaths
              isInView={heroInView}
            />
          </div>
        </section>

        {/* 2. Interactive Proof (Full width) */}
        <section
          aria-labelledby="interactive-proof-heading"
          className="rounded-[4px] border border-[#2E2C29] bg-[#1A1918] p-6 sm:p-8"
        >
          <div className="space-y-4">
            <div className="flex flex-wrap items-baseline justify-between gap-4">
              <div>
                <h2
                  id="interactive-proof-heading"
                  className="font-display text-2xl font-semibold tracking-tight text-[#EDEBE6]"
                >
                  Stress-test your biggest customer
                </h2>
                <p className="mt-1 text-sm text-[#9C9890]">
                  Delay receipts from{" "}
                  <span className="font-medium text-[#EDEBE6]">
                    {proofData.biggestCustomer.customerName}
                  </span>{" "}
                  ({formatInrFromPaise(proofData.biggestCustomer.totalOutstandingPaise)} open) and
                  watch the Dueflow forecast recalculate against the grey ghost baseline.
                </p>
              </div>
              <p
                className={`font-mono text-sm font-semibold ${
                  riskDeltaPoints > 0
                    ? "text-[#EF6A54]"
                    : riskDeltaPoints < 0
                      ? "text-[#8DBB76]"
                      : "text-[#9C9890]"
                }`}
              >
                {riskDeltaText}
              </p>
            </div>

            <div className="w-full space-y-2 border-y border-[#2E2C29] py-4">
              <div className="flex items-center justify-between text-sm">
                <label htmlFor="landing-delay-slider" className="font-medium text-[#EDEBE6]">
                  Extra days late:{" "}
                  <span className="font-mono text-[#E8A317]">{extraDelayDays} days</span>
                </label>
                {isComputing ? (
                  <span className="font-mono text-xs text-[#E8A317]">Updating...</span>
                ) : (
                  <span className="font-mono text-xs text-[#9C9890]">0 to 45 days</span>
                )}
              </div>
              <input
                id="landing-delay-slider"
                type="range"
                min={0}
                max={45}
                value={extraDelayDays}
                onChange={(e) => handleDelayChange(Number(e.target.value))}
                className="w-full accent-[#E8A317]"
              />
            </div>
          </div>

          <div className="mt-6 grid divide-y divide-[#2E2C29] rounded-[4px] border border-[#2E2C29] bg-[#121110] sm:grid-cols-3 sm:divide-x sm:divide-y-0">
            <div className="p-4">
              <p className="text-xs text-[#9C9890]">Falling below your buffer</p>
              <p
                className={`mt-1 font-mono text-2xl font-semibold tabular-nums ${
                  proofData.horizonBreachProbability > 0.25 ? "text-[#EF6A54]" : "text-[#8DBB76]"
                }`}
              >
                {(proofData.horizonBreachProbability * 100).toFixed(1)}%
              </p>
            </div>
            <div className="p-4">
              <p className="text-xs text-[#9C9890]">Expected Shortfall</p>
              <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-[#EDEBE6]">
                {formatInrFromPaise(proofData.expectedShortfallPaise)}
              </p>
            </div>
            <div className="p-4">
              <p className="text-xs text-[#9C9890]">Customer to chase first</p>
              <p className="mt-1 text-sm font-semibold text-[#E8A317]">
                {proofData.chaseItems[0]
                  ? `${proofData.chaseItems[0].customerName}: cuts expected shortfall by ${formatInrFromPaise(proofData.chaseItems[0].marginalShortfallReductionPaise)}`
                  : "Buffer covered"}
              </p>
            </div>
          </div>

          <div className="mt-6">
            <DarkRunwayChart
              asOfDate={proofData.asOfDate}
              openingCashPaise={proofData.openingCashPaise}
              cashBufferPaise={proofData.cashBufferPaise}
              weeklyForecast={proofData.weeklyForecast}
              ghostForecast={extraDelayDays > 0 ? initialData.weeklyForecast : undefined}
            />
          </div>
        </section>

        {/* 3. Problem: Struck-through due date vs likely payment date */}
        <section aria-labelledby="problem-heading" className="space-y-6">
          <div className="max-w-2xl space-y-2">
            <h2 id="problem-heading" className="font-display text-2xl font-semibold tracking-tight">
              Due dates are not payment dates
            </h2>
            <p className="text-sm text-[#9C9890]">
              An account book records when an invoice is due. Reality writes a different date beside
              it—pushing collections weeks past terms while payroll and supplier bills stay fixed.
            </p>
          </div>

          <div className="overflow-x-auto rounded-[4px] border border-[#2E2C29] bg-[#1A1918]">
            <table className="min-w-full divide-y divide-[#2E2C29] text-left text-xs">
              <thead className="bg-[#121110] text-[#9C9890]">
                <tr>
                  <th className="px-4 py-3 font-medium">Ledger Entry</th>
                  <th className="px-4 py-3 font-medium">Contract Due Date</th>
                  <th className="px-4 py-3 font-medium">Likely Payment Date</th>
                  <th className="px-4 py-3 text-right font-medium">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#2E2C29]">
                <tr>
                  <td className="px-4 py-3 font-medium text-[#EDEBE6]">
                    INV-1042 · Titan Industries
                  </td>
                  <td className="px-4 py-3 font-mono text-[#9C9890] line-through decoration-[#EF6A54]">
                    12 Dec 2026
                  </td>
                  <td className="px-4 py-3 font-mono font-semibold text-[#E8A317]">
                    3 Jan 2027 (median +22d)
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums text-[#EDEBE6]">
                    ₹1,33,407
                  </td>
                </tr>
                <tr>
                  <td className="px-4 py-3 font-medium text-[#EDEBE6]">
                    INV-1051 · Zenith Fasteners
                  </td>
                  <td className="px-4 py-3 font-mono text-[#9C9890] line-through decoration-[#EF6A54]">
                    27 Dec 2026
                  </td>
                  <td className="px-4 py-3 font-mono font-semibold text-[#8DBB76]">
                    29 Dec 2026 (median +2d)
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums text-[#EDEBE6]">
                    ₹1,37,358
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        {/* 4. How it works: 4 stages */}
        <section aria-labelledby="how-heading" className="space-y-6">
          <h2 id="how-heading" className="font-display text-2xl font-semibold tracking-tight">
            One invoice through four stages
          </h2>
          <div className="grid divide-y divide-[#2E2C29] rounded-[4px] border border-[#2E2C29] bg-[#1A1918] sm:grid-cols-2 sm:divide-x sm:divide-y-0 lg:grid-cols-4">
            <div className="p-6">
              <p className="font-mono text-xs text-[#E8A317]">01 · LEDGER</p>
              <h3 className="mt-2 font-display text-base font-semibold">
                Import invoices &amp; receipts
              </h3>
              <p className="mt-2 text-xs leading-relaxed text-[#9C9890]">
                Upload CSV or Excel ledgers in Indian rupee formats without overwriting manually
                edited entries.
              </p>
            </div>
            <div className="p-6">
              <p className="font-mono text-xs text-[#E8A317]">02 · PAYMENT CURVE</p>
              <h3 className="mt-2 font-display text-base font-semibold">Weighted survival curve</h3>
              <p className="mt-2 text-xs leading-relaxed text-[#9C9890]">
                Learn each customer&apos;s empirical payment timing, shrinking low-history accounts
                toward your business baseline.
              </p>
            </div>
            <div className="p-6">
              <p className="font-mono text-xs text-[#E8A317]">03 · SIMULATION</p>
              <h3 className="mt-2 font-display text-base font-semibold">Correlated Monte Carlo</h3>
              <p className="mt-2 text-xs leading-relaxed text-[#9C9890]">
                Run 5,000 correlated cash paths across 8 weeks against fixed bills and your minimum
                buffer.
              </p>
            </div>
            <div className="p-6">
              <p className="font-mono text-xs text-[#E8A317]">04 · CHASE LIST</p>
              <h3 className="mt-2 font-display text-base font-semibold">Ranked collection queue</h3>
              <p className="mt-2 text-xs leading-relaxed text-[#9C9890]">
                Prioritise by expected shortfall reduction and draft messages for mandatory human
                review.
              </p>
            </div>
          </div>
        </section>

        {/* 5. Product Tour */}
        <section aria-labelledby="tour-heading" className="space-y-6">
          <div className="space-y-2">
            <h2 id="tour-heading" className="font-display text-2xl font-semibold tracking-tight">
              Product tour
            </h2>
            <p className="text-sm text-[#9C9890]">
              Screenshots captured from the running Dueflow application using synthetic data.
            </p>
          </div>
          <div className="grid gap-6 lg:grid-cols-3">
            <figure className="overflow-hidden rounded-[4px] border border-[#2E2C29] bg-[#1A1918]">
              <Image
                src="/tour/runway.png"
                alt="Dueflow 8-week cash runway projection"
                width={1280}
                height={800}
                className="aspect-[16/10] w-full object-cover object-top"
              />
              <figcaption className="border-t border-[#2E2C29] p-4 text-xs text-[#9C9890]">
                <span className="font-semibold text-[#EDEBE6]">Runway:</span> Bad, likely, and good
                case cash range against your configured buffer.
              </figcaption>
            </figure>
            <figure className="overflow-hidden rounded-[4px] border border-[#2E2C29] bg-[#1A1918]">
              <Image
                src="/tour/chase.png"
                alt="Dueflow probabilistic invoice chase queue"
                width={1280}
                height={800}
                className="aspect-[16/10] w-full object-cover object-top"
              />
              <figcaption className="border-t border-[#2E2C29] p-4 text-xs text-[#9C9890]">
                <span className="font-semibold text-[#EDEBE6]">Chase Queue:</span> Ranked by
                expected shortfall reduction with non-mutating what-if simulation.
              </figcaption>
            </figure>
            <figure className="overflow-hidden rounded-[4px] border border-[#2E2C29] bg-[#1A1918]">
              <Image
                src="/tour/draft.png"
                alt="Dueflow collection message draft with mandatory human review"
                width={1280}
                height={800}
                className="aspect-[16/10] w-full object-cover object-top"
              />
              <figcaption className="border-t border-[#2E2C29] p-4 text-xs text-[#9C9890]">
                <span className="font-semibold text-[#EDEBE6]">Human-Reviewed Drafts:</span>{" "}
                Editable email, WhatsApp, and phone scripts—never sent automatically.
              </figcaption>
            </figure>
          </div>
        </section>

        {/* 6. Under the hood: Ledger-style architecture */}
        <section aria-labelledby="hood-heading" className="space-y-6">
          <h2 id="hood-heading" className="font-display text-2xl font-semibold tracking-tight">
            Under the hood
          </h2>
          <div className="divide-y divide-[#2E2C29] rounded-[4px] border border-[#2E2C29] bg-[#1A1918]">
            <div className="grid gap-4 p-5 sm:grid-cols-4">
              <div className="font-mono text-xs font-semibold text-[#E8A317]">MONTE CARLO</div>
              <div className="text-xs leading-relaxed text-[#9C9890] sm:col-span-3">
                Gaussian copula correlation across customer invoices in pure TypeScript
                integer-paise arithmetic—zero floating-point currency drift.
              </div>
            </div>
            <div className="grid gap-4 p-5 sm:grid-cols-4">
              <div className="font-mono text-xs font-semibold text-[#E8A317]">SURVIVAL CURVES</div>
              <div className="text-xs leading-relaxed text-[#9C9890] sm:col-span-3">
                Recency-weighted Kaplan–Meier estimator with empirical Bayes shrinkage for
                low-history customers and proper right-censoring.
              </div>
            </div>
            <div className="grid gap-4 p-5 sm:grid-cols-4">
              <div className="font-mono text-xs font-semibold text-[#E8A317]">
                ROW-LEVEL SECURITY
              </div>
              <div className="text-xs leading-relaxed text-[#9C9890] sm:col-span-3">
                Multi-tenant PostgreSQL RLS policies, composite foreign keys, atomic RPC commits,
                and least-privilege authenticated grants.
              </div>
            </div>
            <div className="grid gap-4 p-5 sm:grid-cols-4">
              <div className="font-mono text-xs font-semibold text-[#E8A317]">
                DETERMINISTIC TESTS
              </div>
              <div className="text-xs leading-relaxed text-[#9C9890] sm:col-span-3">
                Seeded synthetic ledgers, Vitest unit suites, and transactional pgTAP assertions
                verified against PostgreSQL.
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* 7. Honesty & Final CTA Footer */}
      <footer className="border-t border-[#2E2C29] bg-[#1A1918]/60">
        <div className="mx-auto max-w-[1280px] space-y-6 px-4 py-10 sm:px-6">
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-[4px] border border-[#2E2C29] bg-[#121110] p-6">
            <div>
              <p className="font-display text-lg font-semibold text-[#EDEBE6]">
                See how the ledger behaves on a realistic distributor portfolio
              </p>
              <p className="mt-1 text-xs text-[#9C9890]">
                Deterministic seeded data, no login required, zero database writes.
              </p>
            </div>
            <Link
              href="/demo"
              className="rounded-[4px] bg-[#EDEBE6] px-5 py-2.5 text-sm font-semibold text-[#121110] hover:bg-[#DBD8D0] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#EDEBE6]"
            >
              Try the live demo
            </Link>
          </div>

          <div className="rounded-[4px] border border-[#2E2C29] bg-[#121110] p-4 text-xs leading-relaxed text-[#9C9890]">
            <p className="font-semibold text-[#EDEBE6]">Disclosure &amp; Limits of Forecasts</p>
            <p className="mt-1">
              All numbers shown on the landing page and public{" "}
              <Link href="/demo" className="text-[#E8A317] underline">
                /demo
              </Link>{" "}
              come from a seeded synthetic ledger. Cash-flow projections and chase rankings are
              probabilistic estimates based on configured assumptions (such as 50% chase-success
              probability and 180-day recency weighting) and have not been empirically backtested on
              live customer portfolios.
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 text-xs text-[#9C9890]">
            <span className="inline-flex items-center gap-2 text-[#EDEBE6]">
              <Logo variant="full" size={16} wordmarkClassName="text-xs font-medium" />
              <span className="text-[#9C9890]">· The Living Ledger</span>
            </span>
            <a
              href="https://github.com/Atharvakadu24/DueFlow"
              target="_blank"
              rel="noreferrer"
              className="hover:text-[#EDEBE6]"
            >
              GitHub
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
