"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight, HelpCircle, RefreshCw, X } from "lucide-react";
import { recordCashBalanceAction, refreshForecastAction } from "@/app/actions/forecast";
import { buildRunwayHeadline } from "@/lib/forecast/headline";
import {
  formatCompactInr,
  formatHumanDate,
  formatHumanDateTime,
  formatInrFromPaise,
  formatShortDate,
} from "@/lib/format";
import type { ForecastViewModel, LoadForecastOutcome } from "@/lib/forecast/service";

export { formatInrFromPaise };

interface RunwayDashboardProps {
  readonly initialOutcome: LoadForecastOutcome;
  readonly canWriteAccounting: boolean;
}

function RunwayProjectionChart({ forecast }: { readonly forecast: ForecastViewModel }) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [activeMarkerIdx, setActiveMarkerIdx] = useState<number | null>(null);

  const points = [
    {
      label: formatShortDate(forecast.asOfDate, 0),
      date: forecast.asOfDate,
      p10: forecast.openingCashPaise,
      p50: forecast.openingCashPaise,
      p90: forecast.openingCashPaise,
      breachProbability: forecast.openingCashPaise < forecast.cashBufferPaise ? 1 : 0,
    },
    ...forecast.weeklyForecast.map((w) => ({
      label: formatShortDate(w.date, 0),
      date: w.date,
      p10: w.p10BalancePaise,
      p50: w.p50BalancePaise,
      p90: w.p90BalancePaise,
      breachProbability: w.breachProbability,
    })),
  ];

  const allEqual = points.every((p) => p.p10 === p.p50 && p.p50 === p.p90);

  const allValues = [forecast.cashBufferPaise, ...points.flatMap((p) => [p.p10, p.p50, p.p90])];
  const rawMin = Math.min(...allValues);
  const rawMax = Math.max(...allValues);
  const span = Math.max(100_000, rawMax - rawMin);
  const minVal = rawMin - span * 0.1;
  const maxVal = rawMax + span * 0.1;

  const width = 720;
  const height = 276;
  const padLeft = 72;
  const padRight = 78;
  const padTop = 20;
  const padBottom = 34;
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
  const activeMarker =
    activeMarkerIdx !== null ? (forecast.scheduledMarkers[activeMarkerIdx] ?? null) : null;
  const lastPoint = points[points.length - 1];
  const lastX = xFor(points.length - 1);
  const horizonDays = Math.max(1, forecast.horizonDays);
  const xForDayOffset = (dayOffset: number) =>
    padLeft + (Math.min(horizonDays, Math.max(0, dayOffset)) / horizonDays) * plotW;
  const billMarkers = forecast.scheduledMarkers.filter((m) => m.kind === "bill");
  const receiptMarkers = forecast.scheduledMarkers.filter((m) => m.kind === "expected_receipt");

  // Offset same-day markers of the same kind horizontally so they never completely overlap.
  const sameDayCounters = new Map<string, number>();
  const sameDayTotals = new Map<string, number>();
  for (const m of forecast.scheduledMarkers) {
    const key = `${m.kind}:${m.dayOffset}`;
    sameDayTotals.set(key, (sameDayTotals.get(key) ?? 0) + 1);
  }
  const positionedMarkers = forecast.scheduledMarkers.map((m) => {
    const key = `${m.kind}:${m.dayOffset}`;
    const slot = sameDayCounters.get(key) ?? 0;
    sameDayCounters.set(key, slot + 1);
    const total = sameDayTotals.get(key) ?? 1;
    const dx = (slot - (total - 1) / 2) * 7;
    return { marker: m, mx: xForDayOffset(m.dayOffset) + dx };
  });

  return (
    <div className="space-y-3">
      {allEqual ? (
        <p className="rounded-[4px] border border-[#DBD8D0] bg-[#F4F3EF] px-3 py-2 text-xs text-[#66625B] dark:border-[#2E2C29] dark:bg-[#121110] dark:text-[#9C9890]">
          Good case, Likely, and Bad case are identical because no open invoices are projected to
          settle within the next 8 weeks under current payment curves.
        </p>
      ) : null}

      <div className="relative w-full overflow-x-auto">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="h-64 w-full min-w-[320px]"
          role="img"
          aria-label="8-week cash fan chart showing bad case, likely, and good case"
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
                  className="stroke-[#DBD8D0] dark:stroke-[#2E2C29]"
                  strokeWidth="1"
                />
                <text
                  x={padLeft - 8}
                  y={y + 4}
                  textAnchor="end"
                  className="fill-[#66625B] font-mono text-[11px] dark:fill-[#9C9890]"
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

          {/* Good case: grey dashed */}
          <path
            d={linePath((p) => p.p90)}
            fill="none"
            className="stroke-[#66625B] dark:stroke-[#9C9890]"
            strokeWidth="1.5"
            strokeDasharray="4 3"
          />

          {/* Likely: solid ink */}
          <path
            d={linePath((p) => p.p50)}
            fill="none"
            className="stroke-[#171614] dark:stroke-[#EDEBE6]"
            strokeWidth="2.5"
          />

          {/* Bad case: grey, turning vermilion only where it falls below buffer */}
          {points.slice(0, -1).map((p, idx) => {
            const next = points[idx + 1];
            if (!next) return null;
            const below = p.p10 < forecast.cashBufferPaise || next.p10 < forecast.cashBufferPaise;
            return (
              <line
                key={`p10-${idx}`}
                x1={xFor(idx)}
                y1={yFor(p.p10)}
                x2={xFor(idx + 1)}
                y2={yFor(next.p10)}
                className={
                  below
                    ? "stroke-[#B3261E] dark:stroke-[#EF6A54]"
                    : "stroke-[#66625B] dark:stroke-[#9C9890]"
                }
                strokeWidth="1.75"
                strokeDasharray="4 3"
              />
            );
          })}

          {points.map((p, idx) => (
            <g key={`${p.label}-${idx}`}>
              <circle
                cx={xFor(idx)}
                cy={yFor(p.p50)}
                r={hoveredIdx === idx ? 5 : 3.5}
                className="fill-[#171614] dark:fill-[#EDEBE6]"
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
              {idx % 2 === 0 || idx === points.length - 1 ? (
                <text
                  x={xFor(idx)}
                  y={height - 8}
                  textAnchor="middle"
                  className="fill-[#66625B] font-mono text-[10px] dark:fill-[#9C9890]"
                >
                  {p.label}
                </text>
              ) : null}
            </g>
          ))}

          {/* Right-end line labels */}
          {lastPoint ? (
            <g className="font-mono text-[10px]">
              <text
                x={lastX + 6}
                y={yFor(lastPoint.p90) + 3}
                className="fill-[#66625B] dark:fill-[#9C9890]"
              >
                Good case
              </text>
              <text
                x={lastX + 6}
                y={yFor(lastPoint.p50) + 3}
                className="fill-[#171614] font-semibold dark:fill-[#EDEBE6]"
              >
                Likely
              </text>
              <text
                x={lastX + 6}
                y={yFor(lastPoint.p10) + 3}
                className={
                  lastPoint.p10 < forecast.cashBufferPaise
                    ? "fill-[#B3261E] dark:fill-[#EF6A54]"
                    : "fill-[#66625B] dark:fill-[#9C9890]"
                }
              >
                Bad case
              </text>
            </g>
          ) : null}

          {/* Dated bills (vermilion) & expected receipts (green) markers */}
          {positionedMarkers.map(({ marker: m, mx }, idx) => {
            const isBill = m.kind === "bill";
            const my = isBill ? padTop + plotH + 6 : padTop + plotH - 6;
            const markerLabel = `${isBill ? "Bill" : "Expected receipt"}: ${m.label} (${formatHumanDate(m.date)}) · ${formatInrFromPaise(m.amountPaise)}`;
            return (
              <g
                key={`${m.kind}-${m.date}-${idx}`}
                tabIndex={0}
                role="button"
                aria-label={markerLabel}
                onMouseEnter={() => {
                  setHoveredIdx(null);
                  setActiveMarkerIdx(idx);
                }}
                onMouseLeave={() => setActiveMarkerIdx((prev) => (prev === idx ? null : prev))}
                onFocus={() => {
                  setHoveredIdx(null);
                  setActiveMarkerIdx(idx);
                }}
                onClick={() => {
                  setHoveredIdx(null);
                  setActiveMarkerIdx((prev) => (prev === idx ? null : idx));
                }}
                className="cursor-pointer focus:outline-none"
              >
                <title>{markerLabel}</title>
                <circle cx={mx} cy={my} r="10" fill="transparent" />
                <polygon
                  points={
                    isBill
                      ? `${mx - 4},${my - 5} ${mx + 4},${my - 5} ${mx},${my + 1}`
                      : `${mx - 4},${my + 5} ${mx + 4},${my + 5} ${mx},${my - 1}`
                  }
                  className={
                    isBill
                      ? "fill-[#B3261E] dark:fill-[#EF6A54]"
                      : "fill-[#2F6B45] dark:fill-[#8DBB76]"
                  }
                />
              </g>
            );
          })}
        </svg>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap gap-4 text-[#66625B] dark:text-[#9C9890]">
          <span className="flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-4 bg-[#171614] dark:bg-[#EDEBE6]" /> Likely
          </span>
          <span className="flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-4 border-t-2 border-dashed border-[#66625B] dark:border-[#9C9890]" />{" "}
            Good case
          </span>
          <span className="flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-4 border-t-2 border-dashed border-[#B3261E] dark:border-[#EF6A54]" />{" "}
            Bad case (vermilion below buffer)
          </span>
          <span className="flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-4 border-t-2 border-dashed border-[#8A5A00] dark:border-[#E8A317]" />{" "}
            Buffer
          </span>
          {billMarkers.length > 0 ? (
            <span className="flex items-center gap-1.5 text-[#B3261E] dark:text-[#EF6A54]">
              ▼ Bills ({billMarkers.length})
            </span>
          ) : null}
          {receiptMarkers.length > 0 ? (
            <span className="flex items-center gap-1.5 text-[#2F6B45] dark:text-[#8DBB76]">
              ▲ Expected receipts ({receiptMarkers.length})
            </span>
          ) : null}
        </div>

        {activeMarker ? (
          <div
            aria-live="polite"
            className="rounded-[4px] border border-[#DBD8D0] bg-[#F4F3EF] px-3 py-1.5 font-mono text-xs text-[#171614] dark:border-[#2E2C29] dark:bg-[#121110] dark:text-[#EDEBE6]"
          >
            <span className="font-semibold">
              {activeMarker.kind === "bill" ? "Bill" : "Expected receipt"}:
            </span>{" "}
            {activeMarker.label} ({formatHumanDate(activeMarker.date)}) ·{" "}
            {formatInrFromPaise(activeMarker.amountPaise)}
          </div>
        ) : activePoint ? (
          <div
            aria-live="polite"
            className="rounded-[4px] border border-[#DBD8D0] bg-[#F4F3EF] px-3 py-1.5 font-mono text-xs text-[#171614] dark:border-[#2E2C29] dark:bg-[#121110] dark:text-[#EDEBE6]"
          >
            <span className="font-semibold">{activePoint.label}</span> (
            {formatHumanDate(activePoint.date)}): Bad {formatInrFromPaise(activePoint.p10)} ·{" "}
            <span className="font-semibold">Likely {formatInrFromPaise(activePoint.p50)}</span> ·
            Good {formatInrFromPaise(activePoint.p90)}
          </div>
        ) : (
          <span className="text-[11px] text-[#66625B] dark:text-[#9C9890]">
            Hover or focus any date point for Bad / Likely / Good values
          </span>
        )}
      </div>
    </div>
  );
}

