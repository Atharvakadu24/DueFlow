"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight, HelpCircle, RefreshCw } from "lucide-react";
import { recordCashBalanceAction, refreshForecastAction } from "@/app/actions/forecast";
import type { ForecastViewModel, LoadForecastOutcome } from "@/lib/forecast/service";

interface RunwayDashboardProps {
  readonly initialOutcome: LoadForecastOutcome;
  readonly canWriteAccounting: boolean;
}

export function formatInrFromPaise(paise: number): string {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(paise / 100);
}

function formatCompactInr(paise: number): string {
  const rupees = paise / 100;
  if (Math.abs(rupees) >= 1_00_00_000) {
    return `₹${(rupees / 1_00_00_000).toFixed(1)}Cr`;
  }
  if (Math.abs(rupees) >= 1_00_000) {
    return `₹${(rupees / 1_00_000).toFixed(1)}L`;
  }
  if (Math.abs(rupees) >= 1_000) {
    return `₹${(rupees / 1_000).toFixed(0)}k`;
  }
  return `₹${rupees.toFixed(0)}`;
}

function formatHumanDate(iso: string | null): string {
  if (!iso) return "Not recorded";
  const [y, m, d] = iso.split("-").map(Number);
  if (!y || !m || !d) return iso;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(dt);
}

