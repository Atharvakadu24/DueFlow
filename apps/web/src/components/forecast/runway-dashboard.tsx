"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight, HelpCircle, RefreshCw } from "lucide-react";
import { recordCashBalanceAction, refreshForecastAction } from "@/app/actions/forecast";
import { formatCompactInr, formatHumanDate, formatInrFromPaise } from "@/lib/format";
import type { ForecastViewModel, LoadForecastOutcome } from "@/lib/forecast/service";

export { formatInrFromPaise };

interface RunwayDashboardProps {
  readonly initialOutcome: LoadForecastOutcome;
  readonly canWriteAccounting: boolean;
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
          aria-label="8-week cash fan chart showing bad case (P10), likely (P50), and good case (P90)"
        >
          <defs>
            <pattern
              id="ledger-marigold-hatch"
              width="6"
              height="6"
              patternTransform="rotate(45 0 0)"
              patternUnits="userSpaceOnUse"
            >
              <line
                x1="0"
                y1="0"
                x2="0"
                y2="6"
                className="stroke-[#8A5A00]/20 dark:stroke-[#E8A317]/20"
                strokeWidth="1.5"
              />
            </pattern>
          </defs>

          {yTicks.map((tick, i) => {
            const y = yFor(tick);
            return (
              <g key={i}>
                <line
                  x1={padLeft}
                  x2={width - padRight}
                  y1={y}
                  y2={y}
                  className="stroke-[#DDD3BF] dark:stroke-[#362F26]"
                  strokeWidth="1"
                />
                <text
                  x={padLeft - 8}
                  y={y + 4}
                  textAnchor="end"
                  className="fill-[#6B6155] font-mono text-[11px] dark:fill-[#A89E8C]"
                >
                  {formatCompactInr(tick)}
                </text>
              </g>
            );
          })}

          <path d={bandPath} fill="url(#ledger-marigold-hatch)" />
          <path d={bandPath} className="fill-[#8A5A00]/10 dark:fill-[#E8A317]/10" />

          <line
            x1={padLeft}
            x2={width - padRight}
            y1={bufferY}
            y2={bufferY}
            className="stroke-[#8A5A00] dark:stroke-[#E8A317]"
            strokeWidth="1.5"
            strokeDasharray="5 4"
          />

          <path
            d={linePath((p) => p.p90)}
            fill="none"
            className="stroke-[#2F6B45] dark:stroke-[#8DBB76]"
            strokeWidth="1.5"
            strokeDasharray="4 3"
          />
          <path
            d={linePath((p) => p.p50)}
            fill="none"
            className="stroke-[#1E1A16] dark:stroke-[#F1E9D8]"
            strokeWidth="2.5"
          />
          <path
            d={linePath((p) => p.p10)}
            fill="none"
            className="stroke-[#B3261E] dark:stroke-[#EF6A54]"
            strokeWidth="1.5"
            strokeDasharray="4 3"
          />