export function RunwayDashboard({ initialOutcome, canWriteAccounting }: RunwayDashboardProps) {
  const [outcome, setOutcome] = useState<LoadForecastOutcome>(initialOutcome);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isCashDrawerOpen, setIsCashDrawerOpen] = useState(false);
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
      <section className="rounded-[4px] border border-[#B3261E]/40 bg-[#FCFBF8] p-6 dark:border-[#EF6A54]/40 dark:bg-[#1A1918]">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-base font-semibold text-[#B3261E] dark:text-[#EF6A54]">
              {outcome.status === "stale_data" ? "Financial data updated" : "Forecast unavailable"}
            </h1>
            <p className="mt-1 text-sm text-[#66625B] dark:text-[#9C9890]">{outcome.message}</p>
          </div>
          <button
            type="button"
            disabled={isRefreshing}
            onClick={handleRefresh}
            className="rounded-[4px] bg-[#8A5A00] px-4 py-2 text-sm font-medium text-[#FCFBF8] hover:opacity-90 disabled:opacity-50 dark:bg-[#E8A317] dark:text-[#121110]"
          >
            {isRefreshing ? "Refreshing..." : "Refresh Forecast"}
          </button>
        </div>
      </section>
    );
  }

  const { forecast } = outcome;
  const breachPct = (forecast.horizonBreachProbability * 100).toFixed(1);
  const needsBillsOrBuffer = forecast.cashBufferPaise <= 0 || forecast.openPayablesPaise <= 0;
  const headline = buildRunwayHeadline(forecast);

  return (
    <div className="space-y-6">
      <section className="flex flex-wrap items-start justify-between gap-4 border-b border-[#DBD8D0] pb-5 dark:border-[#2E2C29]">
        <div className="max-w-3xl space-y-1">
          <p className="font-mono text-xs uppercase tracking-wider text-[#66625B] dark:text-[#9C9890]">
            8-Week Cash Runway · {formatHumanDate(forecast.asOfDate)}
          </p>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-[#171614] sm:text-3xl dark:text-[#EDEBE6]">
            {headline}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canWriteAccounting ? (
            <button
              type="button"
              onClick={() => setIsCashDrawerOpen(true)}
              className="rounded-[4px] bg-[#171614] px-3.5 py-2 text-sm font-medium text-[#FCFBF8] hover:opacity-90 dark:bg-[#EDEBE6] dark:text-[#121110]"
            >
              {forecast.missingOpeningCash ? "Add cash balance" : "Edit cash"}
            </button>
          ) : null}
          <button
            type="button"
            disabled={isRefreshing}
            onClick={handleRefresh}
            className="inline-flex items-center gap-1.5 rounded-[4px] border border-[#DBD8D0] bg-[#FCFBF8] px-3.5 py-2 text-sm font-medium text-[#171614] transition-colors hover:bg-[#F4F3EF] disabled:opacity-50 dark:border-[#2E2C29] dark:bg-[#1A1918] dark:text-[#EDEBE6] dark:hover:bg-[#121110]"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${isRefreshing ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
            <span>{isRefreshing ? "Refreshing..." : "Refresh"}</span>
          </button>
        </div>
      </section>

      {needsBillsOrBuffer || forecast.missingOpeningCash ? (
        <section className="rounded-[4px] border border-[#DBD8D0] bg-[#FCFBF8] p-4 dark:border-[#2E2C29] dark:bg-[#1A1918]">
          <p className="font-mono text-[11px] uppercase tracking-wider text-[#66625B] dark:text-[#9C9890]">
            Setup checklist
          </p>
          <ul className="mt-2 grid gap-2 text-xs sm:grid-cols-3">
            <li className="rounded-[4px] border border-[#DBD8D0] px-3 py-2 dark:border-[#2E2C29]">
              <span className="font-semibold">
                {forecast.missingOpeningCash ? "○ Add opening cash" : "✓ Opening cash recorded"}
              </span>
            </li>
            <li className="rounded-[4px] border border-[#DBD8D0] px-3 py-2 dark:border-[#2E2C29]">
              <span className="font-semibold">
                {forecast.openPayablesPaise <= 0
                  ? "○ Import upcoming bills"
                  : "✓ Upcoming bills loaded"}
              </span>
            </li>
            <li className="rounded-[4px] border border-[#DBD8D0] px-3 py-2 dark:border-[#2E2C29]">
              <span className="font-semibold">
                {forecast.cashBufferPaise <= 0
                  ? "○ Set minimum cash buffer"
                  : "✓ Cash buffer configured"}
              </span>
            </li>
          </ul>
        </section>
      ) : null}

      {/* Ruled 3-figure ledger summary */}
      <section className="grid divide-y divide-[#DBD8D0] rounded-[4px] border border-[#DBD8D0] bg-[#FCFBF8] sm:grid-cols-3 sm:divide-x sm:divide-y-0 dark:divide-[#2E2C29] dark:border-[#2E2C29] dark:bg-[#1A1918]">
        <div className="p-5">
          <p className="text-xs font-medium text-[#66625B] dark:text-[#9C9890]">Cash now</p>
          <p className="mt-1 border-b-4 border-double border-[#DBD8D0] pb-1 font-mono text-2xl font-semibold tabular-nums text-[#171614] dark:border-[#2E2C29] dark:text-[#EDEBE6]">
            {formatInrFromPaise(forecast.openingCashPaise)}
          </p>
          <p className="mt-1.5 font-mono text-xs text-[#66625B] dark:text-[#9C9890]">
            {forecast.missingOpeningCash
              ? "Not recorded"
              : `${formatHumanDate(forecast.cashAsOfDate)}${forecast.isCashBalanceStale ? " · Stale" : ""}`}
          </p>
        </div>

        <div className="p-5">
          <p className="text-xs font-medium text-[#66625B] dark:text-[#9C9890]">
            Falling below your buffer
          </p>
          <p
            className={`mt-1 border-b-4 border-double border-[#DBD8D0] pb-1 font-mono text-2xl font-semibold tabular-nums dark:border-[#2E2C29] ${
              forecast.horizonBreachProbability > 0.25
                ? "text-[#B3261E] dark:text-[#EF6A54]"
                : "text-[#2F6B45] dark:text-[#8DBB76]"
            }`}
          >
            {breachPct}%
          </p>
          <p className="mt-1.5 font-mono text-xs text-[#66625B] dark:text-[#9C9890]">
            Based on {forecast.simulations.toLocaleString("en-IN")} possible outcomes · Shortfall{" "}
            {formatInrFromPaise(forecast.expectedShortfallPaise)}
          </p>
        </div>

        <div className="p-5">
          <p className="text-xs font-medium text-[#66625B] dark:text-[#9C9890]">
            Expected collections
          </p>
          <p className="mt-1 border-b-4 border-double border-[#DBD8D0] pb-1 font-mono text-2xl font-semibold tabular-nums text-[#171614] dark:border-[#2E2C29] dark:text-[#EDEBE6]">
            {forecast.expectedCollectionsPaise !== null
              ? formatInrFromPaise(forecast.expectedCollectionsPaise)
              : "—"}
          </p>
          <p className="mt-1.5 font-mono text-xs text-[#66625B] dark:text-[#9C9890]">
            Total open: {formatInrFromPaise(forecast.openReceivablesPaise)} (
            {forecast.openInvoiceCount} open) · Bills{" "}
            {formatInrFromPaise(forecast.openPayablesPaise)}
          </p>
        </div>
      </section>

      <section className="grid gap-6 lg:grid-cols-3">
        <div className="rounded-[4px] border border-[#DBD8D0] bg-[#FCFBF8] p-6 lg:col-span-2 dark:border-[#2E2C29] dark:bg-[#1A1918]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-base font-semibold text-[#171614] dark:text-[#EDEBE6]">
              8-Week Cash Range
            </h2>
            <span className="font-mono text-xs text-[#66625B] dark:text-[#9C9890]">
              Updated {formatHumanDateTime(forecast.createdAt)}
            </span>
          </div>
          <div className="mt-4">
            <RunwayProjectionChart forecast={forecast} />
          </div>
        </div>

        <div className="flex flex-col justify-between rounded-[4px] border border-[#DBD8D0] bg-[#FCFBF8] p-6 dark:border-[#2E2C29] dark:bg-[#1A1918]">
          <div className="space-y-4">
            <div className="flex items-center justify-between border-b border-[#DBD8D0] pb-3 dark:border-[#2E2C29]">
              <h2 className="font-display text-base font-semibold text-[#171614] dark:text-[#EDEBE6]">
                Top 3 to Chase
              </h2>
              <Link
                href="/chase"
                className="inline-flex items-center gap-1 text-xs font-medium text-[#171614] hover:underline dark:text-[#EDEBE6]"
              >
                <span>Full queue</span>
                <ArrowRight className="h-3 w-3" aria-hidden="true" />
              </Link>
            </div>

            {forecast.topChaseInvoices.length === 0 ? (
              <div className="rounded-[4px] border border-dashed border-[#DBD8D0] p-4 text-xs text-[#66625B] dark:border-[#2E2C29] dark:text-[#9C9890]">
                {forecast.openInvoiceCount === 0
                  ? "No open invoices found. Import invoices to see collection priorities."
                  : "No shortfall reduction projected from chasing open invoices under current buffer settings."}
              </div>
            ) : (
              <ul className="divide-y divide-[#DBD8D0] dark:divide-[#2E2C29]">
                {forecast.topChaseInvoices.map((inv, idx) => (
                  <li
                    key={inv.invoiceId}
                    className="border-l-2 border-[#8A5A00] py-3 pl-3 dark:border-[#E8A317]"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="min-w-0 truncate text-sm font-semibold text-[#171614] dark:text-[#EDEBE6]">
                        #{idx + 1} · {inv.customerName}
                      </span>
                      {inv.daysOverdue > 0 ? (
                        <span className="shrink-0 rounded-[2px] border border-[#B3261E]/50 px-1.5 py-0.5 font-mono text-[10px] font-medium uppercase text-[#B3261E] dark:border-[#EF6A54]/50 dark:text-[#EF6A54]">
                          OVERDUE
                        </span>
                      ) : null}
                    </div>
                    <p className="mt-1 font-mono text-xs text-[#66625B] dark:text-[#9C9890]">
                      {inv.invoiceNumber} · {formatInrFromPaise(inv.outstandingPaise)} ·{" "}
                      {inv.daysOverdue > 0
                        ? `${inv.daysOverdue}d overdue`
                        : `Due ${formatHumanDate(inv.dueDate)}`}
                    </p>
                    <p className="mt-1 font-mono text-xs font-medium text-[#2F6B45] dark:text-[#8DBB76]">
                      Cuts expected shortfall by{" "}
                      {formatInrFromPaise(inv.marginalShortfallReductionPaise)}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <Link
            href="/chase"
            className="mt-4 inline-flex w-full items-center justify-center rounded-[4px] bg-[#171614] px-3 py-2 text-xs font-semibold text-[#FCFBF8] hover:opacity-90 dark:bg-[#EDEBE6] dark:text-[#121110]"
          >
            Open Chase Queue
          </Link>
        </div>
      </section>

      {isCashDrawerOpen && canWriteAccounting ? (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-black/50"
          role="dialog"
          aria-modal="true"
          aria-labelledby="cash-drawer-title"
        >
          <div className="flex h-full w-full max-w-md flex-col justify-between border-l border-[#DBD8D0] bg-[#FCFBF8] p-6 dark:border-[#2E2C29] dark:bg-[#1A1918]">
            <div className="space-y-4">
              <div className="flex items-center justify-between border-b border-[#DBD8D0] pb-3 dark:border-[#2E2C29]">
                <h2
                  id="cash-drawer-title"
                  className="font-display text-lg font-semibold text-[#171614] dark:text-[#EDEBE6]"
                >
                  Update Opening Cash
                </h2>
                <button
                  type="button"
                  onClick={() => setIsCashDrawerOpen(false)}
                  aria-label="Close cash balance panel"
                  className="rounded-[4px] border border-[#DBD8D0] p-1 text-[#66625B] hover:text-[#171614] dark:border-[#2E2C29] dark:text-[#9C9890] dark:hover:text-[#EDEBE6]"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>

              <form onSubmit={handleSaveCash} className="space-y-4">
                <div>
                  <label
                    htmlFor="opening-cash-inr"
                    className="block text-xs font-medium text-[#66625B] dark:text-[#9C9890]"
                  >
                    Today&apos;s opening cash balance (INR)
                  </label>
                  <input
                    id="opening-cash-inr"
                    type="text"
                    inputMode="decimal"
                    placeholder="e.g. 250000"
                    value={cashInput}
                    disabled={isSavingCash}
                    onChange={(e) => setCashInput(e.target.value)}
                    className="mt-1.5 w-full rounded-[4px] border border-[#DBD8D0] bg-[#F4F3EF] px-3 py-2 font-mono text-sm text-[#171614] dark:border-[#2E2C29] dark:bg-[#121110] dark:text-[#EDEBE6]"
                  />
                </div>

                {cashMessage ? (
                  <p className="text-xs text-[#2F6B45] dark:text-[#8DBB76]">{cashMessage}</p>
                ) : null}
                {cashError ? (
                  <p className="text-xs text-[#B3261E] dark:text-[#EF6A54]">{cashError}</p>
                ) : null}

                <button
                  type="submit"
                  disabled={isSavingCash || !cashInput.trim()}
                  className="w-full rounded-[4px] bg-[#171614] px-4 py-2 text-sm font-semibold text-[#FCFBF8] hover:opacity-90 disabled:opacity-50 dark:bg-[#EDEBE6] dark:text-[#121110]"
                >
                  {isSavingCash ? "Saving..." : "Save Balance"}
                </button>
              </form>
            </div>
          </div>
        </div>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-2">
        <details className="rounded-[4px] border border-[#DBD8D0] bg-[#FCFBF8] p-5 dark:border-[#2E2C29] dark:bg-[#1A1918]">
          <summary className="flex cursor-pointer items-center gap-2 text-sm font-semibold text-[#171614] dark:text-[#EDEBE6]">
            <HelpCircle className="h-4 w-4 text-[#8A5A00] dark:text-[#E8A317]" aria-hidden="true" />
            <span>How is this calculated?</span>
          </summary>
          <p className="mt-3 text-xs leading-relaxed text-[#66625B] dark:text-[#9C9890]">
            Dueflow estimates each customer&apos;s payment delay distribution using a
            recency-weighted Kaplan–Meier survival curve (180-day half-life) blended with your
            business-wide curve (empirical Bayes shrinkage k = 5). It then simulates{" "}
            {forecast.simulations.toLocaleString("en-IN")} correlated Monte Carlo paths (ρ ={" "}
            {forecast.rho.toFixed(2)}) over {forecast.horizonDays} days starting from your opening
            cash, adding open invoice collections and subtracting scheduled bills/outflows.
            Projections are probabilistic model outputs, not calibrated guarantees.
          </p>
        </details>

        <details className="rounded-[4px] border border-[#DBD8D0] bg-[#FCFBF8] p-5 dark:border-[#2E2C29] dark:bg-[#1A1918]">
          <summary className="cursor-pointer text-sm font-semibold text-[#171614] dark:text-[#EDEBE6]">
            Weekly breakdown (Weeks 1–8)
          </summary>
          <div className="mt-3 overflow-x-auto rounded-[4px] border border-[#DBD8D0] dark:border-[#2E2C29]">
            <table className="min-w-full divide-y divide-[#DBD8D0] text-left text-xs dark:divide-[#2E2C29]">
              <thead className="bg-[#F4F3EF] text-[#66625B] dark:bg-[#121110] dark:text-[#9C9890]">
                <tr>
                  <th className="px-3 py-2 font-medium">Week</th>
                  <th className="px-3 py-2 font-medium">Date</th>
                  <th className="px-3 py-2 text-right font-medium">Bad (P10)</th>
                  <th className="px-3 py-2 text-right font-medium">Likely (P50)</th>
                  <th className="px-3 py-2 text-right font-medium">Good (P90)</th>
                  <th className="px-3 py-2 text-right font-medium">Breach</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DBD8D0] dark:divide-[#2E2C29]">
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
