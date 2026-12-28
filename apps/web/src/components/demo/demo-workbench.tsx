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
import { formatHumanDate, formatInrFromPaise } from "@/lib/format";

interface DemoWorkbenchProps {
  readonly initialData: DemoSimulationOutput;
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
    <div className="min-h-screen bg-[#14110E] text-[#F1E9D8]">
      <header className="border-b border-[#362F26] bg-[#14110E]">
        <div className="mx-auto flex max-w-[1280px] flex-wrap items-center justify-between gap-4 px-4 py-4 sm:px-6">
          <div className="flex items-center gap-3">
            <Link
              href="/"
              className="font-display text-lg font-semibold tracking-tight text-[#F1E9D8] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E8A317]"
            >
              Dueflow
            </Link>
            <span className="rounded-[2px] border border-[#E8A317]/50 px-2 py-0.5 font-mono text-[10px] font-medium uppercase tracking-wider text-[#E8A317]">
              SYNTHETIC LEDGER DEMO
            </span>
          </div>

          <nav className="flex items-center gap-3" aria-label="Demo navigation">
            <Link
              href="/"
              className="rounded-[4px] border border-[#362F26] px-3 py-1.5 text-sm text-[#F1E9D8] hover:border-[#A89E8C] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E8A317]"
            >
              Overview
            </Link>
            <Link
              href="/login"
              className="rounded-[4px] bg-[#E8A317] px-3.5 py-1.5 text-sm font-semibold text-[#14110E] hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E8A317]"
            >
              Sign in
            </Link>
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-[1280px] space-y-6 px-4 py-8 sm:px-6">
        <div className="rounded-[4px] border border-[#362F26] bg-[#1E1A15] p-4 text-xs text-[#A89E8C]">
          <span className="font-semibold text-[#F1E9D8]">Synthetic Data Disclosure:</span> This
          sandbox uses a deterministic seeded synthetic ledger ({data.ledgerStats.customerCount}{" "}
          customers, {data.ledgerStats.invoiceCount} invoices, {data.ledgerStats.receiptCount}{" "}
          receipts). All calculations run locally in your browser via{" "}
          <span className="font-mono text-[#F1E9D8]">@dueflow/engine</span> inside a Web Worker with
          zero database writes.
        </div>

        <section className="grid divide-y divide-[#362F26] rounded-[4px] border border-[#362F26] bg-[#1E1A15] sm:grid-cols-2 sm:divide-x sm:divide-y-0 lg:grid-cols-4">
          <div className="p-5">
            <p className="text-xs text-[#A89E8C]">Opening Cash</p>
            <p className="mt-1 border-b-4 border-double border-[#362F26] pb-1 font-mono text-2xl font-semibold tabular-nums text-[#F1E9D8]">
              {formatInrFromPaise(data.openingCashPaise)}
            </p>
            <p className="mt-1.5 font-mono text-xs text-[#A89E8C]">
              As of {formatHumanDate(data.asOfDate)}
            </p>
          </div>
          <div className="p-5">
            <p className="text-xs text-[#A89E8C]">Minimum Cash Buffer</p>
            <p className="mt-1 border-b-4 border-double border-[#362F26] pb-1 font-mono text-2xl font-semibold tabular-nums text-[#F1E9D8]">
              {formatInrFromPaise(data.cashBufferPaise)}
            </p>
            <p className="mt-1.5 font-mono text-xs text-[#A89E8C]">
              Open AR: {formatInrFromPaise(data.totalOpenReceivablesPaise)}
            </p>
          </div>
          <div className="p-5">
            <p className="text-xs text-[#A89E8C]">Shortfall Probability</p>
            <p
              className={`mt-1 border-b-4 border-double border-[#362F26] pb-1 font-mono text-2xl font-semibold tabular-nums ${
                data.horizonBreachProbability > 0.25 ? "text-[#EF6A54]" : "text-[#8DBB76]"
              }`}
            >
              {(data.horizonBreachProbability * 100).toFixed(1)}%
            </p>
            <p className="mt-1.5 font-mono text-xs text-[#A89E8C]">
              {data.simulations.toLocaleString("en-IN")} ink strokes
            </p>
          </div>
          <div className="p-5">
            <p className="text-xs text-[#A89E8C]">Expected Shortfall</p>
            <p className="mt-1 border-b-4 border-double border-[#362F26] pb-1 font-mono text-2xl font-semibold tabular-nums text-[#F1E9D8]">
              {formatInrFromPaise(data.expectedShortfallPaise)}
            </p>
            <p className="mt-1.5 font-mono text-xs text-[#A89E8C]">
              Bills: {formatInrFromPaise(data.totalScheduledOutflowsPaise)}
            </p>
          </div>
        </section>

