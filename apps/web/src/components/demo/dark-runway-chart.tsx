"use client";

import type { WeeklyForecastPoint } from "@dueflow/engine";
import { formatCompactInr } from "@/lib/format";

interface DarkRunwayChartProps {
  readonly openingCashPaise: number;
  readonly cashBufferPaise: number;
  readonly weeklyForecast: readonly WeeklyForecastPoint[];
  readonly samplePaths?: readonly (readonly number[])[];
  readonly animatePaths?: boolean;
  readonly isInView?: boolean;
}

export function DarkRunwayChart({
  openingCashPaise,
  cashBufferPaise,
  weeklyForecast,
  samplePaths = [],
  animatePaths = false,
  isInView = true,
}: DarkRunwayChartProps) {
  const points = [
    {
      label: "W0",
      p10: openingCashPaise,
      p50: openingCashPaise,
      p90: openingCashPaise,
    },
    ...weeklyForecast.map((w) => ({
      label: `W${w.week}`,
      p10: w.p10BalancePaise,
      p50: w.p50BalancePaise,
      p90: w.p90BalancePaise,
    })),
  ];

  const allValues = [
    cashBufferPaise,
    ...points.flatMap((p) => [p.p10, p.p50, p.p90]),
    ...samplePaths.flat(),
  ];

  const rawMin = Math.min(...allValues);
  const rawMax = Math.max(...allValues);
  const span = Math.max(100_000, rawMax - rawMin);
  const minVal = rawMin - span * 0.08;
  const maxVal = rawMax + span * 0.08;

  const width = 680;
  const height = 270;
  const padLeft = 68;
  const padRight = 18;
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

  const bufferY = yFor(cashBufferPaise);
  const yTicks = [minVal, (minVal + maxVal) / 2, maxVal];

  return (
    <div className="w-full overflow-x-auto">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-64 w-full min-w-[320px]"
        role="img"
        aria-label="8-week cash fan chart showing bad case (P10), likely (P50), and good case (P90)"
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
                stroke="#362F26"
                strokeWidth="1"
              />
              <text
                x={padLeft - 8}
                y={y + 4}
                textAnchor="end"
                fill="#A89E8C"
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
              strokeOpacity="0.32"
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

        <path
          d={linePath((p) => p.p90)}
          fill="none"
          stroke="#8DBB76"
          strokeWidth="1.5"
          strokeDasharray="4 3"
        />
        <path d={linePath((p) => p.p50)} fill="none" stroke="#F1E9D8" strokeWidth="2.5" />
        <path
          d={linePath((p) => p.p10)}
          fill="none"
          stroke="#EF6A54"
          strokeWidth="1.5"
          strokeDasharray="4 3"
        />

        {points.map((p, idx) => (
          <g key={p.label}>
            <circle cx={xFor(idx)} cy={yFor(p.p50)} r="3" fill="#F1E9D8" />
            <text
              x={xFor(idx)}
              y={height - 8}
              textAnchor="middle"
              fill="#A89E8C"
              fontSize="11"
              className="font-mono"
            >
              {p.label}
            </text>
          </g>
        ))}
      </svg>

      <div className="mt-3 flex flex-wrap gap-4 text-xs text-[#A89E8C]">
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-0.5 w-4 bg-[#F1E9D8]" /> Likely (P50)
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-0.5 w-4 border-t-2 border-dashed border-[#8DBB76]" /> Good
          case (P90)
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-0.5 w-4 border-t-2 border-dashed border-[#EF6A54]" /> Bad
          case (P10)
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-0.5 w-4 border-t-2 border-dashed border-[#E8A317]" />{" "}
          Buffer
        </span>
      </div>
    </div>
  );
}