          {points.map((p, idx) => (
            <g key={p.label}>
              <circle
                cx={xFor(idx)}
                cy={yFor(p.p50)}
                r={hoveredIdx === idx ? 5 : 3.5}
                className="fill-[#1E1A16] dark:fill-[#F1E9D8]"
              />
              <circle
                cx={xFor(idx)}
                cy={yFor(p.p50)}
                r="14"
                fill="transparent"
                tabIndex={0}
                role="button"
                aria-label={`${p.label} (${formatHumanDate(p.date)}): likely ${formatInrFromPaise(p.p50)}, bad case ${formatInrFromPaise(p.p10)}, good case ${formatInrFromPaise(p.p90)}`}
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
                className="fill-[#6B6155] font-mono text-[11px] dark:fill-[#A89E8C]"
              >
                {p.label}
              </text>
            </g>
          ))}
        </svg>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap gap-4 text-[#6B6155] dark:text-[#A89E8C]">
          <span className="flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-4 bg-[#1E1A16] dark:bg-[#F1E9D8]" /> Likely (P50)
          </span>
          <span className="flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-4 border-t-2 border-dashed border-[#2F6B45] dark:border-[#8DBB76]" />{" "}
            Good case (P90)
          </span>
          <span className="flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-4 border-t-2 border-dashed border-[#B3261E] dark:border-[#EF6A54]" />{" "}
            Bad case (P10)
          </span>
          <span className="flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-4 border-t-2 border-dashed border-[#8A5A00] dark:border-[#E8A317]" />{" "}
            Buffer
          </span>
        </div>

        {activePoint ? (
          <div
            aria-live="polite"
            className="rounded-[4px] border border-[#DDD3BF] bg-[#F7F2E7] px-3 py-1.5 font-mono text-xs text-[#1E1A16] dark:border-[#362F26] dark:bg-[#14110E] dark:text-[#F1E9D8]"
          >
            <span className="font-semibold">{activePoint.label}</span> (
            {formatHumanDate(activePoint.date)}): Bad {formatInrFromPaise(activePoint.p10)} ·{" "}
            <span className="font-semibold">Likely {formatInrFromPaise(activePoint.p50)}</span> ·
            Good {formatInrFromPaise(activePoint.p90)}
          </div>
        ) : (
          <span className="text-[11px] text-[#6B6155] dark:text-[#A89E8C]">
            Hover or focus any week point for bad / likely / good case values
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
      <section className="rounded-[4px] border border-[#B3261E]/40 bg-[#FFFCF5] p-6 dark:border-[#EF6A54]/40 dark:bg-[#1E1A15]">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-base font-semibold text-[#B3261E] dark:text-[#EF6A54]">
              {outcome.status === "stale_data" ? "Financial data updated" : "Forecast unavailable"}
            </h1>
            <p className="mt-1 text-sm text-[#6B6155] dark:text-[#A89E8C]">{outcome.message}</p>
          </div>
          <button
            type="button"
            disabled={isRefreshing}
            onClick={handleRefresh}
            className="rounded-[4px] bg-[#8A5A00] px-4 py-2 text-sm font-medium text-[#FFFCF5] hover:opacity-90 disabled:opacity-50 dark:bg-[#E8A317] dark:text-[#14110E]"
          >
            {isRefreshing ? "Refreshing..." : "Refresh Forecast"}
          </button>
        </div>
      </section>
    );
  }

  const { forecast } = outcome;
  const breachPct = (forecast.horizonBreachProbability * 100).toFixed(1);
  const firstRiskWeek = forecast.weeklyForecast.find((w) => w.breachProbability > 0.1);
  const headline = forecast.missingOpeningCash
    ? "Record your opening cash balance to calculate your 8-week runway."
    : forecast.horizonBreachProbability === 0
      ? "You stay above your buffer for all 8 weeks."
      : firstRiskWeek
        ? `Risk of a shortfall in week ${firstRiskWeek.week} (${breachPct}% chance across 8 weeks).`
        : `Cash gap risk: ${breachPct}% chance of dipping below your ${formatInrFromPaise(forecast.cashBufferPaise)} buffer.`;

  return (
    <div className="space-y-6">
      <section className="flex flex-wrap items-start justify-between gap-4 border-b border-[#DDD3BF] pb-5 dark:border-[#362F26]">
        <div className="max-w-3xl space-y-1">
          <p className="font-mono text-xs uppercase tracking-wider text-[#8A5A00] dark:text-[#E8A317]">
            8-Week Cash Runway · {formatHumanDate(forecast.asOfDate)}
          </p>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-[#1E1A16] sm:text-3xl dark:text-[#F1E9D8]">
            {headline}
          </h1>
        </div>

        <button
          type="button"
          disabled={isRefreshing}
          onClick={handleRefresh}
          className="inline-flex items-center gap-1.5 rounded-[4px] border border-[#DDD3BF] bg-[#FFFCF5] px-3.5 py-2 text-sm font-medium text-[#1E1A16] transition-colors hover:bg-[#F7F2E7] disabled:opacity-50 dark:border-[#362F26] dark:bg-[#1E1A15] dark:text-[#F1E9D8] dark:hover:bg-[#14110E]"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${isRefreshing ? "animate-spin" : ""}`}
            aria-hidden="true"
          />
          <span>{isRefreshing ? "Refreshing..." : "Refresh"}</span>
        </button>
      </section>

      {forecast.warnings.length > 0 ? (
        <div className="rounded-[4px] border border-[#8A5A00]/40 bg-[#FFFCF5] p-4 text-sm text-[#1E1A16] dark:border-[#E8A317]/40 dark:bg-[#1E1A15] dark:text-[#F1E9D8]">
          <p className="font-semibold text-[#8A5A00] dark:text-[#E8A317]">Ledger Input Notes</p>
          <ul className="mt-1 list-disc space-y-1 pl-5 text-xs text-[#6B6155] dark:text-[#A89E8C]">
            {forecast.warnings.map((w, idx) => (
              <li key={idx}>{w}</li>
            ))}
          </ul>
          {forecast.openInvoiceCount === 0 ? (
            <p className="mt-2 text-xs">
              <Link
                href="/imports"
                className="font-semibold text-[#8A5A00] underline dark:text-[#E8A317]"
              >
                Import invoices, payments, or bills
              </Link>{" "}
              to populate receivables and payables.
            </p>
          ) : null}
        </div>
      ) : null}

      {/* Ruled 4-column ledger summary */}
      <section className="grid divide-y divide-[#DDD3BF] rounded-[4px] border border-[#DDD3BF] bg-[#FFFCF5] sm:grid-cols-2 sm:divide-x sm:divide-y-0 lg:grid-cols-4 dark:divide-[#362F26] dark:border-[#362F26] dark:bg-[#1E1A15]">
        <div className="p-5">
          <p className="text-xs font-medium text-[#6B6155] dark:text-[#A89E8C]">Cash now</p>
          <p className="mt-1 border-b-4 border-double border-[#DDD3BF] pb-1 font-mono text-2xl font-semibold tabular-nums text-[#1E1A16] dark:border-[#362F26] dark:text-[#F1E9D8]">
            {formatInrFromPaise(forecast.openingCashPaise)}
          </p>
          <p className="mt-1.5 font-mono text-xs text-[#6B6155] dark:text-[#A89E8C]">
            {forecast.missingOpeningCash
              ? "Not recorded"
              : `${formatHumanDate(forecast.cashAsOfDate)}${forecast.isCashBalanceStale ? " · Stale" : ""}`}
          </p>
        </div>

        <div className="p-5">
          <p className="text-xs font-medium text-[#6B6155] dark:text-[#A89E8C]">Open receivables</p>
          <p className="mt-1 border-b-4 border-double border-[#DDD3BF] pb-1 font-mono text-2xl font-semibold tabular-nums text-[#1E1A16] dark:border-[#362F26] dark:text-[#F1E9D8]">
            {formatInrFromPaise(forecast.openReceivablesPaise)}
          </p>
          <p className="mt-1.5 font-mono text-xs text-[#6B6155] dark:text-[#A89E8C]">
            {forecast.openInvoiceCount} open · Buffer {formatInrFromPaise(forecast.cashBufferPaise)}
          </p>
        </div>

        <div className="p-5">
          <p className="text-xs font-medium text-[#6B6155] dark:text-[#A89E8C]">
            Shortfall probability
          </p>
          <p
            className={`mt-1 border-b-4 border-double border-[#DDD3BF] pb-1 font-mono text-2xl font-semibold tabular-nums dark:border-[#362F26] ${
              forecast.horizonBreachProbability > 0.25
                ? "text-[#B3261E] dark:text-[#EF6A54]"
                : "text-[#2F6B45] dark:text-[#8DBB76]"
            }`}
          >
            {breachPct}%
          </p>
          <p className="mt-1.5 font-mono text-xs text-[#6B6155] dark:text-[#A89E8C]">
            {forecast.simulations.toLocaleString("en-IN")} ink strokes
          </p>
        </div>

        <div className="p-5">
          <p className="text-xs font-medium text-[#6B6155] dark:text-[#A89E8C]">
            Expected shortfall
          </p>
          <p className="mt-1 border-b-4 border-double border-[#DDD3BF] pb-1 font-mono text-2xl font-semibold tabular-nums text-[#1E1A16] dark:border-[#362F26] dark:text-[#F1E9D8]">
            {formatInrFromPaise(forecast.expectedShortfallPaise)}
          </p>
          <p className="mt-1.5 font-mono text-xs text-[#6B6155] dark:text-[#A89E8C]">
            Bills: {formatInrFromPaise(forecast.openPayablesPaise)}
          </p>
        </div>
      </section>

      <section className="grid gap-6 lg:grid-cols-3">
        <div className="rounded-[4px] border border-[#DDD3BF] bg-[#FFFCF5] p-6 lg:col-span-2 dark:border-[#362F26] dark:bg-[#1E1A15]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-base font-semibold text-[#1E1A16] dark:text-[#F1E9D8]">
              8-Week Cash Range
            </h2>
            <span className="font-mono text-xs text-[#6B6155] dark:text-[#A89E8C]">
              {forecast.reusedFromCache ? "Cached run" : "Fresh simulation"}
            </span>
          </div>
          <div className="mt-4">
            <RunwayProjectionChart forecast={forecast} />
          </div>
        </div>

        <div className="flex flex-col justify-between rounded-[4px] border border-[#DDD3BF] bg-[#FFFCF5] p-6 dark:border-[#362F26] dark:bg-[#1E1A15]">
          <div className="space-y-4">
            <div className="flex items-center justify-between border-b border-[#DDD3BF] pb-3 dark:border-[#362F26]">
              <h2 className="font-display text-base font-semibold text-[#1E1A16] dark:text-[#F1E9D8]">
                Top 3 to Chase
              </h2>
              <Link
                href="/chase"
                className="inline-flex items-center gap-1 text-xs font-medium text-[#8A5A00] hover:underline dark:text-[#E8A317]"
              >
                <span>Full queue</span>
                <ArrowRight className="h-3 w-3" aria-hidden="true" />
              </Link>
            </div>

            {forecast.topChaseInvoices.length === 0 ? (
              <div className="rounded-[4px] border border-dashed border-[#DDD3BF] p-4 text-xs text-[#6B6155] dark:border-[#362F26] dark:text-[#A89E8C]">
                {forecast.openInvoiceCount === 0
                  ? "No open invoices found. Import invoices to see collection priorities."
                  : "No shortfall reduction projected from chasing open invoices under current buffer settings."}
              </div>
            ) : (
              <ul className="divide-y divide-[#DDD3BF] dark:divide-[#362F26]">
                {forecast.topChaseInvoices.map((inv, idx) => (
                  <li
                    key={inv.invoiceId}
                    className="border-l-2 border-[#8A5A00] py-3 pl-3 dark:border-[#E8A317]"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="min-w-0 truncate text-sm font-semibold text-[#1E1A16] dark:text-[#F1E9D8]">
                        #{idx + 1} · {inv.customerName}
                      </span>
                      {inv.daysOverdue > 0 ? (
                        <span className="shrink-0 rounded-[2px] border border-[#B3261E]/50 px-1.5 py-0.5 font-mono text-[10px] font-medium uppercase text-[#B3261E] dark:border-[#EF6A54]/50 dark:text-[#EF6A54]">
                          OVERDUE
                        </span>
                      ) : null}
                    </div>
                    <p className="mt-1 font-mono text-xs text-[#6B6155] dark:text-[#A89E8C]">
                      {inv.invoiceNumber} · {formatInrFromPaise(inv.outstandingPaise)} ·{" "}
                      {inv.daysOverdue > 0
                        ? `${inv.daysOverdue}d overdue`
                        : `Due ${formatHumanDate(inv.dueDate)}`}
                    </p>
                    <p className="mt-1 font-mono text-xs font-medium text-[#2F6B45] dark:text-[#8DBB76]">
                      Reduces shortfall: {formatInrFromPaise(inv.marginalShortfallReductionPaise)}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <Link
            href="/chase"
            className="mt-4 inline-flex w-full items-center justify-center rounded-[4px] bg-[#8A5A00] px-3 py-2 text-xs font-semibold text-[#FFFCF5] hover:opacity-90 dark:bg-[#E8A317] dark:text-[#14110E]"
          >
            Open Chase Queue
          </Link>
        </div>
      </section>

      {canWriteAccounting ? (
        <form
          onSubmit={handleSaveCash}
          className="flex flex-wrap items-end gap-3 rounded-[4px] border border-[#DDD3BF] bg-[#FFFCF5] p-5 dark:border-[#362F26] dark:bg-[#1E1A15]"
        >
          <div>
            <label
              htmlFor="opening-cash-inr"
              className="block text-xs font-medium text-[#6B6155] dark:text-[#A89E8C]"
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
              className="mt-1 rounded-[4px] border border-[#DDD3BF] bg-[#F7F2E7] px-3 py-1.5 font-mono text-sm text-[#1E1A16] dark:border-[#362F26] dark:bg-[#14110E] dark:text-[#F1E9D8]"
            />
          </div>
          <button
            type="submit"
            disabled={isSavingCash || !cashInput.trim()}
            className="rounded-[4px] bg-[#1E1A16] px-4 py-1.5 text-sm font-medium text-[#FFFCF5] hover:opacity-90 disabled:opacity-50 dark:bg-[#E8A317] dark:text-[#14110E]"
          >
            {isSavingCash ? "Saving..." : "Save Balance"}
          </button>
          {cashMessage ? (
            <span className="text-xs text-[#2F6B45] dark:text-[#8DBB76]">{cashMessage}</span>
          ) : null}
          {cashError ? (
            <span className="text-xs text-[#B3261E] dark:text-[#EF6A54]">{cashError}</span>
          ) : null}
        </form>
      ) : (
        <div className="rounded-[4px] border border-[#DDD3BF] bg-[#FFFCF5] p-4 text-xs text-[#6B6155] dark:border-[#362F26] dark:bg-[#1E1A15] dark:text-[#A89E8C]">
          Read-only <span className="font-semibold">viewer</span> mode: contact an owner or accounts
          member to update the opening cash balance.
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <details className="rounded-[4px] border border-[#DDD3BF] bg-[#FFFCF5] p-5 dark:border-[#362F26] dark:bg-[#1E1A15]">
          <summary className="flex cursor-pointer items-center gap-2 text-sm font-semibold text-[#1E1A16] dark:text-[#F1E9D8]">
            <HelpCircle className="h-4 w-4 text-[#8A5A00] dark:text-[#E8A317]" aria-hidden="true" />
            <span>How is this calculated?</span>
          </summary>
          <p className="mt-3 text-xs leading-relaxed text-[#6B6155] dark:text-[#A89E8C]">
            Dueflow estimates each customer&apos;s payment delay distribution using a
            recency-weighted Kaplan–Meier survival curve (180-day half-life) blended with your
            business-wide curve (empirical Bayes shrinkage k = 5). It then simulates{" "}
            {forecast.simulations.toLocaleString("en-IN")} correlated Monte Carlo paths (ρ ={" "}
            {forecast.rho.toFixed(2)}) over {forecast.horizonDays} days starting from your opening
            cash, adding open invoice collections and subtracting scheduled bills/outflows.
            Projections are probabilistic model outputs, not calibrated guarantees.
          </p>
        </details>

        <details className="rounded-[4px] border border-[#DDD3BF] bg-[#FFFCF5] p-5 dark:border-[#362F26] dark:bg-[#1E1A15]">
          <summary className="cursor-pointer text-sm font-semibold text-[#1E1A16] dark:text-[#F1E9D8]">
            Weekly breakdown (Weeks 1–8)
          </summary>
          <div className="mt-3 overflow-x-auto rounded-[4px] border border-[#DDD3BF] dark:border-[#362F26]">
            <table className="min-w-full divide-y divide-[#DDD3BF] text-left text-xs dark:divide-[#362F26]">
              <thead className="bg-[#F7F2E7] text-[#6B6155] dark:bg-[#14110E] dark:text-[#A89E8C]">
                <tr>
                  <th className="px-3 py-2 font-medium">Week</th>
                  <th className="px-3 py-2 font-medium">Date</th>
                  <th className="px-3 py-2 text-right font-medium">Bad (P10)</th>
                  <th className="px-3 py-2 text-right font-medium">Likely (P50)</th>
                  <th className="px-3 py-2 text-right font-medium">Good (P90)</th>
                  <th className="px-3 py-2 text-right font-medium">Breach</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DDD3BF] dark:divide-[#362F26]">
                {forecast.weeklyForecast.map((w) => (
                  <tr key={w.week}>
                    <td className="px-3 py-2 font-mono font-medium">W{w.week}</td>
                    <td className="px-3 py-2 font-mono">{formatHumanDate(w.date)}</td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">
                      {formatInrFromPaise(w.p10BalancePaise)}
                    </td>
                    <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums">
                      {formatInrFromPaise(w.p50BalancePaise)}
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">
                      {formatInrFromPaise(w.p90BalancePaise)}
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">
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
