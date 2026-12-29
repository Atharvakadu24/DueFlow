import { describe, expect, it, vi } from "vitest";
import { loadForecastValidationSummary } from "./service";
import {
  buildCutOffInvoiceObservations,
  evaluateForecastAccuracy,
  type PersistedForecastRunInput,
} from "./validation";

const ORG_A = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";

describe("Forecast accuracy & cut-off validation", () => {
  it("prevents future payment and future invoice leakage in cut-off observations", () => {
    const obs = buildCutOffInvoiceObservations(
      [
        {
          invoiceId: "inv-before",
          customerId: "c1",
          issueDate: "2026-11-01",
          dueDate: "2026-11-15",
          amountPaise: 100000,
          voidedAt: null,
        },
        {
          invoiceId: "inv-after-cutoff",
          customerId: "c1",
          issueDate: "2026-12-05",
          dueDate: "2026-12-20",
          amountPaise: 50000,
          voidedAt: null,
        },
      ],
      [
        // Paid 40k before cutoff, 60k after cutoff
        { invoiceId: "inv-before", paymentDate: "2026-11-20", amountPaise: 40000 },
        { invoiceId: "inv-before", paymentDate: "2026-12-10", amountPaise: 60000 },
      ],
      "2026-11-30",
    );

    expect(obs).toHaveLength(1);
    expect(obs[0]?.invoiceId).toBe("inv-before");
    expect(obs[0]?.payments).toEqual([{ paymentDate: "2026-11-20", amountPaise: 40000 }]);
    expect(obs[0]?.outstandingPaise).toBe(60000);
  });

  it("computes MAE, bias, horizon breakdown, missing actuals, and skips incomplete future horizons", () => {
    const runs: PersistedForecastRunInput[] = [
      {
        id: "run-1",
        asOfDate: "2026-12-01",
        horizonDays: 56,
        simulations: 5000,
        horizonBreachProbability: 0.1,
        expectedShortfallPaise: 0,
        dataVersion: 1,
        createdAt: "2026-12-01T00:00:00Z",
        weeklyForecast: [
          // Week 1: predicted 100k, actual 90k -> error +10k (overestimated)
          {
            week: 1,
            date: "2026-12-08",
            dayIndex: 7,
            p10BalancePaise: 80000,
            p50BalancePaise: 100000,
            p90BalancePaise: 120000,
            breachProbability: 0,
          },
          // Week 2: predicted 120k, actual 140k -> error -20k (underestimated), outside P90
          {
            week: 2,
            date: "2026-12-15",
            dayIndex: 14,
            p10BalancePaise: 100000,
            p50BalancePaise: 120000,
            p90BalancePaise: 135000,
            breachProbability: 0,
          },
          // Week 3: missing actual cash balance on 2026-12-22
          {
            week: 3,
            date: "2026-12-22",
            dayIndex: 21,
            p10BalancePaise: 100000,
            p50BalancePaise: 130000,
            p90BalancePaise: 150000,
            breachProbability: 0,
          },
          // Week 5: incomplete future horizon (> todayIso 2026-12-30)
          {
            week: 5,
            date: "2027-01-05",
            dayIndex: 35,
            p10BalancePaise: 100000,
            p50BalancePaise: 140000,
            p90BalancePaise: 160000,
            breachProbability: 0,
          },
        ],
      },
    ];

    const summary = evaluateForecastAccuracy({
      forecastRuns: runs,
      cashBalances: [
        { asOfDate: "2026-12-08", balancePaise: 90000 },
        { asOfDate: "2026-12-15", balancePaise: 140000 },
      ],
      todayIso: "2026-12-30",
    });

    expect(summary.evaluatedObservations).toBe(2);
    expect(summary.missingActualsCount).toBe(1);
    expect(summary.pendingHorizonsCount).toBe(1);
    // MAE = (10k + 20k) / 2 = 15k
    expect(summary.maePaise).toBe(15000);
    // Bias = (+10k + -20k) / 2 = -5k (underestimating on average)
    expect(summary.biasPaise).toBe(-5000);
    expect(summary.bandHitCount).toBe(1);
    expect(summary.horizonBreakdown).toHaveLength(2);
  });

  it("handles insufficient historical data cleanly", () => {
    const empty = evaluateForecastAccuracy({
      forecastRuns: [],
      cashBalances: [],
      todayIso: "2026-12-30",
    });

    expect(empty.evaluatedObservations).toBe(0);
    expect(empty.maePaise).toBeNull();
    expect(empty.biasPaise).toBeNull();
  });

  it("deduplicates multiple forecast runs sharing the same as_of_date, keeping the latest", () => {
    const earlierRun: PersistedForecastRunInput = {
      id: "run-old",
      asOfDate: "2026-12-01",
      horizonDays: 56,
      simulations: 5000,
      horizonBreachProbability: 0.1,
      expectedShortfallPaise: 0,
      dataVersion: 1,
      createdAt: "2026-12-01T08:00:00Z",
      weeklyForecast: [
        {
          week: 1,
          date: "2026-12-08",
          dayIndex: 7,
          p10BalancePaise: 50000,
          p50BalancePaise: 70000,
          p90BalancePaise: 90000,
          breachProbability: 0,
        },
      ],
    };
    const latestRun: PersistedForecastRunInput = {
      ...earlierRun,
      id: "run-new",
      dataVersion: 2,
      createdAt: "2026-12-01T18:00:00Z",
      weeklyForecast: [
        {
          week: 1,
          date: "2026-12-08",
          dayIndex: 7,
          p10BalancePaise: 80000,
          p50BalancePaise: 100000,
          p90BalancePaise: 120000,
          breachProbability: 0,
        },
      ],
    };

    const summary = evaluateForecastAccuracy({
      forecastRuns: [earlierRun, latestRun],
      cashBalances: [{ asOfDate: "2026-12-08", balancePaise: 90000 }],
      todayIso: "2026-12-30",
    });

    expect(summary.evaluatedObservations).toBe(1);
    expect(summary.comparisons[0]?.runId).toBe("run-new");
    expect(summary.maePaise).toBe(10000);
  });

  it("scopes accuracy queries strictly to the authenticated organisation", async () => {
    const eqCalls: Array<{ table: string; col: string; val: string }> = [];
    const mockSupabase = {
      from: vi.fn((table: string) => ({
        select: vi.fn().mockReturnThis(),
        eq: vi.fn((col: string, val: string) => {
          eqCalls.push({ table, col, val });
          return {
            order: vi.fn().mockReturnThis(),
            limit: vi.fn().mockResolvedValue({ data: [], error: null }),
          };
        }),
      })),
    };

    const res = await loadForecastValidationSummary(
      mockSupabase as unknown as Parameters<typeof loadForecastValidationSummary>[0],
      ORG_A,
      "2026-12-30",
    );

    expect(res.error).toBeNull();
    expect(eqCalls).toEqual([
      { table: "forecast_runs", col: "org_id", val: ORG_A },
      { table: "cash_balances", col: "org_id", val: ORG_A },
    ]);
  });
});