        <section className="rounded-[4px] border border-[#362F26] bg-[#1E1A15] p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h1 className="font-display text-base font-semibold text-[#F1E9D8]">
              Interactive Assumptions
            </h1>
            {isComputing ? (
              <span className="font-mono text-xs text-[#E8A317]">
                Recalculating in Web Worker...
              </span>
            ) : null}
          </div>

          <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            <div>
              <label htmlFor="demo-opening" className="block text-xs text-[#A89E8C]">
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
                className="mt-1 w-full rounded-[4px] border border-[#362F26] bg-[#14110E] px-3 py-1.5 font-mono text-sm text-[#F1E9D8] focus-visible:outline-2 focus-visible:outline-[#E8A317]"
              />
            </div>

            <div>
              <label htmlFor="demo-buffer" className="block text-xs text-[#A89E8C]">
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
                className="mt-1 w-full rounded-[4px] border border-[#362F26] bg-[#14110E] px-3 py-1.5 font-mono text-sm text-[#F1E9D8] focus-visible:outline-2 focus-visible:outline-[#E8A317]"
              />
            </div>

            <div>
              <label htmlFor="demo-delay" className="block text-xs text-[#A89E8C]">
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
                className="mt-2.5 w-full accent-[#E8A317]"
              />
            </div>

            <div>
              <label htmlFor="demo-prob" className="block text-xs text-[#A89E8C]">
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
                className="mt-2.5 w-full accent-[#E8A317]"
              />
            </div>

            <div>
              <label htmlFor="demo-chase-days" className="block text-xs text-[#A89E8C]">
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
                className="mt-2.5 w-full accent-[#E8A317]"
              />
            </div>
          </div>
        </section>

        <section className="rounded-[4px] border border-[#362F26] bg-[#1E1A15] p-6">
          <h2 className="font-display text-base font-semibold text-[#F1E9D8]">
            8-Week Cash Range (Bad Case / Likely / Good Case)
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
            className="rounded-[4px] border border-[#8DBB76]/50 bg-[#1E1A15] p-5"
          >
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <p className="font-mono text-xs font-semibold uppercase tracking-wider text-[#8DBB76]">
                  What-If Chase Simulation
                </p>
                <p className="mt-1 font-display text-base font-semibold text-[#F1E9D8]">
                  {data.whatIfResult.invoiceNumber} · {data.whatIfResult.customerName} (
                  {formatInrFromPaise(data.whatIfResult.outstandingPaise)})
                </p>
                <p className="mt-1 font-mono text-xs text-[#A89E8C]">
                  Baseline expected shortfall:{" "}
                  {formatInrFromPaise(data.whatIfResult.baselineExpectedShortfallPaise)} → Chased:{" "}
                  {formatInrFromPaise(data.whatIfResult.chasedExpectedShortfallPaise)} (
                  <span className="font-semibold text-[#8DBB76]">
                    -{formatInrFromPaise(data.whatIfResult.shortfallReductionPaise)}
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
                className="rounded-[4px] border border-[#362F26] px-3 py-1 text-xs text-[#F1E9D8] hover:border-[#A89E8C]"
              >
                Clear
              </button>
            </div>
          </section>
        ) : null}

        <section className="rounded-[4px] border border-[#362F26] bg-[#1E1A15] p-6">
          <h2 className="font-display text-base font-semibold text-[#F1E9D8]">
            Prioritised Chase Queue
          </h2>
          <p className="mt-1 text-xs text-[#A89E8C]">
            Ranked by expected shortfall reduction across Monte Carlo paths, not merely overdue
            days.
          </p>

          <div className="mt-4 divide-y divide-[#362F26] rounded-[4px] border border-[#362F26] bg-[#14110E]">
            {data.chaseItems.length === 0 ? (
              <p className="p-4 text-sm text-[#A89E8C]">
                No shortfall reduction projected under current cash and buffer settings. Try
                increasing the buffer or biggest-customer delay above.
              </p>
            ) : (
              data.chaseItems.map((item) => (
                <div
                  key={item.invoiceId}
                  className="flex flex-wrap items-center justify-between gap-4 border-l-2 border-[#E8A317] p-4"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-[#E8A317]">
                        #{item.rank}
                      </span>
                      <span className="truncate font-medium text-[#F1E9D8]">
                        {item.customerName}
                      </span>
                      <span className="font-mono text-xs text-[#A89E8C]">{item.invoiceNumber}</span>
                      {item.daysOverdue > 0 ? (
                        <span className="rounded-[2px] border border-[#EF6A54]/50 px-1.5 py-0.5 font-mono text-[10px] uppercase text-[#EF6A54]">
                          OVERDUE · {item.daysOverdue}D
                        </span>
                      ) : null}
                    </div>
                    <p className="font-mono text-xs text-[#A89E8C]">
                      Due {formatHumanDate(item.dueDate)} · Outstanding:{" "}
                      <span className="text-[#F1E9D8]">
                        {formatInrFromPaise(item.outstandingPaise)}
                      </span>{" "}
                      · Shortfall reduction:{" "}
                      <span className="font-semibold text-[#8DBB76]">
                        {formatInrFromPaise(item.marginalShortfallReductionPaise)}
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
                      className="rounded-[4px] border border-[#362F26] px-3 py-1.5 text-xs font-medium text-[#F1E9D8] hover:border-[#E8A317] focus-visible:outline-2 focus-visible:outline-[#E8A317]"
                    >
                      Preview Draft
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setWhatIfId(item.invoiceId);
                        applyControls({ whatIfInvoiceId: item.invoiceId });
                      }}
                      className="rounded-[4px] bg-[#E8A317] px-3 py-1.5 text-xs font-semibold text-[#14110E] hover:opacity-90 focus-visible:outline-2 focus-visible:outline-[#E8A317]"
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
            className="rounded-[4px] border border-[#E8A317]/50 bg-[#1E1A15] p-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="rounded-[2px] border border-[#E8A317]/50 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase text-[#E8A317]">
                DRAFT — MANDATORY HUMAN REVIEW ({draftPreview.invoiceNumber})
              </span>
              <button
                type="button"
                onClick={() => setDraftPreview(null)}
                className="rounded-[4px] border border-[#362F26] px-2.5 py-1 text-xs text-[#F1E9D8]"
              >
                Dismiss
              </button>
            </div>
            {draftPreview.subject ? (
              <p className="mt-3 text-xs font-medium text-[#F1E9D8]">
                Subject: {draftPreview.subject}
              </p>
            ) : null}
            <pre className="mt-2 whitespace-pre-wrap rounded-[4px] border border-[#362F26] bg-[#14110E] p-3 font-sans text-xs text-[#A89E8C]">
              {draftPreview.body}
            </pre>
          </section>
        ) : null}
      </main>
    </div>
  );
}
