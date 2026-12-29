import type { WeeklyForecastPoint } from "@dueflow/engine";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getKolkataTodayIsoDate } from "@/lib/forecast/input-builder";
import {
  evaluateForecastAccuracy,
  type CashBalanceObservationInput,
  type ForecastAccuracySummary,
  type PersistedForecastRunInput,
} from "./validation";

export interface AccuracyPageData {
  readonly runs: readonly PersistedForecastRunInput[];
  readonly summary: ForecastAccuracySummary;
  readonly error: string | null;
}

function parseWeeklyForecast(summaryPayload: unknown): WeeklyForecastPoint[] {
  if (!summaryPayload || typeof summaryPayload !== "object") return [];
  const raw = (summaryPayload as Record<string, unknown>).weeklyForecast;
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (item): item is WeeklyForecastPoint =>
      Boolean(item) &&
      typeof item === "object" &&
      typeof (item as WeeklyForecastPoint).week === "number" &&
      typeof (item as WeeklyForecastPoint).date === "string" &&
      typeof (item as WeeklyForecastPoint).p50BalancePaise === "number",
  );
}

export async function loadForecastValidationSummary(
  supabase: SupabaseClient,
  orgId: string,
  todayIso: string = getKolkataTodayIsoDate(),
): Promise<AccuracyPageData> {
  const [runsRes, cashRes] = await Promise.all([
    supabase
      .from("forecast_runs")
      .select(
        "id, as_of_date, horizon_days, simulations, horizon_breach_probability, expected_shortfall_paise, data_version, created_at, summary_payload",
      )
      .eq("org_id", orgId)
      .order("created_at", { ascending: false })
      .limit(30),
    supabase
      .from("cash_balances")
      .select("as_of_date, balance_paise")
      .eq("org_id", orgId)
      .order("as_of_date", { ascending: false })
      .limit(365),
  ]);

  if (runsRes.error || cashRes.error) {
    return {
      runs: [],
      summary: evaluateForecastAccuracy({ forecastRuns: [], cashBalances: [], todayIso }),
      error: "Unable to load forecast validation data for this organisation.",
    };
  }

  const runs: PersistedForecastRunInput[] = (runsRes.data ?? []).map((r) => ({
    id: String(r.id),
    asOfDate: String(r.as_of_date),
    horizonDays: Number(r.horizon_days),
    simulations: Number(r.simulations),
    horizonBreachProbability: Number(r.horizon_breach_probability),
    expectedShortfallPaise: Number(r.expected_shortfall_paise),
    dataVersion: typeof r.data_version === "number" ? r.data_version : null,
    createdAt: String(r.created_at),
    weeklyForecast: parseWeeklyForecast(r.summary_payload),
  }));

  const cashBalances: CashBalanceObservationInput[] = (cashRes.data ?? []).map((cb) => ({
    asOfDate: String(cb.as_of_date),
    balancePaise: Number(cb.balance_paise),
  }));

  const summary = evaluateForecastAccuracy({
    forecastRuns: runs,
    cashBalances,
    todayIso,
  });

  return { runs, summary, error: null };
}
