"use client";

import type { WeeklyForecastPoint } from "@dueflow/engine";

interface DarkRunwayChartProps {
  readonly openingCashPaise: number;
  readonly cashBufferPaise: number;
  readonly weeklyForecast: readonly WeeklyForecastPoint[];
  readonly samplePaths?: readonly (readonly number[])[];
  readonly animatePaths?: boolean;
  readonly isInView?: boolean;
}

export function formatInrCompact(paise: number): string {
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
        aria-label="8-week cash runway projection showing P10 to P90 range and minimum cash buffer"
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
                stroke="#1E293B"
                strokeWidth="1"
              />
              <text x={padLeft - 8} y={y + 4} textAnchor="end" fill="#8B98AE" fontSize="11">
                {formatInrCompact(tick)}
              </text>
            </g>
          );
        })}

        <path d={bandPath} fill="rgba(45, 212, 191, 0.14)" />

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
              stroke="#2DD4BF"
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
          stroke="#F59E0B"
          strokeWidth="1.5"
          strokeDasharray="5 4"
        />

        <path
          d={linePath((p) => p.p90)}
          fill="none"
          stroke="#2DD4BF"
          strokeWidth="1.5"
          strokeDasharray="4 3"
          strokeOpacity="0.8"
        />
        <path d={linePath((p) => p.p50)} fill="none" stroke="#2DD4BF" strokeWidth="2.5" />
        <path
          d={linePath((p) => p.p10)}
          fill="none"
          stroke="#F87171"
          strokeWidth="1.5"
          strokeDasharray="4 3"
        />

        {points.map((p, idx) => (
          <g key={p.label}>
            <circle cx={xFor(idx)} cy={yFor(p.p50)} r="3" fill="#2DD4BF" />
            <text x={xFor(idx)} y={height - 8} textAnchor="middle" fill="#8B98AE" fontSize="11">
              {p.label}
            </text>
          </g>
        ))}
      </svg>

      <div className="mt-3 flex flex-wrap gap-4 text-xs text-[#8B98AE]">
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-0.5 w-4 bg-[#2DD4BF]" /> P50 (Median)
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-0.5 w-4 border-t-2 border-dashed border-[#2DD4BF]" /> P90
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-0.5 w-4 border-t-2 border-dashed border-[#F87171]" /> P10
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-0.5 w-4 border-t-2 border-dashed border-[#F59E0B]" /> Min
          Buffer
        </span>
      </div>
    </div>
  );
}
