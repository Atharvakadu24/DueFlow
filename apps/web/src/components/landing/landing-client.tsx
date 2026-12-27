"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { DarkRunwayChart } from "@/components/demo/dark-runway-chart";
import type { DemoWorkerRequest, DemoWorkerResponse } from "@/lib/demo/forecast.worker";
import { runSyntheticDemoScenario, type DemoSimulationOutput } from "@/lib/demo/synthetic-demo";

interface LandingClientProps {
  readonly initialData: DemoSimulationOutput;
}

function formatInr(paise: number): string {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(paise / 100);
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

  return (
    <div className="min-h-screen bg-[#070B14] text-[#E8EEF7]">
      <header className="border-b border-slate-800/80">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-4 sm:px-6">
          <Link
            href="/"
            className="text-lg font-semibold tracking-tight text-[#E8EEF7] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2DD4BF]"
          >
            Dueflow
          </Link>

          <nav className="flex items-center gap-3" aria-label="Primary navigation">
            <Link
              href="/demo"
              className="rounded-lg border border-slate-700 px-3 py-1.5 text-sm font-medium text-[#E8EEF7] hover:border-slate-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2DD4BF]"
            >
              Live Demo
            </Link>
            <Link
              href="/login"
              className="rounded-lg bg-[#2DD4BF] px-3.5 py-1.5 text-sm font-semibold text-[#070B14] hover:bg-[#5EEAD4] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2DD4BF]"
            >
              Sign in
            </Link>
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-20 px-4 py-12 sm:px-6 sm:py-16">
        {/* 1. Hero */}
        <section className="grid items-center gap-10 lg:grid-cols-2">
          <div className="space-y-6">
            <p className="inline-block rounded-full border border-[#2DD4BF]/30 bg-[#0E1524] px-3 py-1 text-xs font-medium text-[#2DD4BF]">
              Probabilistic Cash-Flow Intelligence
            </p>
            <h1 className="text-4xl font-semibold tracking-tight text-[#E8EEF7] sm:text-5xl">
              See your cash gap before it happens.
            </h1>
            <p className="max-w-xl text-base leading-relaxed text-[#8B98AE]">
              Dueflow models when customers actually pay using weighted survival curves and Monte
              Carlo simulation, then ranks which unpaid invoice to chase first to protect your cash
              buffer.
            </p>
            <div className="flex flex-wrap gap-3">
              <Link
                href="/demo"
                className="rounded-lg bg-[#2DD4BF] px-5 py-2.5 text-sm font-semibold text-[#070B14] hover:bg-[#5EEAD4] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2DD4BF]"
              >
                Try the live demo
              </Link>
              <Link
                href="/login"
                className="rounded-lg border border-slate-700 bg-[#0E1524] px-5 py-2.5 text-sm font-medium text-[#E8EEF7] hover:border-slate-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2DD4BF]"
              >
                Sign in
              </Link>
            </div>
          </div>

          <div
            ref={heroChartRef}
            className="rounded-2xl border border-slate-800 bg-[#0E1524] p-5 shadow-lg"
          >
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium text-[#E8EEF7]">
                8-Week Cash Runway ({initialData.simulations.toLocaleString("en-IN")} Engine Paths)
              </span>
              <span className="text-xs text-[#2DD4BF]">
                Breach risk: {(initialData.horizonBreachProbability * 100).toFixed(1)}%
              </span>
            </div>
            <DarkRunwayChart
              openingCashPaise={initialData.openingCashPaise}
              cashBufferPaise={initialData.cashBufferPaise}
              weeklyForecast={initialData.weeklyForecast}
              samplePaths={initialData.heroSamplePaths}
              animatePaths
              isInView={heroInView}
            />
          </div>
        </section>

        {/* 2. Interactive Proof */}
        <section
          aria-labelledby="interactive-proof-heading"
          className="rounded-2xl border border-slate-800 bg-[#0E1524] p-6 sm:p-8"
        >
          <div className="flex flex-wrap items-start justify-between gap-6">
            <div className="max-w-xl space-y-2">
              <h2
                id="interactive-proof-heading"
                className="text-2xl font-semibold tracking-tight text-[#E8EEF7]"
              >
                Interactive proof: stress-test your biggest customer
              </h2>
              <p className="text-sm text-[#8B98AE]">
                Slide to delay payments from{" "}
                <span className="font-medium text-[#E8EEF7]">
                  {proofData.biggestCustomer.customerName}
                </span>{" "}
                ({formatInr(proofData.biggestCustomer.totalOutstandingPaise)} open) and watch the
                actual <span className="font-mono text-[#E8EEF7]">@dueflow/engine</span> recalculate
                weekly P10–P90 cash and shortfall risk.
              </p>
            </div>

            <div className="w-full max-w-xs space-y-2">
              <div className="flex items-center justify-between text-sm">
                <label htmlFor="landing-delay-slider" className="font-medium text-[#E8EEF7]">
                  Biggest customer pays {extraDelayDays} days late
                </label>
                {isComputing ? <span className="text-xs text-[#2DD4BF]">Updating...</span> : null}
              </div>
              <input
                id="landing-delay-slider"
                type="range"
                min={0}
                max={45}
                value={extraDelayDays}
                onChange={(e) => handleDelayChange(Number(e.target.value))}
                className="w-full accent-[#2DD4BF]"
              />
            </div>
          </div>

          <div className="mt-6 grid gap-4 sm:grid-cols-3">
            <div className="rounded-xl border border-slate-800 bg-[#070B14] p-4">
              <p className="text-xs text-[#8B98AE]">Buffer Breach Probability</p>
              <p
                className={`mt-1 text-2xl font-semibold ${
                  proofData.horizonBreachProbability > 0.25 ? "text-[#F87171]" : "text-[#2DD4BF]"
                }`}
              >
                {(proofData.horizonBreachProbability * 100).toFixed(1)}%
              </p>
            </div>
            <div className="rounded-xl border border-slate-800 bg-[#070B14] p-4">
              <p className="text-xs text-[#8B98AE]">Expected Shortfall</p>
              <p className="mt-1 text-2xl font-semibold text-[#E8EEF7]">
                {formatInr(proofData.expectedShortfallPaise)}
              </p>
            </div>
            <div className="rounded-xl border border-slate-800 bg-[#070B14] p-4">
              <p className="text-xs text-[#8B98AE]">Top Recommended Chase</p>
              <p className="mt-1 truncate text-base font-semibold text-[#E8EEF7]">
                {proofData.chaseItems[0]
                  ? `${proofData.chaseItems[0].invoiceNumber} (-${formatInr(proofData.chaseItems[0].marginalShortfallReductionPaise)})`
                  : "Buffer covered"}
              </p>
            </div>
          </div>

          <div className="mt-6">
            <DarkRunwayChart
              openingCashPaise={proofData.openingCashPaise}
              cashBufferPaise={proofData.cashBufferPaise}
              weeklyForecast={proofData.weeklyForecast}
            />
          </div>
        </section>

        {/* 3. Problem */}
        <section aria-labelledby="problem-heading" className="space-y-6">
          <div className="max-w-2xl space-y-2">
            <h2 id="problem-heading" className="text-2xl font-semibold tracking-tight">
              Due dates are not payment dates
            </h2>
            <p className="text-sm text-[#8B98AE]">
              Spreadsheets assume invoices pay on their due date. In B2B manufacturing and
              distribution, customer payment delays skew weeks past terms—creating silent cash dips
              between supplier bills and payroll.
            </p>
          </div>

          <div className="rounded-2xl border border-slate-800 bg-[#0E1524] p-6">
            <div className="grid gap-6 sm:grid-cols-3">
              <div className="space-y-2">
                <p className="text-xs font-semibold uppercase tracking-wide text-[#8B98AE]">
                  Day 0 · Invoice Due Date
                </p>
                <div className="h-2 rounded-full bg-slate-800">
                  <div className="h-2 w-1/4 rounded-full bg-[#8B98AE]" />
                </div>
                <p className="text-xs text-[#8B98AE]">
                  Contractual terms end, but cash has rarely settled yet.
                </p>
              </div>
              <div className="space-y-2">
                <p className="text-xs font-semibold uppercase tracking-wide text-[#2DD4BF]">
                  Median Collection (P50)
                </p>
                <div className="h-2 rounded-full bg-slate-800">
                  <div className="h-2 w-2/3 rounded-full bg-[#2DD4BF]" />
                </div>
                <p className="text-xs text-[#8B98AE]">
                  Estimated from each customer&apos;s own historical payment survival curve.
                </p>
              </div>
              <div className="space-y-2">
                <p className="text-xs font-semibold uppercase tracking-wide text-[#F87171]">
                  Late Tail Risk (P90)
                </p>
                <div className="h-2 rounded-full bg-slate-800">
                  <div className="h-2 w-full rounded-full bg-[#F87171]" />
                </div>
                <p className="text-xs text-[#8B98AE]">
                  Correlated customer delays collide with fixed bills and payroll.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* 4. How it works */}
        <section aria-labelledby="how-heading" className="space-y-6">
          <h2 id="how-heading" className="text-2xl font-semibold tracking-tight">
            How it works
          </h2>
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="rounded-2xl border border-slate-800 bg-[#0E1524] p-6">
              <p className="font-mono text-xs text-[#2DD4BF]">01 · IMPORT</p>
              <h3 className="mt-2 text-lg font-semibold">Upload CSV or Excel ledgers</h3>
              <p className="mt-2 text-sm text-[#8B98AE]">
                Parses Indian currency formats and dates into integer paise, flags duplicates, and
                commits atomically without overwriting manual edits.
              </p>
            </div>
            <div className="rounded-2xl border border-slate-800 bg-[#0E1524] p-6">
              <p className="font-mono text-xs text-[#2DD4BF]">02 · FORECAST</p>
              <h3 className="mt-2 text-lg font-semibold">Runway &amp; shortfall risk</h3>
              <p className="mt-2 text-sm text-[#8B98AE]">
                Blends customer and business Kaplan–Meier survival curves with 5,000 correlated
                Monte Carlo paths over an 8-week horizon.
              </p>
            </div>
            <div className="rounded-2xl border border-slate-800 bg-[#0E1524] p-6">
              <p className="font-mono text-xs text-[#2DD4BF]">03 · CHASE</p>
              <h3 className="mt-2 text-lg font-semibold">Prioritised action &amp; drafts</h3>
              <p className="mt-2 text-sm text-[#8B98AE]">
                Ranks invoices by expected shortfall reduction, runs non-mutating what-ifs, and
                drafts messages for mandatory human review.
              </p>
            </div>
          </div>
        </section>

        {/* 5. Product Tour */}
        <section aria-labelledby="tour-heading" className="space-y-6">
          <div className="space-y-2">
            <h2 id="tour-heading" className="text-2xl font-semibold tracking-tight">
              Product tour
            </h2>
            <p className="text-sm text-[#8B98AE]">
              Screenshots captured from the running Dueflow application using synthetic data.
            </p>
          </div>
          <div className="grid gap-6 lg:grid-cols-3">
            <figure className="overflow-hidden rounded-2xl border border-slate-800 bg-[#0E1524]">
              <Image
                src="/tour/runway.png"
                alt="Dueflow 8-week cash runway projection dashboard"
                width={1280}
                height={800}
                className="aspect-[16/10] w-full object-cover object-top"
              />
              <figcaption className="p-4 text-xs text-[#8B98AE]">
                <span className="font-semibold text-[#E8EEF7]">Runway Dashboard:</span> P10/P50/P90
                weekly projection against your configured cash buffer.
              </figcaption>
            </figure>
            <figure className="overflow-hidden rounded-2xl border border-slate-800 bg-[#0E1524]">
              <Image
                src="/tour/chase.png"
                alt="Dueflow probabilistic invoice chase queue"
                width={1280}
                height={800}
                className="aspect-[16/10] w-full object-cover object-top"
              />
              <figcaption className="p-4 text-xs text-[#8B98AE]">
                <span className="font-semibold text-[#E8EEF7]">Chase Queue:</span> Invoices ranked
                by expected shortfall reduction with what-if simulation.
              </figcaption>
            </figure>
            <figure className="overflow-hidden rounded-2xl border border-slate-800 bg-[#0E1524]">
              <Image
                src="/tour/draft.png"
                alt="Dueflow collection message draft with mandatory human review"
                width={1280}
                height={800}
                className="aspect-[16/10] w-full object-cover object-top"
              />
              <figcaption className="p-4 text-xs text-[#8B98AE]">
                <span className="font-semibold text-[#E8EEF7]">Human-Reviewed Drafts:</span>{" "}
                Editable email, WhatsApp, and call scripts—never sent automatically.
              </figcaption>
            </figure>
          </div>
        </section>

        {/* 6. Under the hood */}
        <section aria-labelledby="hood-heading" className="space-y-6">
          <h2 id="hood-heading" className="text-2xl font-semibold tracking-tight">
            Under the hood
          </h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-slate-800 bg-[#0E1524] p-5">
              <h3 className="text-sm font-semibold text-[#2DD4BF]">Monte Carlo Simulation</h3>
              <p className="mt-2 text-xs leading-relaxed text-[#8B98AE]">
                Gaussian copula correlation across customer invoices in pure TypeScript
                integer-paise arithmetic.
              </p>
            </div>
            <div className="rounded-xl border border-slate-800 bg-[#0E1524] p-5">
              <h3 className="text-sm font-semibold text-[#2DD4BF]">Weighted Survival Curves</h3>
              <p className="mt-2 text-xs leading-relaxed text-[#8B98AE]">
                Recency-weighted Kaplan–Meier estimator with empirical Bayes shrinkage for
                low-history customers.
              </p>
            </div>
            <div className="rounded-xl border border-slate-800 bg-[#0E1524] p-5">
              <h3 className="text-sm font-semibold text-[#2DD4BF]">Row-Level Security</h3>
              <p className="mt-2 text-xs leading-relaxed text-[#8B98AE]">
                Multi-tenant PostgreSQL RLS policies, composite foreign keys, and least-privilege
                authenticated grants.
              </p>
            </div>
            <div className="rounded-xl border border-slate-800 bg-[#0E1524] p-5">
              <h3 className="text-sm font-semibold text-[#2DD4BF]">Deterministic Testing</h3>
              <p className="mt-2 text-xs leading-relaxed text-[#8B98AE]">
                Seeded synthetic ledgers, Vitest unit suites, and transactional pgTAP database
                assertions.
              </p>
            </div>
          </div>
        </section>
      </main>

      {/* 7. Honesty & Footer */}
      <footer className="border-t border-slate-800 bg-[#0E1524]/60">
        <div className="mx-auto max-w-6xl space-y-6 px-4 py-10 sm:px-6">
          <div className="rounded-xl border border-slate-800 bg-[#070B14] p-4 text-xs leading-relaxed text-[#8B98AE]">
            <p className="font-semibold text-[#E8EEF7]">Disclosure &amp; Limitations</p>
            <p className="mt-1">
              All numbers shown on the landing page and public{" "}
              <Link href="/demo" className="text-[#2DD4BF] underline">
                /demo
              </Link>{" "}
              are generated from a seeded synthetic ledger. Cash-flow forecasts and chase rankings
              are probabilistic estimates based on configured model assumptions (such as 50%
              chase-success probability and 180-day recency weighting) and have not been empirically
              backtested on live customer portfolios.
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 text-xs text-[#8B98AE]">
            <span>Dueflow · Financial intelligence for SMEs</span>
            <div className="flex flex-wrap items-center gap-4">
              <Link href="/demo" className="hover:text-[#E8EEF7]">
                Live Demo
              </Link>
              <Link href="/login" className="hover:text-[#E8EEF7]">
                Sign in
              </Link>
              <a
                href="https://github.com/Atharvakadu24/DueFlow"
                target="_blank"
                rel="noreferrer"
                className="hover:text-[#E8EEF7]"
              >
                GitHub
              </a>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
