"use client";

import { useState } from "react";
import Link from "next/link";
import { recordCashBalanceAction, refreshForecastAction } from "@/app/actions/forecast";
import type { ForecastViewModel, LoadForecastOutcome } from "@/lib/forecast/service";

interface RunwayDashboardProps {
  readonly initialOutcome: LoadForecastOutcome;
  readonly canWriteAccounting: boolean;
}

export function formatInrFromPaise(paise: number): string {
  const rupees = paise / 100;
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(rupees);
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

function RunwayProjectionChart({ forecast }: { readonly forecast: ForecastViewModel }) {
  const points = [
    {
      label: "W0",
      p10: forecast.openingCashPaise,
      p50: forecast.openingCashPaise,
      p90: forecast.openingCashPaise,
    },
    ...forecast.weeklyForecast.map((w) => ({
      label: `W${w.week}`,
      p10: w.p10BalancePaise,
      p50: w.p50BalancePaise,
      p90: w.p90BalancePaise,
    })),
  ];

  const allValues = [forecast.cashBufferPaise, ...points.flatMap((p) => [p.p10, p.p50, p.p90])];
  const rawMin = Math.min(...allValues);
  const rawMax = Math.max(...allValues);
  const span = Math.max(100_00, rawMax - rawMin);
  const minVal = rawMin - span * 0.1;
  const maxVal = rawMax + span * 0.1;

  const width = 720;
  const height = 260;
  const padLeft = 72;
  const padRight = 20;
  const padTop = 18;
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

  return (
    <div className="w-full overflow-x-auto">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-64 w-full min-w-[520px]"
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
                stroke="#e5e7eb"
                strokeWidth="1"
              />
              <text
                x={padLeft - 8}
                y={y + 4}
                textAnchor="end"
                className="fill-neutral-500 text-[11px]"
              >
                {formatCompactInr(tick)}
              </text>
            </g>
          );
        })}

        <path d={bandPath} fill="rgba(16, 185, 129, 0.14)" />

        <line
          x1={padLeft}
          x2={width - padRight}
          y1={bufferY}
          y2={bufferY}
          stroke="#d97706"
          strokeWidth="1.5"
          strokeDasharray="5 4"
        />

        <path
          d={linePath((p) => p.p90)}
          fill="none"
          stroke="#059669"
          strokeWidth="1.5"
          strokeDasharray="4 3"
        />
        <path d={linePath((p) => p.p50)} fill="none" stroke="#0f172a" strokeWidth="2.5" />
        <path
          d={linePath((p) => p.p10)}
          fill="none"
          stroke="#dc2626"
          strokeWidth="1.5"
          strokeDasharray="4 3"
        />

        {points.map((p, idx) => (
          <g key={p.label}>
            <circle cx={xFor(idx)} cy={yFor(p.p50)} r="3" fill="#0f172a" />
            <text
              x={xFor(idx)}
              y={height - 8}
              textAnchor="middle"
              className="fill-neutral-600 text-[11px]"
            >
              {p.label}
            </text>
          </g>
        ))}
      </svg>
      <div className="mt-2 flex flex-wrap gap-4 text-xs text-neutral-600">
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-0.5 w-4 bg-neutral-900" /> P50 (Median)
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-0.5 w-4 border-t-2 border-dashed border-emerald-600" />{" "}
          P90 (Upside)
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-0.5 w-4 border-t-2 border-dashed border-red-600" /> P10
          (Downside)
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-0.5 w-4 border-t-2 border-dashed border-amber-600" /> Min
          Cash Buffer
        </span>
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
    setCashMessage(`Saved opening cash balance for ${res.asOfDate}.`);
    const next = await refreshForecastAction();
    setOutcome(next);
    setIsSavingCash(false);
  }

  if (outcome.status !== "ready") {
    return (
      <section className="rounded-xl border border-amber-200 bg-amber-50 p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-amber-900">
              {outcome.status === "stale_data" ? "Financial data updated" : "Forecast unavailable"}
            </h2>
            <p className="mt-1 text-sm text-amber-800">{outcome.message}</p>
          </div>
          <button
            type="button"
            disabled={isRefreshing}
            onClick={handleRefresh}
            className="rounded-lg bg-neutral-900 px-4 py-2 text-sm font-medium text-white hover:bg-neutral-800 disabled:opacity-50"
          >
            {isRefreshing ? "Refreshing..." : "Refresh Forecast"}
          </button>
        </div>
      </section>
    );
  }

  const { forecast } = outcome;

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-neutral-900">8-Week Cash Runway</h2>
          <p className="text-xs text-neutral-500">
            As of {forecast.asOfDate} (Asia/Kolkata) · Horizon: {forecast.horizonDays} days ·{" "}
            {forecast.reusedFromCache ? "Reused cached run" : "Fresh simulation"}
          </p>
        </div>
        <button
          type="button"
          disabled={isRefreshing}
          onClick={handleRefresh}
          className="rounded-lg border border-neutral-300 bg-white px-3 py-1.5 text-sm font-medium text-neutral-800 hover:bg-neutral-50 disabled:opacity-50"
        >
          {isRefreshing ? "Refreshing..." : "Refresh Forecast"}
        </button>
      </div>

      {forecast.warnings.length > 0 ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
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

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-neutral-200 bg-white p-5">
          <p className="text-xs font-medium text-neutral-500">Available Cash</p>
          <p className="mt-1 text-2xl font-semibold text-neutral-900">
            {formatInrFromPaise(forecast.openingCashPaise)}
          </p>
          <p className="mt-1 text-xs text-neutral-500">
            {forecast.missingOpeningCash
              ? "Not recorded"
              : `As of ${forecast.cashAsOfDate}${forecast.isCashBalanceStale ? " (Stale)" : ""}`}
          </p>
        </div>

        <div className="rounded-xl border border-neutral-200 bg-white p-5">
          <p className="text-xs font-medium text-neutral-500">Minimum Cash Buffer</p>
          <p className="mt-1 text-2xl font-semibold text-neutral-900">
            {formatInrFromPaise(forecast.cashBufferPaise)}
          </p>
          <p className="mt-1 text-xs text-neutral-500">
            Open receivables: {formatInrFromPaise(forecast.openReceivablesPaise)}
          </p>
        </div>

        <div className="rounded-xl border border-neutral-200 bg-white p-5">
          <p className="text-xs font-medium text-neutral-500">Buffer Breach Probability</p>
          <p
            className={`mt-1 text-2xl font-semibold ${
              forecast.horizonBreachProbability > 0.25 ? "text-red-700" : "text-emerald-700"
            }`}
          >
            {(forecast.horizonBreachProbability * 100).toFixed(1)}%
          </p>
          <p className="mt-1 text-xs text-neutral-500">
            Across {forecast.simulations.toLocaleString("en-IN")} runs
          </p>
        </div>

        <div className="rounded-xl border border-neutral-200 bg-white p-5">
          <p className="text-xs font-medium text-neutral-500">Expected Shortfall</p>
          <p className="mt-1 text-2xl font-semibold text-neutral-900">
            {formatInrFromPaise(forecast.expectedShortfallPaise)}
          </p>
          <p className="mt-1 text-xs text-neutral-500">
            Scheduled outflows: {formatInrFromPaise(forecast.openPayablesPaise)}
          </p>
        </div>
      </div>

      {canWriteAccounting ? (
        <form
          onSubmit={handleSaveCash}
          className="flex flex-wrap items-end gap-3 rounded-xl border border-neutral-200 bg-white p-4"
        >
          <div>
            <label
              htmlFor="opening-cash-inr"
              className="block text-xs font-medium text-neutral-700"
            >
              Update today&apos;s opening cash (INR)
            </label>
            <input
              id="opening-cash-inr"
              type="text"
              inputMode="decimal"
              placeholder="e.g. 250000"
              value={cashInput}
              disabled={isSavingCash}
              onChange={(e) => setCashInput(e.target.value)}
              className="mt-1 rounded-lg border border-neutral-300 px-3 py-1.5 text-sm text-neutral-900"
            />
          </div>
          <button
            type="submit"
            disabled={isSavingCash || !cashInput.trim()}
            className="rounded-lg bg-neutral-900 px-4 py-1.5 text-sm font-medium text-white hover:bg-neutral-800 disabled:opacity-50"
          >
            {isSavingCash ? "Saving..." : "Save Balance"}
          </button>
          {cashMessage ? <span className="text-xs text-emerald-700">{cashMessage}</span> : null}
          {cashError ? <span className="text-xs text-red-700">{cashError}</span> : null}
        </form>
      ) : null}

      <div className="rounded-xl border border-neutral-200 bg-white p-6">
        <h3 className="text-sm font-semibold text-neutral-900">
          Weekly Cash Projection (P10 / P50 / P90)
        </h3>
        <div className="mt-4">
          <RunwayProjectionChart forecast={forecast} />
        </div>

        <div className="mt-6 overflow-x-auto rounded-lg border border-neutral-200">
          <table className="min-w-full divide-y divide-neutral-200 text-left text-xs">
            <thead className="bg-neutral-50 text-neutral-600">
              <tr>
                <th className="px-3 py-2 font-medium">Week</th>
                <th className="px-3 py-2 font-medium">Date</th>
                <th className="px-3 py-2 font-medium">P10 (Downside)</th>
                <th className="px-3 py-2 font-medium">P50 (Median)</th>
                <th className="px-3 py-2 font-medium">P90 (Upside)</th>
                <th className="px-3 py-2 font-medium">Breach Prob.</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-200 bg-white text-neutral-800">
              {forecast.weeklyForecast.map((w) => (
                <tr key={w.week}>
                  <td className="px-3 py-2 font-medium">Week {w.week}</td>
                  <td className="px-3 py-2 font-mono">{w.date}</td>
                  <td className="px-3 py-2 font-mono">{formatInrFromPaise(w.p10BalancePaise)}</td>
                  <td className="px-3 py-2 font-mono font-semibold">
                    {formatInrFromPaise(w.p50BalancePaise)}
                  </td>
                  <td className="px-3 py-2 font-mono">{formatInrFromPaise(w.p90BalancePaise)}</td>
                  <td className="px-3 py-2 font-mono">{(w.breachProbability * 100).toFixed(1)}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <p className="text-xs text-neutral-500">
        Assumptions: {forecast.simulations.toLocaleString("en-IN")} Monte Carlo simulations,
        customer correlation ρ = {forecast.rho.toFixed(2)}, 180-day payment recency half-life,
        shrinkage k = 5, engine v{forecast.engineVersion} (org data v{forecast.dataVersion}).
        Projections reflect historical payment timing and configured assumptions, not calibrated
        guarantees.
      </p>
    </section>
  );
}