function RunwayProjectionChart({ forecast }: { readonly forecast: ForecastViewModel }) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const points = [
    {
      label: "W0",
      date: forecast.asOfDate,
      p10: forecast.openingCashPaise,
      p50: forecast.openingCashPaise,
      p90: forecast.openingCashPaise,
      breachProbability: forecast.openingCashPaise < forecast.cashBufferPaise ? 1 : 0,
    },
    ...forecast.weeklyForecast.map((w) => ({
      label: `W${w.week}`,
      date: w.date,
      p10: w.p10BalancePaise,
      p50: w.p50BalancePaise,
      p90: w.p90BalancePaise,
      breachProbability: w.breachProbability,
    })),
  ];

  const allValues = [forecast.cashBufferPaise, ...points.flatMap((p) => [p.p10, p.p50, p.p90])];
  const rawMin = Math.min(...allValues);
  const rawMax = Math.max(...allValues);
  const span = Math.max(100_000, rawMax - rawMin);
  const minVal = rawMin - span * 0.1;
  const maxVal = rawMax + span * 0.1;

  const width = 680;
  const height = 270;
  const padLeft = 72;
  const padRight = 20;
  const padTop = 20;
  const padBottom = 32;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const xFor = (idx: number) =>
    points.length <= 1 ? padLeft : padLeft + (idx / (points.length - 1)) * plotW;
  const yFor = (val: number) => padTop + ((maxVal - val) / (maxVal - minVal)) * plotH;

  const linePath = (selector: (p: (typeof points)[number]) => number) =>
    points
      .map(
        (p, idx) =>
          `${idx === 0 ? "M" : "L"}${xFor(idx).toFixed(1)},${yFor(selector(p)).toFixed(1)}`,
      )
      .join(" ");

  const bandPath = [
    ...points.map(
      (p, idx) => `${idx === 0 ? "M" : "L"}${xFor(idx).toFixed(1)},${yFor(p.p90).toFixed(1)}`,
    ),
    ...points
      .slice()
      .reverse()
      .map((p, revIdx) => {
        const idx = points.length - 1 - revIdx;
        return `L${xFor(idx).toFixed(1)},${yFor(p.p10).toFixed(1)}`;
      }),
    "Z",
  ].join(" ");

  const bufferY = yFor(forecast.cashBufferPaise);
  const yTicks = [minVal, (minVal + maxVal) / 2, maxVal];
  const activePoint = hoveredIdx !== null ? (points[hoveredIdx] ?? null) : null;

  return (
    <div className="space-y-3">
      <div className="relative w-full overflow-x-auto">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="h-64 w-full min-w-[320px]"
          role="img"
          aria-label="8-week P10, P50, and P90 cash projection chart"
        >
          {yTicks.map((tick, i) => {
            const y = yFor(tick);
            return (
              <g key={i}>
                <line
                  x1={padLeft}
                  x2={width - padRight}
                  y1={y}
                  y2={y}
                  className="stroke-slate-200 dark:stroke-slate-800"
                  strokeWidth="1"
                />
                <text
                  x={padLeft - 8}
                  y={y + 4}
                  textAnchor="end"
                  className="fill-slate-500 text-[11px] dark:fill-[#8B98AE]"
                >
                  {formatCompactInr(tick)}
                </text>
              </g>
            );
          })}

          <path d={bandPath} className="fill-teal-500/15 dark:fill-[#2DD4BF]/15" />

          <line
            x1={padLeft}
            x2={width - padRight}
            y1={bufferY}
            y2={bufferY}
            stroke="#D97706"
            strokeWidth="1.5"
            strokeDasharray="5 4"
          />

          <path
            d={linePath((p) => p.p90)}
            fill="none"
            className="stroke-teal-600 dark:stroke-[#2DD4BF]"
            strokeWidth="1.5"
            strokeDasharray="4 3"
          />
          <path
            d={linePath((p) => p.p50)}
            fill="none"
            className="stroke-slate-900 dark:stroke-[#2DD4BF]"
            strokeWidth="2.5"
          />
          <path
            d={linePath((p) => p.p10)}
            fill="none"
            stroke="#DC2626"
            strokeWidth="1.5"
            strokeDasharray="4 3"
          />

          {points.map((p, idx) => (
            <g key={p.label}>
              <circle
                cx={xFor(idx)}
                cy={yFor(p.p50)}
                r={hoveredIdx === idx ? 5 : 3.5}
                className="fill-slate-900 dark:fill-[#2DD4BF]"
              />
              <circle
                cx={xFor(idx)}
                cy={yFor(p.p50)}
                r="14"
                fill="transparent"
                tabIndex={0}
                role="button"
                aria-label={`${p.label} (${formatHumanDate(p.date)}): median ${formatInrFromPaise(p.p50)}, P10 ${formatInrFromPaise(p.p10)}, P90 ${formatInrFromPaise(p.p90)}`}
                onMouseEnter={() => setHoveredIdx(idx)}
                onMouseLeave={() => setHoveredIdx(null)}
                onFocus={() => setHoveredIdx(idx)}
                onBlur={() => setHoveredIdx(null)}
                className="cursor-pointer focus:outline-none"
              />
              <text
                x={xFor(idx)}
                y={height - 8}
                textAnchor="middle"
                className="fill-slate-500 text-[11px] dark:fill-[#8B98AE]"
              >
                {p.label}
              </text>
            </g>
          ))}
        </svg>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap gap-4 text-slate-600 dark:text-[#8B98AE]">
          <span className="flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-4 bg-slate-900 dark:bg-[#2DD4BF]" /> P50 Median
          </span>
          <span className="flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-4 border-t-2 border-dashed border-teal-600 dark:border-[#2DD4BF]" />{" "}
            P90 Upside
          </span>
          <span className="flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-4 border-t-2 border-dashed border-red-600" /> P10
            Downside
          </span>
          <span className="flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-4 border-t-2 border-dashed border-amber-600" />{" "}
            Min Buffer
          </span>
        </div>

        {activePoint ? (
          <div
            aria-live="polite"
            className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-700 dark:border-slate-700 dark:bg-[#070B14] dark:text-[#E8EEF7]"
          >
            <span className="font-semibold">{activePoint.label}</span> (
            {formatHumanDate(activePoint.date)}): P10 {formatInrFromPaise(activePoint.p10)} ·{" "}
            <span className="font-semibold">P50 {formatInrFromPaise(activePoint.p50)}</span> · P90{" "}
            {formatInrFromPaise(activePoint.p90)}
          </div>
        ) : (
          <span className="text-[11px] text-slate-500 dark:text-[#8B98AE]">
            Hover or focus any week point for exact P10/P50/P90 values
          </span>
        )}
      </div>
    </div>
  );
}

export function RunwayDashboard({ initialOutcome, canWriteAccounting }: RunwayDashboardProps) {
  const [outcome, setOutcome] = useState<LoadForecastOutcome>(initialOutcome);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [cashInput, setCashInput] = useState("");
  const [cashMessage, setCashMessage] = useState<string | null>(null);
  const [cashError, setCashError] = useState<string | null>(null);
  const [isSavingCash, setIsSavingCash] = useState(false);

  async function handleRefresh() {
    setIsRefreshing(true);
    const next = await refreshForecastAction();
    setOutcome(next);
    setIsRefreshing(false);
  }

  async function handleSaveCash(e: React.FormEvent) {
    e.preventDefault();
    setCashError(null);
    setCashMessage(null);
    setIsSavingCash(true);

    const res = await recordCashBalanceAction({ balanceInr: cashInput });
    if (!res.ok) {
      setIsSavingCash(false);
      setCashError(res.error);
      return;
    }

    setCashInput("");
    setCashMessage(`Saved opening cash balance for ${formatHumanDate(res.asOfDate)}.`);
    const next = await refreshForecastAction();
    setOutcome(next);
    setIsSavingCash(false);
  }

  if (outcome.status !== "ready") {
    return (
      <section className="rounded-xl border border-amber-200 bg-amber-50 p-6 dark:border-amber-900/60 dark:bg-amber-950/30">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-base font-semibold text-amber-900 dark:text-amber-200">
              {outcome.status === "stale_data" ? "Financial data updated" : "Forecast unavailable"}
            </h1>
            <p className="mt-1 text-sm text-amber-800 dark:text-amber-300">{outcome.message}</p>
          </div>
          <button
            type="button"
            disabled={isRefreshing}
            onClick={handleRefresh}
            className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-[#2DD4BF] dark:text-[#070B14]"
          >
            {isRefreshing ? "Refreshing..." : "Refresh Forecast"}
          </button>
        </div>
      </section>
    );
  }

  const { forecast } = outcome;
  const breachPct = (forecast.horizonBreachProbability * 100).toFixed(1);
  const headline = forecast.missingOpeningCash
    ? "Record your opening cash balance to see an accurate 8-week runway."
    : forecast.horizonBreachProbability === 0
      ? `Cash stays above your ${formatInrFromPaise(forecast.cashBufferPaise)} buffer across all simulated paths.`
      : forecast.horizonBreachProbability <= 0.25
        ? `Low-to-moderate shortfall risk: ${breachPct}% chance of dipping below ${formatInrFromPaise(forecast.cashBufferPaise)}.`
        : `Cash gap alert: ${breachPct}% chance of dipping below your ${formatInrFromPaise(forecast.cashBufferPaise)} buffer.`;

  return (
    <div className="space-y-6">
      <section className="flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-3xl space-y-1">
          <p className="text-xs font-medium uppercase tracking-wider text-teal-700 dark:text-[#2DD4BF]">
            8-Week Cash Runway · As of {formatHumanDate(forecast.asOfDate)}
          </p>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-[#E8EEF7]">
            {headline}
          </h1>
        </div>

        <button
          type="button"
          disabled={isRefreshing}
          onClick={handleRefresh}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 shadow-xs transition-colors hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-[#0E1524] dark:text-[#E8EEF7] dark:hover:border-slate-500"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${isRefreshing ? "animate-spin" : ""}`}
            aria-hidden="true"
          />
          <span>{isRefreshing ? "Refreshing..." : "Refresh"}</span>
        </button>
      </section>

      {forecast.warnings.length > 0 ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
          <p className="font-semibold">Input Warnings</p>
          <ul className="mt-1 list-disc space-y-1 pl-5 text-xs">
            {forecast.warnings.map((w, idx) => (
              <li key={idx}>{w}</li>
            ))}
          </ul>
          {forecast.openInvoiceCount === 0 ? (
            <p className="mt-2 text-xs">
              <Link href="/imports" className="font-medium underline">
                Import invoices, payments, or bills
              </Link>{" "}
              to populate receivables and payables.
            </p>
          ) : null}
        </div>
      ) : null}

      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-[#0E1524]">
          <p className="text-xs font-medium text-slate-500 dark:text-[#8B98AE]">Cash now</p>
          <p className="mt-1 text-2xl font-semibold text-slate-900 dark:text-[#E8EEF7]">
            {formatInrFromPaise(forecast.openingCashPaise)}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-[#8B98AE]">
            {forecast.missingOpeningCash
              ? "Not recorded"
              : `${formatHumanDate(forecast.cashAsOfDate)}${forecast.isCashBalanceStale ? " · Stale" : ""}`}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-[#0E1524]">
          <p className="text-xs font-medium text-slate-500 dark:text-[#8B98AE]">Open receivables</p>
          <p className="mt-1 text-2xl font-semibold text-slate-900 dark:text-[#E8EEF7]">
            {formatInrFromPaise(forecast.openReceivablesPaise)}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-[#8B98AE]">
            {forecast.openInvoiceCount} open invoice(s) · Buffer{" "}
            {formatInrFromPaise(forecast.cashBufferPaise)}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-[#0E1524]">
          <p className="text-xs font-medium text-slate-500 dark:text-[#8B98AE]">
            Shortfall probability
          </p>
          <p
            className={`mt-1 text-2xl font-semibold ${
              forecast.horizonBreachProbability > 0.25
                ? "text-red-700 dark:text-[#F87171]"
                : "text-teal-700 dark:text-[#2DD4BF]"
            }`}
          >
            {breachPct}%
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-[#8B98AE]">
            Across {forecast.simulations.toLocaleString("en-IN")} paths
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-[#0E1524]">
          <p className="text-xs font-medium text-slate-500 dark:text-[#8B98AE]">
            Expected shortfall
          </p>
          <p className="mt-1 text-2xl font-semibold text-slate-900 dark:text-[#E8EEF7]">
            {formatInrFromPaise(forecast.expectedShortfallPaise)}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-[#8B98AE]">
            Scheduled bills: {formatInrFromPaise(forecast.openPayablesPaise)}
          </p>
        </div>
      </section>

      <section className="grid gap-6 lg:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs lg:col-span-2 dark:border-slate-800 dark:bg-[#0E1524]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-slate-900 dark:text-[#E8EEF7]">
              Weekly Cash Projection (P10 / P50 / P90)
            </h2>
            <span className="text-xs text-slate-500 dark:text-[#8B98AE]">
              {forecast.reusedFromCache ? "Cached run" : "Fresh simulation"}
            </span>
          </div>
          <div className="mt-4">
            <RunwayProjectionChart forecast={forecast} />
          </div>
        </div>

        <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-[#0E1524]">
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900 dark:text-[#E8EEF7]">
                Top 3 Invoices to Chase
              </h2>
              <Link
                href="/chase"
                className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:underline dark:text-[#2DD4BF]"
              >
                <span>Full queue</span>
                <ArrowRight className="h-3 w-3" aria-hidden="true" />
              </Link>
            </div>

            {forecast.topChaseInvoices.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-200 p-4 text-xs text-slate-500 dark:border-slate-800 dark:text-[#8B98AE]">
                {forecast.openInvoiceCount === 0
                  ? "No open invoices found. Import invoices to see collection priorities."
                  : "No shortfall reduction projected from chasing open invoices under current buffer settings."}
              </div>
            ) : (
              <ul className="space-y-3">
                {forecast.topChaseInvoices.map((inv, idx) => (
                  <li
                    key={inv.invoiceId}
                    className="rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-[#070B14]"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="min-w-0 truncate text-sm font-semibold text-slate-900 dark:text-[#E8EEF7]">
                        #{idx + 1} · {inv.customerName}
                      </span>
                      <span className="shrink-0 font-mono text-xs text-slate-500 dark:text-[#8B98AE]">
                        {inv.invoiceNumber}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-slate-600 dark:text-[#8B98AE]">
                      {formatInrFromPaise(inv.outstandingPaise)} ·{" "}
                      {inv.daysOverdue > 0
                        ? `${inv.daysOverdue}d overdue`
                        : `Due ${formatHumanDate(inv.dueDate)}`}
                    </p>
                    <p className="mt-1 text-xs font-medium text-teal-700 dark:text-[#2DD4BF]">
                      Est. shortfall reduction:{" "}
                      {formatInrFromPaise(inv.marginalShortfallReductionPaise)}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <Link
            href="/chase"
            className="mt-4 inline-flex w-full items-center justify-center rounded-lg bg-slate-900 px-3 py-2 text-xs font-medium text-white hover:bg-slate-800 dark:bg-[#2DD4BF] dark:text-[#070B14] dark:hover:bg-[#5EEAD4]"
          >
            Open Chase Queue
          </Link>
        </div>
      </section>

      {canWriteAccounting ? (
        <form
          onSubmit={handleSaveCash}
          className="flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-[#0E1524]"
        >
          <div>
            <label
              htmlFor="opening-cash-inr"
              className="block text-xs font-medium text-slate-700 dark:text-[#8B98AE]"
            >
              Record or update today&apos;s opening cash (INR)
            </label>
            <input
              id="opening-cash-inr"
              type="text"
              inputMode="decimal"
              placeholder="e.g. 250000"
              value={cashInput}
              disabled={isSavingCash}
              onChange={(e) => setCashInput(e.target.value)}
              className="mt-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 dark:border-slate-700 dark:bg-[#070B14] dark:text-[#E8EEF7]"
            />
          </div>
          <button
            type="submit"
            disabled={isSavingCash || !cashInput.trim()}
            className="rounded-lg bg-slate-900 px-4 py-1.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-[#2DD4BF] dark:text-[#070B14]"
          >
            {isSavingCash ? "Saving..." : "Save Balance"}
          </button>
          {cashMessage ? (
            <span className="text-xs text-teal-700 dark:text-[#2DD4BF]">{cashMessage}</span>
          ) : null}
          {cashError ? (
            <span className="text-xs text-red-700 dark:text-[#F87171]">{cashError}</span>
          ) : null}
        </form>
      ) : (
        <div className="rounded-xl border border-slate-200 bg-white p-4 text-xs text-slate-600 dark:border-slate-800 dark:bg-[#0E1524] dark:text-[#8B98AE]">
          Read-only <span className="font-semibold">viewer</span> mode: contact an owner or accounts
          member to update the opening cash balance.
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <details className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-[#0E1524]">
          <summary className="flex cursor-pointer items-center gap-2 text-sm font-semibold text-slate-900 dark:text-[#E8EEF7]">
            <HelpCircle className="h-4 w-4 text-teal-700 dark:text-[#2DD4BF]" aria-hidden="true" />
            <span>How calculated?</span>
          </summary>
          <p className="mt-3 text-xs leading-relaxed text-slate-600 dark:text-[#8B98AE]">
            Dueflow estimates each customer&apos;s payment delay distribution using a
            recency-weighted Kaplan–Meier survival curve (180-day half-life) blended with your
            business-wide curve (empirical Bayes shrinkage k = 5). It then simulates{" "}
            {forecast.simulations.toLocaleString("en-IN")} correlated Monte Carlo paths (ρ ={" "}
            {forecast.rho.toFixed(2)}) over {forecast.horizonDays} days starting from your opening
            cash, adding open invoice collections and subtracting scheduled bills/outflows.
            Projections are probabilistic model outputs, not calibrated guarantees.
          </p>
        </details>

        <details className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-[#0E1524]">
          <summary className="cursor-pointer text-sm font-semibold text-slate-900 dark:text-[#E8EEF7]">
            Weekly breakdown (Weeks 1–8)
          </summary>
          <div className="mt-3 overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
            <table className="min-w-full divide-y divide-slate-200 text-left text-xs dark:divide-slate-800">
              <thead className="bg-slate-50 text-slate-600 dark:bg-[#070B14] dark:text-[#8B98AE]">
                <tr>
                  <th className="px-3 py-2 font-medium">Week</th>
                  <th className="px-3 py-2 font-medium">Date</th>
                  <th className="px-3 py-2 font-medium">P10</th>
                  <th className="px-3 py-2 font-medium">P50</th>
                  <th className="px-3 py-2 font-medium">P90</th>
                  <th className="px-3 py-2 font-medium">Breach</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {forecast.weeklyForecast.map((w) => (
                  <tr key={w.week}>
                    <td className="px-3 py-2 font-medium">W{w.week}</td>
                    <td className="px-3 py-2 font-mono">{formatHumanDate(w.date)}</td>
                    <td className="px-3 py-2 font-mono">{formatInrFromPaise(w.p10BalancePaise)}</td>
                    <td className="px-3 py-2 font-mono font-semibold">
                      {formatInrFromPaise(w.p50BalancePaise)}
                    </td>
                    <td className="px-3 py-2 font-mono">{formatInrFromPaise(w.p90BalancePaise)}</td>
                    <td className="px-3 py-2 font-mono">
                      {(w.breachProbability * 100).toFixed(1)}%
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      </div>
    </div>
  );
}
