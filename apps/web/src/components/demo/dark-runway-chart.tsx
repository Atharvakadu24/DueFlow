"use client";

import type { WeeklyForecastPoint } from "@dueflow/engine";
import { formatCompactInr, formatShortDate } from "@/lib/format";

interface DarkRunwayChartProps {
  readonly asOfDate?: string;
  readonly openingCashPaise: number;
  readonly cashBufferPaise: number;
  readonly weeklyForecast: readonly WeeklyForecastPoint[];
  readonly ghostForecast?: readonly WeeklyForecastPoint[];
  readonly samplePaths?: readonly (readonly number[])[];
  readonly animatePaths?: boolean;
  readonly isInView?: boolean;
}

export function DarkRunwayChart({
  asOfDate,
  openingCashPaise,
  cashBufferPaise,
  weeklyForecast,
  ghostForecast,
  samplePaths = [],
  animatePaths = false,
  isInView = true,
}: DarkRunwayChartProps) {
  const points = [
    {
      label: asOfDate ? formatShortDate(asOfDate, 0) : "W0",
      p10: openingCashPaise,
      p50: openingCashPaise,
      p90: openingCashPaise,
    },
    ...weeklyForecast.map((w) => ({
      label: asOfDate ? formatShortDate(asOfDate, w.week * 7) : `W${w.week}`,
      p10: w.p10BalancePaise,
      p50: w.p50BalancePaise,
      p90: w.p90BalancePaise,
    })),
  ];

  const ghostPoints = ghostForecast
    ? [{ p50: openingCashPaise }, ...ghostForecast.map((w) => ({ p50: w.p50BalancePaise }))]
    : null;

  const allValues = [
    cashBufferPaise,
    ...points.flatMap((p) => [p.p10, p.p50, p.p90]),
    ...(ghostPoints ? ghostPoints.map((g) => g.p50) : []),
    ...samplePaths.flat(),
  ];

  const rawMin = Math.min(...allValues);
  const rawMax = Math.max(...allValues);
  const span = Math.max(100_000, rawMax - rawMin);
  const minVal = rawMin - span * 0.08;
  const maxVal = rawMax + span * 0.08;

  const width = 720;
  const height = 276;
  const padLeft = 70;
  const padRight = 76;
  const padTop = 18;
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

  const bufferY = yFor(cashBufferPaise);
  const yTicks = [minVal, (minVal + maxVal) / 2, maxVal];
  const lastPoint = points[points.length - 1];
  const lastX = xFor(points.length - 1);

  return (
    <div className="w-full overflow-x-auto">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-64 w-full min-w-[320px]"
        role="img"
        aria-label="8-week cash fan chart showing bad case, likely, and good case"
      >
        <defs>
          <pattern
            id="carbon-marigold-hatch"
            width="6"
            height="6"
            patternTransform="rotate(45 0 0)"
            patternUnits="userSpaceOnUse"
          >
            <line x1="0" y1="0" x2="0" y2="6" stroke="rgba(232, 163, 23, 0.22)" strokeWidth="1.5" />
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
                stroke="#2E2C29"
                strokeWidth="1"
              />
              <text
                x={padLeft - 8}
                y={y + 4}
                textAnchor="end"
                fill="#9C9890"
                fontSize="11"
                className="font-mono"
              >
                {formatCompactInr(tick)}
              </text>
            </g>
          );
        })}

        <path d={bandPath} fill="url(#carbon-marigold-hatch)" />
        <path d={bandPath} fill="rgba(232, 163, 23, 0.1)" />

        {samplePaths.map((path, sIdx) => {
          const d = path
            .map(
              (val, idx) =>
                `${idx === 0 ? "M" : "L"}${xFor(idx).toFixed(1)},${yFor(val).toFixed(1)}`,
            )
            .join(" ");
          return (
            <path
              key={sIdx}
              d={d}
              fill="none"
              stroke="#E8A317"
              strokeWidth="1"
              strokeOpacity="0.28"
              className={
                animatePaths
                  ? `dueflow-path-animate ${isInView ? "" : "dueflow-path-paused"}`
                  : undefined
              }
            />
          );
        })}

        <line
          x1={padLeft}
          x2={width - padRight}
          y1={bufferY}
          y2={bufferY}
          stroke="#E8A317"
          strokeWidth="1.5"
          strokeDasharray="5 4"
        />

        {ghostPoints ? (
          <path
            d={ghostPoints
              .map(
                (g, idx) =>
                  `${idx === 0 ? "M" : "L"}${xFor(idx).toFixed(1)},${yFor(g.p50).toFixed(1)}`,
              )
              .join(" ")}
            fill="none"
            stroke="#9C9890"
            strokeWidth="1.5"
            strokeDasharray="2 3"
            strokeOpacity="0.7"
          />
        ) : null}

        {/* Good case: grey dashed */}
        <path
          d={linePath((p) => p.p90)}
          fill="none"
          stroke="#9C9890"
          strokeWidth="1.5"
          strokeDasharray="4 3"
        />

        {/* Likely: solid ink */}
        <path d={linePath((p) => p.p50)} fill="none" stroke="#EDEBE6" strokeWidth="2.5" />

        {/* Bad case: grey, turning vermilion only where it falls below buffer */}
        {points.slice(0, -1).map((p, idx) => {
          const next = points[idx + 1];
          if (!next) return null;
          const below = p.p10 < cashBufferPaise || next.p10 < cashBufferPaise;
          return (
            <line
              key={`p10-${idx}`}
              x1={xFor(idx)}
              y1={yFor(p.p10)}
              x2={xFor(idx + 1)}
              y2={yFor(next.p10)}
              stroke={below ? "#EF6A54" : "#9C9890"}
              strokeWidth="1.75"
              strokeDasharray="4 3"
            />
          );
        })}

        {points.map((p, idx) => (
          <g key={`${p.label}-${idx}`}>
            <circle cx={xFor(idx)} cy={yFor(p.p50)} r="3" fill="#EDEBE6" />
            {idx % 2 === 0 || idx === points.length - 1 ? (
              <text
                x={xFor(idx)}
                y={height - 8}
                textAnchor="middle"
                fill="#9C9890"
                fontSize="10"
                className="font-mono"
              >
                {p.label}
              </text>
            ) : null}
          </g>
        ))}

        {/* Right-end line labels */}
        {lastPoint ? (
          <g className="font-mono" fontSize="10">
            <text x={lastX + 6} y={yFor(lastPoint.p90) + 3} fill="#9C9890">
              Good case
            </text>
            <text x={lastX + 6} y={yFor(lastPoint.p50) + 3} fill="#EDEBE6" fontWeight="600">
              Likely
            </text>
            <text
              x={lastX + 6}
              y={yFor(lastPoint.p10) + 3}
              fill={lastPoint.p10 < cashBufferPaise ? "#EF6A54" : "#9C9890"}
            >
              Bad case
            </text>
          </g>
        ) : null}
      </svg>

      <div className="mt-3 flex flex-wrap gap-4 text-xs text-[#9C9890]">
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-0.5 w-4 bg-[#EDEBE6]" /> Likely
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-0.5 w-4 border-t-2 border-dashed border-[#9C9890]" /> Good
          case
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-0.5 w-4 border-t-2 border-dashed border-[#EF6A54]" /> Bad
          case (vermilion below buffer)
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-0.5 w-4 border-t-2 border-dashed border-[#E8A317]" />{" "}
          Buffer
        </span>
      </div>
    </div>
  );
}
