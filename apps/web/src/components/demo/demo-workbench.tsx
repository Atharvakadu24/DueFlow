"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { DarkRunwayChart } from "@/components/demo/dark-runway-chart";
import { buildDeterministicDraft, formatInrExact } from "@/lib/chase/drafting";
import type { DemoWorkerRequest, DemoWorkerResponse } from "@/lib/demo/forecast.worker";
import {
  runSyntheticDemoScenario,
  type DemoScenarioParams,
  type DemoSimulationOutput,
} from "@/lib/demo/synthetic-demo";

interface DemoWorkbenchProps {
  readonly initialData: DemoSimulationOutput;
}

function formatInr(paise: number): string {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(paise / 100);
}

export function DemoWorkbench({ initialData }: DemoWorkbenchProps) {
  const [data, setData] = useState<DemoSimulationOutput>(initialData);
  const [openingInr, setOpeningInr] = useState(Math.round(initialData.openingCashPaise / 100));
  const [bufferInr, setBufferInr] = useState(Math.round(initialData.cashBufferPaise / 100));
  const [extraDelayDays, setExtraDelayDays] = useState(initialData.biggestCustomerExtraDelayDays);
  const [chaseSuccessPct, setChaseSuccessPct] = useState(
    Math.round(initialData.chaseSuccessProbability * 100),
  );
  const [chaseDays, setChaseDays] = useState(initialData.chasePaymentDays);
  const [whatIfId, setWhatIfId] = useState<string | null>(null);
  const [draftPreview, setDraftPreview] = useState<{
    invoiceNumber: string;
    subject: string | null;
    body: string;
  } | null>(null);
  const [isComputing, setIsComputing] = useState(false);

  const workerRef = useRef<Worker | null>(null);
  const requestIdRef = useRef(0);

  useEffect(() => {
    if (typeof Worker === "undefined") {
      return;
    }
    const worker = new Worker(new URL("../../lib/demo/forecast.worker.ts", import.meta.url));
    worker.onmessage = (event: MessageEvent<DemoWorkerResponse>) => {
      if (event.data.requestId === requestIdRef.current) {
        setData(event.data.output);
        setIsComputing(false);
      }
    };
    workerRef.current = worker;
    return () => {
      worker.terminate();
      workerRef.current = null;
    };
  }, []);

  function runScenario(nextParams: DemoScenarioParams) {
    const reqId = ++requestIdRef.current;
    setIsComputing(true);

    if (workerRef.current) {
      const payload: DemoWorkerRequest = { requestId: reqId, params: nextParams };
      workerRef.current.postMessage(payload);
      return;
    }

    const output = runSyntheticDemoScenario(nextParams);
    setData(output);
    setIsComputing(false);
  }

  function applyControls(overrides?: Partial<DemoScenarioParams>) {
    runScenario({
      openingCashPaise: Math.max(0, openingInr) * 100,
      cashBufferPaise: Math.max(0, bufferInr) * 100,
      biggestCustomerExtraDelayDays: extraDelayDays,
      chaseSuccessProbability: chaseSuccessPct / 100,
      chasePaymentDays: chaseDays,
      whatIfInvoiceId: whatIfId,
      ...overrides,
    });
  }

  return (
    <div className="min-h-screen bg-[#070B14] text-[#E8EEF7]">
      <header className="border-b border-slate-800/80 bg-[#070B14]/95">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-4 sm:px-6">
          <div className="flex items-center gap-3">
            <Link
              href="/"
              className="text-lg font-semibold tracking-tight text-[#E8EEF7] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2DD4BF]"
            >
              Dueflow
            </Link>
            <span className="rounded-full border border-[#2DD4BF]/40 bg-[#2DD4BF]/10 px-2.5 py-0.5 text-xs font-medium text-[#2DD4BF]">
              Public Synthetic Demo
            </span>
          </div>

          <nav className="flex items-center gap-3" aria-label="Demo navigation">
            <Link
              href="/"
              className="rounded-lg border border-slate-700 px-3 py-1.5 text-sm text-[#E8EEF7] hover:border-slate-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2DD4BF]"
            >
              Overview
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

      <main className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6">
        <div className="rounded-xl border border-[#2DD4BF]/30 bg-[#0E1524] p-4 text-xs text-[#8B98AE]">
          <span className="font-semibold text-[#E8EEF7]">Synthetic Data Disclosure:</span> This
          sandbox uses a deterministic seeded synthetic ledger ({data.ledgerStats.customerCount}{" "}
          customers, {data.ledgerStats.invoiceCount} invoices, {data.ledgerStats.receiptCount}{" "}
          receipts). All calculations run locally in your browser via{" "}
          <span className="font-mono text-[#E8EEF7]">@dueflow/engine</span> inside a Web Worker with
          zero database writes.
        </div>

        <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-slate-800 bg-[#0E1524] p-5">
            <p className="text-xs text-[#8B98AE]">Opening Cash</p>
            <p className="mt-1 text-2xl font-semibold text-[#E8EEF7]">
              {formatInr(data.openingCashPaise)}
            </p>
            <p className="mt-1 text-xs text-[#8B98AE]">As of {data.asOfDate}</p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-[#0E1524] p-5">
            <p className="text-xs text-[#8B98AE]">Minimum Cash Buffer</p>
            <p className="mt-1 text-2xl font-semibold text-[#E8EEF7]">
              {formatInr(data.cashBufferPaise)}
            </p>
            <p className="mt-1 text-xs text-[#8B98AE]">
              Open AR: {formatInr(data.totalOpenReceivablesPaise)}
            </p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-[#0E1524] p-5">
            <p className="text-xs text-[#8B98AE]">Buffer Breach Probability</p>
            <p
              className={`mt-1 text-2xl font-semibold ${
                data.horizonBreachProbability > 0.25 ? "text-[#F87171]" : "text-[#2DD4BF]"
              }`}
            >
              {(data.horizonBreachProbability * 100).toFixed(1)}%
            </p>
            <p className="mt-1 text-xs text-[#8B98AE]">
              {data.simulations.toLocaleString("en-IN")} simulations
            </p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-[#0E1524] p-5">
            <p className="text-xs text-[#8B98AE]">Expected Shortfall</p>
            <p className="mt-1 text-2xl font-semibold text-[#E8EEF7]">
              {formatInr(data.expectedShortfallPaise)}
            </p>
            <p className="mt-1 text-xs text-[#8B98AE]">
              Scheduled bills: {formatInr(data.totalScheduledOutflowsPaise)}
            </p>
          </div>
        </section>

        <section className="rounded-xl border border-slate-800 bg-[#0E1524] p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h1 className="text-base font-semibold text-[#E8EEF7]">Interactive Assumptions</h1>
            {isComputing ? (
              <span className="text-xs text-[#2DD4BF]">Recalculating in Web Worker...</span>
            ) : null}
          </div>

          <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            <div>
              <label htmlFor="demo-opening" className="block text-xs text-[#8B98AE]">
                Opening cash (₹)
              </label>
              <input
                id="demo-opening"
                type="number"
                min={0}
                step={10000}
                value={openingInr}
                onChange={(e) => {
                  const v = Math.max(0, Number(e.target.value) || 0);
                  setOpeningInr(v);
                  applyControls({ openingCashPaise: v * 100 });
                }}
                className="mt-1 w-full rounded-lg border border-slate-700 bg-[#070B14] px-3 py-1.5 text-sm text-[#E8EEF7] focus-visible:outline-2 focus-visible:outline-[#2DD4BF]"
              />
            </div>

            <div>
              <label htmlFor="demo-buffer" className="block text-xs text-[#8B98AE]">
                Cash buffer (₹)
              </label>
              <input
                id="demo-buffer"
                type="number"
                min={0}
                step={10000}
                value={bufferInr}
                onChange={(e) => {
                  const v = Math.max(0, Number(e.target.value) || 0);
                  setBufferInr(v);
                  applyControls({ cashBufferPaise: v * 100 });
                }}
                className="mt-1 w-full rounded-lg border border-slate-700 bg-[#070B14] px-3 py-1.5 text-sm text-[#E8EEF7] focus-visible:outline-2 focus-visible:outline-[#2DD4BF]"
              />
            </div>

            <div>
              <label htmlFor="demo-delay" className="block text-xs text-[#8B98AE]">
                Biggest customer delay: +{extraDelayDays}d
              </label>
              <input
                id="demo-delay"
                type="range"
                min={0}
                max={45}
                value={extraDelayDays}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setExtraDelayDays(v);
                  applyControls({ biggestCustomerExtraDelayDays: v });
                }}
                className="mt-2.5 w-full accent-[#2DD4BF]"
              />
            </div>

            <div>
              <label htmlFor="demo-prob" className="block text-xs text-[#8B98AE]">
                Chase success: {chaseSuccessPct}%
              </label>
              <input
                id="demo-prob"
                type="range"
                min={0}
                max={100}
                step={5}
                value={chaseSuccessPct}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setChaseSuccessPct(v);
                  applyControls({ chaseSuccessProbability: v / 100 });
                }}
                className="mt-2.5 w-full accent-[#2DD4BF]"
              />
            </div>

            <div>
              <label htmlFor="demo-chase-days" className="block text-xs text-[#8B98AE]">
                Chase settles in: {chaseDays}d
              </label>
              <input
                id="demo-chase-days"
                type="range"
                min={1}
                max={30}
                value={chaseDays}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setChaseDays(v);
                  applyControls({ chasePaymentDays: v });
                }}
                className="mt-2.5 w-full accent-[#2DD4BF]"
              />
            </div>
          </div>
        </section>

        <section className="rounded-xl border border-slate-800 bg-[#0E1524] p-6">
          <h2 className="text-base font-semibold text-[#E8EEF7]">
            8-Week Runway Projection (P10 / P50 / P90)
          </h2>
          <div className="mt-4">
            <DarkRunwayChart
              openingCashPaise={data.openingCashPaise}
              cashBufferPaise={data.cashBufferPaise}
              weeklyForecast={data.weeklyForecast}
            />
          </div>
        </section>

        {data.whatIfResult ? (
          <section
            aria-live="polite"
            className="rounded-xl border border-[#2DD4BF]/50 bg-[#0E1524] p-5"
          >
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-[#2DD4BF]">
                  What-If Chase Simulation
                </p>
                <p className="mt-1 text-base font-semibold text-[#E8EEF7]">
                  {data.whatIfResult.invoiceNumber} · {data.whatIfResult.customerName} (
                  {formatInr(data.whatIfResult.outstandingPaise)})
                </p>
                <p className="mt-1 text-xs text-[#8B98AE]">
                  Baseline expected shortfall:{" "}
                  {formatInr(data.whatIfResult.baselineExpectedShortfallPaise)} → Chased:{" "}
                  {formatInr(data.whatIfResult.chasedExpectedShortfallPaise)} (
                  <span className="font-semibold text-[#2DD4BF]">
                    -{formatInr(data.whatIfResult.shortfallReductionPaise)}
                  </span>
                  )
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setWhatIfId(null);
                  applyControls({ whatIfInvoiceId: null });
                }}
                className="rounded-lg border border-slate-700 px-3 py-1 text-xs text-[#E8EEF7] hover:border-slate-500"
              >
                Clear
              </button>
            </div>
          </section>
        ) : null}

        <section className="rounded-xl border border-slate-800 bg-[#0E1524] p-6">
          <h2 className="text-base font-semibold text-[#E8EEF7]">
            Prioritised Chase Recommendations
          </h2>
          <p className="mt-1 text-xs text-[#8B98AE]">
            Ranked by expected shortfall reduction across Monte Carlo paths, not merely overdue
            days.
          </p>

          <div className="mt-4 space-y-3">
            {data.chaseItems.length === 0 ? (
              <p className="text-sm text-[#8B98AE]">
                No shortfall reduction projected under current cash and buffer settings. Try
                increasing the buffer or biggest-customer delay above.
              </p>
            ) : (
              data.chaseItems.map((item) => (
                <div
                  key={item.invoiceId}
                  className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-slate-800 bg-[#070B14] p-4"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded bg-[#2DD4BF]/20 px-2 py-0.5 text-xs font-semibold text-[#2DD4BF]">
                        #{item.rank}
                      </span>
                      <span className="truncate font-medium text-[#E8EEF7]">
                        {item.customerName}
                      </span>
                      <span className="font-mono text-xs text-[#8B98AE]">{item.invoiceNumber}</span>
                    </div>
                    <p className="text-xs text-[#8B98AE]">
                      Due {item.dueDate} · {item.daysOverdue}d overdue · Outstanding:{" "}
                      <span className="text-[#E8EEF7]">{formatInr(item.outstandingPaise)}</span> ·
                      Shortfall reduction:{" "}
                      <span className="font-semibold text-[#2DD4BF]">
                        {formatInr(item.marginalShortfallReductionPaise)}
                      </span>
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const draft = buildDeterministicDraft({
                          organisationName: "Apex Precision Works (Demo)",
                          customerName: item.customerName,
                          invoiceNumber: item.invoiceNumber,
                          dueDate: item.dueDate,
                          daysOverdue: item.daysOverdue,
                          outstandingPaise: item.outstandingPaise,
                          outstandingInrFormatted: formatInrExact(item.outstandingPaise),
                          channel: "email",
                          tone: "professional",
                          followUpCount: 0,
                          lastFollowUpOutcome: null,
                          activePromise: null,
                        });
                        setDraftPreview({
                          invoiceNumber: item.invoiceNumber,
                          subject: draft.subject,
                          body: draft.body,
                        });
                      }}
                      className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-medium text-[#E8EEF7] hover:border-[#2DD4BF] focus-visible:outline-2 focus-visible:outline-[#2DD4BF]"
                    >
                      Preview Draft
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setWhatIfId(item.invoiceId);
                        applyControls({ whatIfInvoiceId: item.invoiceId });
                      }}
                      className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-medium text-[#E8EEF7] hover:border-[#2DD4BF] focus-visible:outline-2 focus-visible:outline-[#2DD4BF]"
                    >
                      Evaluate What-If
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>

        {draftPreview ? (
          <section
            aria-live="polite"
            className="rounded-xl border border-[#2DD4BF]/50 bg-[#0E1524] p-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="rounded bg-[#2DD4BF]/15 px-2.5 py-0.5 text-xs font-semibold text-[#2DD4BF]">
                DRAFT — MANDATORY HUMAN REVIEW ({draftPreview.invoiceNumber})
              </span>
              <button
                type="button"
                onClick={() => setDraftPreview(null)}
                className="rounded border border-slate-700 px-2.5 py-1 text-xs text-[#E8EEF7]"
              >
                Dismiss
              </button>
            </div>
            {draftPreview.subject ? (
              <p className="mt-3 text-xs font-medium text-[#E8EEF7]">
                Subject: {draftPreview.subject}
              </p>
            ) : null}
            <pre className="mt-2 whitespace-pre-wrap rounded-lg border border-slate-800 bg-[#070B14] p-3 font-sans text-xs text-[#8B98AE]">
              {draftPreview.body}
            </pre>
          </section>
        ) : null}
      </main>
    </div>
  );
}
