"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Logo } from "@/components/brand/logo";
import { DarkRunwayChart } from "@/components/demo/dark-runway-chart";
import { buildDeterministicDraft, formatInrExact } from "@/lib/chase/drafting";
import type { DemoWorkerRequest, DemoWorkerResponse } from "@/lib/demo/forecast.worker";
import {
  DEMO_DEBOUNCE_MS,
  DEMO_DEFAULT_CONTROLS,
  createDebouncedDispatcher,
  normalizeDemoInteger,
  parseDemoInrInputToPaise,
  type DemoControlScenarioParams,
} from "@/lib/demo/controls";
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
  const [openingInrInput, setOpeningInrInput] = useState(() =>
    String(Math.round(initialData.openingCashPaise / 100)),
  );
  const [bufferInrInput, setBufferInrInput] = useState(() =>
    String(Math.round(initialData.cashBufferPaise / 100)),
  );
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
  const [workerFallbackNotice, setWorkerFallbackNotice] = useState(false);
  const [fallbackNoticeDismissed, setFallbackNoticeDismissed] = useState(false);

  const workerRef = useRef<Worker | null>(null);
  const workerDisabledRef = useRef(false);
  const requestIdRef = useRef(0);
  const lastParamsRef = useRef<DemoControlScenarioParams>({
    openingCashPaise: initialData.openingCashPaise,
    cashBufferPaise: initialData.cashBufferPaise,
    biggestCustomerExtraDelayDays: initialData.biggestCustomerExtraDelayDays,
    chaseSuccessProbability: initialData.chaseSuccessProbability,
    chasePaymentDays: initialData.chasePaymentDays,
    whatIfInvoiceId: null,
  });
  const dispatcherRef = useRef<ReturnType<
    typeof createDebouncedDispatcher<DemoScenarioParams>
  > | null>(null);
  if (dispatcherRef.current === null) {
    dispatcherRef.current = createDebouncedDispatcher<DemoScenarioParams>(DEMO_DEBOUNCE_MS);
  }

  function runSynchronously(nextParams: DemoScenarioParams, reqId: number) {
    const output = runSyntheticDemoScenario(nextParams);
    if (reqId === requestIdRef.current) {
      setData(output);
      setIsComputing(false);
    }
  }

  useEffect(() => {
    const dispatcher = dispatcherRef.current;
    if (typeof Worker === "undefined") {
      workerDisabledRef.current = true;
      setWorkerFallbackNotice(true);
      return () => {
        dispatcher?.cancel();
      };
    }

    let worker: Worker;
    try {
      worker = new Worker(new URL("../../lib/demo/forecast.worker.ts", import.meta.url));
    } catch {
      workerDisabledRef.current = true;
      workerRef.current = null;
      setWorkerFallbackNotice(true);
      return () => {
        dispatcher?.cancel();
      };
    }

    worker.onmessage = (event: MessageEvent<DemoWorkerResponse>) => {
      if (event.data.requestId === requestIdRef.current) {
        setData(event.data.output);
        setIsComputing(false);
      }
    };

    worker.onerror = () => {
      workerDisabledRef.current = true;
      worker.terminate();
      if (workerRef.current === worker) {
        workerRef.current = null;
      }
      setWorkerFallbackNotice(true);
      const reqId = requestIdRef.current;
      const output = runSyntheticDemoScenario(lastParamsRef.current);
      if (reqId === requestIdRef.current) {
        setData(output);
        setIsComputing(false);
      }
    };

    workerRef.current = worker;
    return () => {
      dispatcher?.cancel();
      worker.terminate();
      if (workerRef.current === worker) {
        workerRef.current = null;
      }
    };
  }, []);

  function runScenario(nextParams: DemoScenarioParams) {
    const normalized: DemoControlScenarioParams = {
      openingCashPaise: Math.max(
        0,
        Math.round(nextParams.openingCashPaise ?? lastParamsRef.current.openingCashPaise),
      ),
      cashBufferPaise: Math.max(
        0,
        Math.round(nextParams.cashBufferPaise ?? lastParamsRef.current.cashBufferPaise),
      ),
      biggestCustomerExtraDelayDays: normalizeDemoInteger(
        nextParams.biggestCustomerExtraDelayDays ??
          lastParamsRef.current.biggestCustomerExtraDelayDays,
        0,
        45,
      ),
      chaseSuccessProbability: Math.min(
        1,
        Math.max(
          0,
          nextParams.chaseSuccessProbability ?? lastParamsRef.current.chaseSuccessProbability,
        ),
      ),
      chasePaymentDays: normalizeDemoInteger(
        nextParams.chasePaymentDays ?? lastParamsRef.current.chasePaymentDays,
        1,
        30,
      ),
      whatIfInvoiceId: nextParams.whatIfInvoiceId ?? null,
    };
    lastParamsRef.current = normalized;

    const reqId = ++requestIdRef.current;
    setIsComputing(true);

    if (workerRef.current && !workerDisabledRef.current) {
      try {
        const payload: DemoWorkerRequest = { requestId: reqId, params: normalized };
        workerRef.current.postMessage(payload);
        return;
      } catch {
        workerDisabledRef.current = true;
        workerRef.current.terminate();
        workerRef.current = null;
        setWorkerFallbackNotice(true);
      }
    }

    runSynchronously(normalized, reqId);
  }

  function buildCurrentParams(overrides?: Partial<DemoScenarioParams>): DemoScenarioParams {
    const parsedOpening = parseDemoInrInputToPaise(openingInrInput);
    const parsedBuffer = parseDemoInrInputToPaise(bufferInrInput);
    return {
      openingCashPaise: parsedOpening ?? lastParamsRef.current.openingCashPaise,
      cashBufferPaise: parsedBuffer ?? lastParamsRef.current.cashBufferPaise,
      biggestCustomerExtraDelayDays: extraDelayDays,
      chaseSuccessProbability: chaseSuccessPct / 100,
      chasePaymentDays: chaseDays,
      whatIfInvoiceId: whatIfId,
      ...overrides,
    };
  }

  function applyControls(overrides?: Partial<DemoScenarioParams>) {
    dispatcherRef.current?.cancel();
    runScenario(buildCurrentParams(overrides));
  }

  function scheduleControls(overrides?: Partial<DemoScenarioParams>) {
    const nextParams = buildCurrentParams(overrides);
    dispatcherRef.current?.schedule(nextParams, (latestParams) => {
      runScenario(latestParams);
    });
  }

  function handleResetDefaults() {
    dispatcherRef.current?.cancel();
    setOpeningInrInput(DEMO_DEFAULT_CONTROLS.openingInrInput);
    setBufferInrInput(DEMO_DEFAULT_CONTROLS.bufferInrInput);
    setExtraDelayDays(DEMO_DEFAULT_CONTROLS.extraDelayDays);
    setChaseSuccessPct(DEMO_DEFAULT_CONTROLS.chaseSuccessPct);
    setChaseDays(DEMO_DEFAULT_CONTROLS.chaseDays);
    setWhatIfId(DEMO_DEFAULT_CONTROLS.whatIfId);
    runScenario(DEMO_DEFAULT_CONTROLS.params);
  }

  const isAtDefaults =
    openingInrInput === DEMO_DEFAULT_CONTROLS.openingInrInput &&
    bufferInrInput === DEMO_DEFAULT_CONTROLS.bufferInrInput &&
    extraDelayDays === DEMO_DEFAULT_CONTROLS.extraDelayDays &&
    chaseSuccessPct === DEMO_DEFAULT_CONTROLS.chaseSuccessPct &&
    chaseDays === DEMO_DEFAULT_CONTROLS.chaseDays &&
    whatIfId === DEMO_DEFAULT_CONTROLS.whatIfId;

  return (
    <div className="min-h-screen bg-[#121110] text-[#EDEBE6]">
      <header className="border-b border-[#2E2C29] bg-[#121110]">
        <div className="mx-auto flex max-w-[1280px] flex-wrap items-center justify-between gap-4 px-4 py-4 sm:px-6">
          <div className="flex items-center gap-3">
            <Link
              href="/"
              aria-label="Dueflow home"
              className="inline-flex items-center text-[#EDEBE6] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#EDEBE6]"
            >
              <Logo variant="full" size={22} wordmarkClassName="text-lg" />
            </Link>
            <span className="rounded-[2px] border border-[#E8A317]/50 px-2 py-0.5 font-mono text-[10px] font-medium uppercase tracking-wider text-[#E8A317]">
              SYNTHETIC LEDGER DEMO
            </span>
          </div>

          <nav className="flex items-center gap-3" aria-label="Demo navigation">
            <Link
              href="/"
              className="rounded-[4px] border border-[#2E2C29] px-3 py-1.5 text-sm text-[#EDEBE6] hover:border-[#9C9890] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#EDEBE6]"
            >
              Overview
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

      <main className="mx-auto max-w-[1280px] space-y-6 px-4 py-8 sm:px-6">
        <div className="rounded-[4px] border border-[#2E2C29] bg-[#1A1918] p-4 text-xs text-[#9C9890]">
          <span className="font-semibold text-[#EDEBE6]">Synthetic Data Disclosure:</span> This
          sandbox uses a deterministic seeded synthetic ledger ({data.ledgerStats.customerCount}{" "}
          customers, {data.ledgerStats.invoiceCount} invoices, {data.ledgerStats.receiptCount}{" "}
          receipts). All calculations run locally in your browser via{" "}
          <span className="font-mono text-[#EDEBE6]">@dueflow/engine</span> inside a Web Worker with
          zero database writes.
        </div>

        <section className="grid divide-y divide-[#2E2C29] rounded-[4px] border border-[#2E2C29] bg-[#1A1918] sm:grid-cols-2 sm:divide-x sm:divide-y-0 lg:grid-cols-4">
          <div className="p-5">
            <p className="text-xs text-[#9C9890]">Opening Cash</p>
            <p className="mt-1 border-b-4 border-double border-[#2E2C29] pb-1 font-mono text-2xl font-semibold tabular-nums text-[#EDEBE6]">
              {formatInrFromPaise(data.openingCashPaise)}
            </p>
            <p className="mt-1.5 font-mono text-xs text-[#9C9890]">
              As of {formatHumanDate(data.asOfDate)}
            </p>
          </div>
          <div className="p-5">
            <p className="text-xs text-[#9C9890]">Minimum Cash Buffer</p>
            <p className="mt-1 border-b-4 border-double border-[#2E2C29] pb-1 font-mono text-2xl font-semibold tabular-nums text-[#EDEBE6]">
              {formatInrFromPaise(data.cashBufferPaise)}
            </p>
            <p className="mt-1.5 font-mono text-xs text-[#9C9890]">
              Open AR: {formatInrFromPaise(data.totalOpenReceivablesPaise)}
            </p>
          </div>
          <div className="p-5">
            <p className="text-xs text-[#9C9890]">Shortfall Probability</p>
            <p
              className={`mt-1 border-b-4 border-double border-[#2E2C29] pb-1 font-mono text-2xl font-semibold tabular-nums ${
                data.horizonBreachProbability > 0.25 ? "text-[#EF6A54]" : "text-[#8DBB76]"
              }`}
            >
              {(data.horizonBreachProbability * 100).toFixed(1)}%
            </p>
            <p className="mt-1.5 font-mono text-xs text-[#9C9890]">
              {data.simulations.toLocaleString("en-IN")} ink strokes
            </p>
          </div>
          <div className="p-5">
            <p className="text-xs text-[#9C9890]">Expected Shortfall</p>
            <p className="mt-1 border-b-4 border-double border-[#2E2C29] pb-1 font-mono text-2xl font-semibold tabular-nums text-[#EDEBE6]">
              {formatInrFromPaise(data.expectedShortfallPaise)}
            </p>
            <p className="mt-1.5 font-mono text-xs text-[#9C9890]">
              Bills: {formatInrFromPaise(data.totalScheduledOutflowsPaise)}
            </p>
          </div>
        </section>

        <section className="rounded-[4px] border border-[#2E2C29] bg-[#1A1918] p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h1 className="font-display text-base font-semibold text-[#EDEBE6]">
              Interactive Assumptions
            </h1>
            <div className="flex flex-wrap items-center gap-3">
              {isComputing ? (
                <span className="font-mono text-xs text-[#E8A317]">
                  {workerFallbackNotice ? "Recalculating..." : "Recalculating in Web Worker..."}
                </span>
              ) : null}
              <button
                type="button"
                onClick={handleResetDefaults}
                disabled={isAtDefaults}
                className="rounded-[4px] border border-[#2E2C29] px-2.5 py-1 text-xs font-medium text-[#EDEBE6] transition-colors hover:border-[#9C9890] disabled:cursor-not-allowed disabled:opacity-45 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#EDEBE6]"
              >
                Reset defaults
              </button>
            </div>
          </div>

          {workerFallbackNotice && !fallbackNoticeDismissed ? (
            <div
              role="status"
              className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-[4px] border border-[#E8A317]/40 bg-[#121110] px-3 py-2 text-xs text-[#9C9890]"
            >
              <span>
                Background worker unavailable — running deterministic forecast on the main thread.
              </span>
              <button
                type="button"
                onClick={() => setFallbackNoticeDismissed(true)}
                aria-label="Dismiss worker fallback notice"
                className="rounded-[2px] border border-[#2E2C29] px-2 py-0.5 text-[11px] text-[#EDEBE6] hover:border-[#9C9890] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#EDEBE6]"
              >
                Dismiss
              </button>
            </div>
          ) : null}

          <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            <div>
              <label htmlFor="demo-opening" className="block text-xs text-[#9C9890]">
                Opening cash (₹)
              </label>
              <input
                id="demo-opening"
                type="number"
                min={0}
                step={10000}
                value={openingInrInput}
                onChange={(e) => {
                  const raw = e.target.value;
                  setOpeningInrInput(raw);
                  const parsedPaise = parseDemoInrInputToPaise(raw);
                  if (parsedPaise !== null) {
                    scheduleControls({ openingCashPaise: parsedPaise });
                  }
                }}
                onBlur={() => {
                  if (parseDemoInrInputToPaise(openingInrInput) === null) {
                    setOpeningInrInput(
                      String(Math.round(lastParamsRef.current.openingCashPaise / 100)),
                    );
                  }
                }}
                className="mt-1 w-full rounded-[4px] border border-[#2E2C29] bg-[#121110] px-3 py-1.5 font-mono text-sm text-[#EDEBE6] focus-visible:outline-2 focus-visible:outline-[#E8A317]"
              />
            </div>

            <div>
              <label htmlFor="demo-buffer" className="block text-xs text-[#9C9890]">
                Cash buffer (₹)
              </label>
              <input
                id="demo-buffer"
                type="number"
                min={0}
                step={10000}
                value={bufferInrInput}
                onChange={(e) => {
                  const raw = e.target.value;
                  setBufferInrInput(raw);
                  const parsedPaise = parseDemoInrInputToPaise(raw);
                  if (parsedPaise !== null) {
                    scheduleControls({ cashBufferPaise: parsedPaise });
                  }
                }}
                onBlur={() => {
                  if (parseDemoInrInputToPaise(bufferInrInput) === null) {
                    setBufferInrInput(
                      String(Math.round(lastParamsRef.current.cashBufferPaise / 100)),
                    );
                  }
                }}
                className="mt-1 w-full rounded-[4px] border border-[#2E2C29] bg-[#121110] px-3 py-1.5 font-mono text-sm text-[#EDEBE6] focus-visible:outline-2 focus-visible:outline-[#E8A317]"
              />
            </div>

            <div>
              <label htmlFor="demo-delay" className="block text-xs text-[#9C9890]">
                Biggest customer delay: +{extraDelayDays}d
              </label>
              <input
                id="demo-delay"
                type="range"
                min={0}
                max={45}
                value={extraDelayDays}
                onChange={(e) => {
                  const v = normalizeDemoInteger(Number(e.target.value), 0, 45);
                  setExtraDelayDays(v);
                  scheduleControls({ biggestCustomerExtraDelayDays: v });
                }}
                className="mt-2.5 w-full accent-[#E8A317]"
              />
              <p className="mt-1 break-words text-[11px] leading-snug text-[#9C9890]">
                {data.biggestCustomer.customerName} (
                {formatInrFromPaise(data.biggestCustomer.totalOutstandingPaise)} open)
              </p>
            </div>

            <div>
              <label htmlFor="demo-prob" className="block text-xs text-[#9C9890]">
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
                  const v = normalizeDemoInteger(Number(e.target.value), 0, 100);
                  setChaseSuccessPct(v);
                  scheduleControls({ chaseSuccessProbability: v / 100 });
                }}
                className="mt-2.5 w-full accent-[#E8A317]"
              />
            </div>

            <div>
              <label htmlFor="demo-chase-days" className="block text-xs text-[#9C9890]">
                Chase settles in: {chaseDays}d
              </label>
              <input
                id="demo-chase-days"
                type="range"
                min={1}
                max={30}
                value={chaseDays}
                onChange={(e) => {
                  const v = normalizeDemoInteger(Number(e.target.value), 1, 30);
                  setChaseDays(v);
                  scheduleControls({ chasePaymentDays: v });
                }}
                className="mt-2.5 w-full accent-[#E8A317]"
              />
            </div>
          </div>
        </section>

        <section className="rounded-[4px] border border-[#2E2C29] bg-[#1A1918] p-6">
          <h2 className="font-display text-base font-semibold text-[#EDEBE6]">
            8-Week Cash Range (Bad Case / Likely / Good Case)
          </h2>
          <div className="mt-4">
            <DarkRunwayChart
              asOfDate={data.asOfDate}
              openingCashPaise={data.openingCashPaise}
              cashBufferPaise={data.cashBufferPaise}
              weeklyForecast={data.weeklyForecast}
            />
          </div>
        </section>

        {data.whatIfResult ? (
          <section
            aria-live="polite"
            className="rounded-[4px] border border-[#8DBB76]/50 bg-[#1A1918] p-5"
          >
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <p className="font-mono text-xs font-semibold uppercase tracking-wider text-[#8DBB76]">
                  What-If Chase Simulation
                </p>
                <p className="mt-1 font-display text-base font-semibold text-[#EDEBE6]">
                  {data.whatIfResult.invoiceNumber} · {data.whatIfResult.customerName} (
                  {formatInrFromPaise(data.whatIfResult.outstandingPaise)})
                </p>
                <p className="mt-1 font-mono text-xs text-[#9C9890]">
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
                className="rounded-[4px] border border-[#2E2C29] px-3 py-1 text-xs text-[#EDEBE6] hover:border-[#9C9890]"
              >
                Clear
              </button>
            </div>
          </section>
        ) : null}

        <section className="rounded-[4px] border border-[#2E2C29] bg-[#1A1918] p-6">
          <h2 className="font-display text-base font-semibold text-[#EDEBE6]">
            Prioritised Chase Queue
          </h2>
          <p className="mt-1 text-xs text-[#9C9890]">
            Ranked by expected shortfall reduction across Monte Carlo paths, not merely overdue
            days.
          </p>

          <div className="mt-4 divide-y divide-[#2E2C29] rounded-[4px] border border-[#2E2C29] bg-[#121110]">
            {data.chaseItems.length === 0 ? (
              <p className="p-4 text-sm text-[#9C9890]">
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
                      <span className="truncate font-medium text-[#EDEBE6]">
                        {item.customerName}
                      </span>
                      <span className="font-mono text-xs text-[#9C9890]">{item.invoiceNumber}</span>
                      {item.daysOverdue > 0 ? (
                        <span className="rounded-[2px] border border-[#EF6A54]/50 px-1.5 py-0.5 font-mono text-[10px] uppercase text-[#EF6A54]">
                          OVERDUE · {item.daysOverdue}D
                        </span>
                      ) : null}
                    </div>
                    <p className="font-mono text-xs text-[#9C9890]">
                      Due {formatHumanDate(item.dueDate)} · Outstanding:{" "}
                      <span className="text-[#EDEBE6]">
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
                      className="rounded-[4px] border border-[#2E2C29] px-3 py-1.5 text-xs font-medium text-[#EDEBE6] hover:border-[#E8A317] focus-visible:outline-2 focus-visible:outline-[#E8A317]"
                    >
                      Preview Draft
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setWhatIfId(item.invoiceId);
                        applyControls({ whatIfInvoiceId: item.invoiceId });
                      }}
                      className="rounded-[4px] bg-[#E8A317] px-3 py-1.5 text-xs font-semibold text-[#121110] hover:opacity-90 focus-visible:outline-2 focus-visible:outline-[#E8A317]"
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
            className="rounded-[4px] border border-[#E8A317]/50 bg-[#1A1918] p-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="rounded-[2px] border border-[#E8A317]/50 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase text-[#E8A317]">
                DRAFT — MANDATORY HUMAN REVIEW ({draftPreview.invoiceNumber})
              </span>
              <button
                type="button"
                onClick={() => setDraftPreview(null)}
                className="rounded-[4px] border border-[#2E2C29] px-2.5 py-1 text-xs text-[#EDEBE6]"
              >
                Dismiss
              </button>
            </div>
            {draftPreview.subject ? (
              <p className="mt-3 text-xs font-medium text-[#EDEBE6]">
                Subject: {draftPreview.subject}
              </p>
            ) : null}
            <pre className="mt-2 whitespace-pre-wrap rounded-[4px] border border-[#2E2C29] bg-[#121110] p-3 font-sans text-xs text-[#9C9890]">
              {draftPreview.body}
            </pre>
          </section>
        ) : null}
      </main>
    </div>
  );
}
