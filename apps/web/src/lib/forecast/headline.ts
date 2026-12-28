import type { WeeklyForecastPoint } from "@dueflow/engine";
import { formatInrFromPaise } from "@/lib/format";

export interface RunwayHeadlineInput {
  readonly missingOpeningCash: boolean;
  readonly cashBufferPaise: number;
  readonly openPayablesPaise: number;
  readonly horizonBreachProbability: number;
  readonly weeklyForecast: readonly WeeklyForecastPoint[];
}

export function buildRunwayHeadline(forecast: RunwayHeadlineInput): string {
  if (forecast.missingOpeningCash) {
    return "Record your opening cash balance to calculate your 8-week runway.";
  }

  // A projected shortfall must always surface as the headline, even if bills or buffer are incomplete.
  if (forecast.horizonBreachProbability > 0) {
    const breachPct = (forecast.horizonBreachProbability * 100).toFixed(1);
    const firstRiskWeek = forecast.weeklyForecast.find((w) => w.breachProbability > 0.1);
    if (firstRiskWeek) {
      return `Risk of a shortfall in week ${firstRiskWeek.week} (${breachPct}% chance across 8 weeks).`;
    }
    if (forecast.cashBufferPaise <= 0) {
      return `Cash gap risk: ${breachPct}% chance of cash dropping below zero.`;
    }
    return `Cash gap risk: ${breachPct}% chance of falling below your ${formatInrFromPaise(forecast.cashBufferPaise)} buffer.`;
  }

  if (forecast.cashBufferPaise <= 0 || forecast.openPayablesPaise <= 0) {
    return "Add bills and a cash buffer to check your runway.";
  }

  return "You stay above your buffer for all 8 weeks.";
}
