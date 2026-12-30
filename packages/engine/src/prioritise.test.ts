import { describe, expect, it } from "vitest";
import {
  EngineValidationError,
  prioritiseInvoiceChases,
  runCashFlowForecast,
  type CashFlowForecastResult,
  type ChaseCandidateInput,
  type OpenInvoiceInput,
  type SurvivalCurve,
} from "./index";

function makeCurve(
  points: ReadonlyArray<{ readonly delayDays: number; readonly survivalProbability: number }>,
  observationDate = "2026-03-01",
): SurvivalCurve {
  return {
    points: points.map((p) => ({
      delayDays: p.delayDays,
      survivalProbability: p.survivalProbability,
      atRiskWeight: 1,
      eventWeight: 0,
      censoredWeight: 0,
    })),
    paidInvoiceCount: 10,
    totalObservationWeight: 10,
    observationDate,
    halfLifeDays: 180,
  };
}

describe("@dueflow/engine invoice chase prioritisation", () => {
  it("matches hand-worked expected shortfall before and after chasing", () => {
    // 1 simulation, 14-day horizon, openingCash = 100_000, buffer = 100_000
    // Outflow of 60_000 on day 7 (2026-03-08): balance drops to 40_000 on day 7..13
    // inv-late (50_000) due 2026-03-01 pays at delay 14 (day 14 = 2026-03-15): baseline lowest = 40_000, shortfall = 60_000
    // Chasing inv-late with p=1 and chasePaymentDays=7 moves 50_000 from day 14 to day 7:
    //   day 7..14 balance becomes 100_000 - 60_000 + 50_000 = 90_000, lowest = 90_000, shortfall = 10_000
    //   marginal reduction = 60_000 - 10_000 = 50_000
    const forecast = runCashFlowForecast({
      asOfDate: "2026-03-01",
      openingCashPaise: 100_000,
      cashBufferPaise: 100_000,
      openInvoices: [
        {
          invoiceId: "inv-late",
          customerId: "c1",
          dueDate: "2026-03-01",
          outstandingPaise: 50_000,
          survivalCurve: makeCurve([{ delayDays: 14, survivalProbability: 0 }]),
        },
      ],
      expectedOutflows: [{ id: "bill-7", date: "2026-03-08", amountPaise: 60_000 }],
      options: { seed: 10, horizonDays: 14, simulations: 1, rho: 0.5 },
    });

    const originalPathSnapshot = new Float64Array(forecast.dailyBalancePaths[0] ?? []);

    const result = prioritiseInvoiceChases({
      forecast,
      candidates: [{ invoiceId: "inv-late", outstandingPaise: 50_000 }],
      options: { chaseSuccessProbability: 1, chasePaymentDays: 7 },
    });

    expect(result.baselineExpectedShortfallPaise).toBe(60_000);
    expect(result.selectedInvoices).toEqual([
      {
        rank: 1,
        invoiceId: "inv-late",
        outstandingPaise: 50_000,
        marginalShortfallReductionPaise: 50_000,
        expectedShortfallAfterPaise: 10_000,
      },
    ]);
    // Must not mutate original forecast paths
    expect(forecast.dailyBalancePaths[0]).toEqual(originalPathSnapshot);
  });

  it("moves unpaid invoices into the horizon, ignores already-earlier payments, and respects chase probabilities 0 and 1", () => {
    const forecast = runCashFlowForecast({
      asOfDate: "2026-03-01",
      openingCashPaise: 100_000,
      cashBufferPaise: 100_000,
      openInvoices: [
        {
          // Unpaid within horizon (empty curve -> -1)
          invoiceId: "inv-unpaid",
          customerId: "c1",
          dueDate: "2026-03-01",
          outstandingPaise: 40_000,
          survivalCurve: makeCurve([]),
        },
        {
          // Already paid on day 3 (<= chasePaymentDays=7): must not be delayed
          invoiceId: "inv-early",
          customerId: "c2",
          dueDate: "2026-03-01",
          outstandingPaise: 40_000,
          survivalCurve: makeCurve([{ delayDays: 3, survivalProbability: 0 }]),
        },
      ],
      expectedOutflows: [{ id: "bill-7", date: "2026-03-08", amountPaise: 50_000 }],
      options: { seed: 7, horizonDays: 14, simulations: 10, rho: 0.5 },
    });

    const candidates: ChaseCandidateInput[] = [
      { invoiceId: "inv-unpaid", outstandingPaise: 40_000 },
      { invoiceId: "inv-early", outstandingPaise: 40_000 },
    ];

    const probZero = prioritiseInvoiceChases({
      forecast,
      candidates,
      options: { chaseSuccessProbability: 0, chasePaymentDays: 7 },
    });
    expect(probZero.selectedInvoices).toEqual([]);

    const beyondHorizon = prioritiseInvoiceChases({
      forecast,
      candidates,
      options: { chaseSuccessProbability: 1, chasePaymentDays: 15 },
    });
    expect(beyondHorizon.selectedInvoices).toEqual([]);

    const probOne = prioritiseInvoiceChases({
      forecast,
      candidates,
      options: { chaseSuccessProbability: 1, chasePaymentDays: 7 },
    });
    // Day 3 receives inv-early (100k + 40k = 140k); Day 7 loses 50k (90k) => baseline shortfall = 10_000
    // Chasing inv-unpaid adds 40k on day 7 => 130k => shortfall = 0; inv-early gives 0 benefit
    expect(probOne.baselineExpectedShortfallPaise).toBe(10_000);
    expect(probOne.selectedInvoices).toEqual([
      {
        rank: 1,
        invoiceId: "inv-unpaid",
        outstandingPaise: 40_000,
        marginalShortfallReductionPaise: 10_000,
        expectedShortfallAfterPaise: 0,
      },
    ]);
  });

  it("changes greedy ranking after applying the first selection and breaks ties deterministically", () => {
    // Opening = 100_000, buffer = 100_000, 14-day horizon
    // Outflow of 100_000 on day 7 => balance = 0 on days 7..14 (shortfall = 100_000)
    // Outflow of 50_000 on day 10 => balance = -50_000 on days 10..14 (lowest = -50_000, shortfall = 150_000)
    // Candidates (all unpaid in baseline, chased at day 7):
    //   inv-a (90_000): raises day 7..14 by 90_000 => lowest becomes -50_000 + 90_000 = 40_000 => shortfall 60_000 (red = 90_000)
    //   inv-b (80_000): red = 80_000 alone, but AFTER inv-a is selected, shortfall is only 60_000, so inv-b can only reduce 60_000!
    //   inv-c (80_000): same 80_000 as inv-b; after inv-a, inv-b and inv-c tie at 60_000 reduction -> tie-break by invoiceId ("inv-b" < "inv-c")
    const forecast = runCashFlowForecast({
      asOfDate: "2026-03-01",
      openingCashPaise: 100_000,
      cashBufferPaise: 100_000,
      openInvoices: [
        {
          invoiceId: "inv-a",
          customerId: "c1",
          dueDate: "2026-03-01",
          outstandingPaise: 90_000,
          survivalCurve: makeCurve([]),
        },
        {
          invoiceId: "inv-b",
          customerId: "c2",
          dueDate: "2026-03-01",
          outstandingPaise: 80_000,
          survivalCurve: makeCurve([]),
        },
        {
          invoiceId: "inv-c",
          customerId: "c3",
          dueDate: "2026-03-01",
          outstandingPaise: 80_000,
          survivalCurve: makeCurve([]),
        },
      ],
      expectedOutflows: [
        { id: "b1", date: "2026-03-08", amountPaise: 100_000 },
        { id: "b2", date: "2026-03-11", amountPaise: 50_000 },
      ],
      options: { seed: 5, horizonDays: 14, simulations: 1, rho: 0.5 },
    });

    const result = prioritiseInvoiceChases({
      forecast,
      candidates: [
        { invoiceId: "inv-c", outstandingPaise: 80_000 },
        { invoiceId: "inv-b", outstandingPaise: 80_000 },
        { invoiceId: "inv-a", outstandingPaise: 90_000 },
      ],
      options: { chaseSuccessProbability: 1, chasePaymentDays: 7, maxSelections: 2 },
    });

    expect(result.baselineExpectedShortfallPaise).toBe(150_000);
    expect(result.selectedInvoices).toEqual([
      {
        rank: 1,
        invoiceId: "inv-a",
        outstandingPaise: 90_000,
        marginalShortfallReductionPaise: 90_000,
        expectedShortfallAfterPaise: 60_000,
      },
      {
        rank: 2,
        invoiceId: "inv-b",
        outstandingPaise: 80_000,
        marginalShortfallReductionPaise: 60_000,
        expectedShortfallAfterPaise: 0,
      },
    ]);
  });

  it("handles opening-day buffer breach that cannot be cured by chasing on day 7", () => {
    // openingCash = 20_000 < buffer = 50_000 => day 0 breach shortfall = 30_000 even if inv-1 pays on day 7
    const forecast = runCashFlowForecast({
      asOfDate: "2026-03-01",
      openingCashPaise: 20_000,
      cashBufferPaise: 50_000,
      openInvoices: [
        {
          invoiceId: "inv-1",
          customerId: "c1",
          dueDate: "2026-03-01",
          outstandingPaise: 100_000,
          survivalCurve: makeCurve([]),
        },
      ],
      options: { seed: 1, horizonDays: 14, simulations: 5, rho: 0.5 },
    });

    const result = prioritiseInvoiceChases({
      forecast,
      candidates: [{ invoiceId: "inv-1", outstandingPaise: 100_000 }],
      options: { chaseSuccessProbability: 1, chasePaymentDays: 7 },
    });

    expect(result.baselineExpectedShortfallPaise).toBe(30_000);
    expect(result.selectedInvoices).toEqual([]);
  });

  it("is deterministic across repeated calls, candidate order, and adding unrelated candidates", () => {
    const openInvoices: OpenInvoiceInput[] = [
      {
        invoiceId: "inv-1",
        customerId: "c1",
        dueDate: "2026-03-01",
        outstandingPaise: 60_000,
        survivalCurve: makeCurve([
          { delayDays: 5, survivalProbability: 0.5 },
          { delayDays: 12, survivalProbability: 0 },
        ]),
      },
      {
        invoiceId: "inv-2",
        customerId: "c2",
        dueDate: "2026-03-01",
        outstandingPaise: 70_000,
        survivalCurve: makeCurve([{ delayDays: 14, survivalProbability: 0 }]),
      },
    ];

    const forecast = runCashFlowForecast({
      asOfDate: "2026-03-01",
      openingCashPaise: 100_000,
      cashBufferPaise: 100_000,
      openInvoices,
      expectedOutflows: [{ id: "bill", date: "2026-03-08", amountPaise: 90_000 }],
      options: { seed: 99, horizonDays: 21, simulations: 100, rho: 0.5 },
    });

    const a = prioritiseInvoiceChases({
      forecast,
      candidates: [
        { invoiceId: "inv-1", outstandingPaise: 60_000 },
        { invoiceId: "inv-2", outstandingPaise: 70_000 },
      ],
    });
    const b = prioritiseInvoiceChases({
      forecast,
      candidates: [
        { invoiceId: "inv-2", outstandingPaise: 70_000 },
        { invoiceId: "inv-1", outstandingPaise: 60_000 },
      ],
    });

    expect(a).toEqual(b);

    // Adding an unrelated invoice paying after the day-8 shortfall window (day 20)
    // does not perturb inv-1 or inv-2 chase outcomes or rankings.
    const forecastWithExtra = runCashFlowForecast({
      asOfDate: "2026-03-01",
      openingCashPaise: 100_000,
      cashBufferPaise: 100_000,
      openInvoices: [
        ...openInvoices,
        {
          invoiceId: "inv-unrelated",
          customerId: "c3",
          dueDate: "2026-03-01",
          outstandingPaise: 10_000,
          survivalCurve: makeCurve([{ delayDays: 20, survivalProbability: 0 }]),
        },
      ],
      expectedOutflows: [{ id: "bill", date: "2026-03-08", amountPaise: 90_000 }],
      options: { seed: 99, horizonDays: 21, simulations: 100, rho: 0.5 },
    });

    const withExtra = prioritiseInvoiceChases({
      forecast: forecastWithExtra,
      candidates: [
        { invoiceId: "inv-1", outstandingPaise: 60_000 },
        { invoiceId: "inv-2", outstandingPaise: 70_000 },
      ],
    });

    expect(withExtra.baselineExpectedShortfallPaise).toBe(a.baselineExpectedShortfallPaise);
    expect(withExtra.selectedInvoices).toEqual(a.selectedInvoices);
  });

  it("caps candidates at the 200 largest open invoices and validates malformed inputs", () => {
    const openInvoices: OpenInvoiceInput[] = Array.from({ length: 210 }, (_, idx) => ({
      invoiceId: `inv-${String(idx + 1).padStart(3, "0")}`,
      customerId: `cust-${idx % 10}`,
      dueDate: "2026-03-01",
      outstandingPaise: (idx + 1) * 1000,
      survivalCurve: makeCurve([]),
    }));

    const forecast = runCashFlowForecast({
      asOfDate: "2026-03-01",
      openingCashPaise: 500_000,
      cashBufferPaise: 500_000,
      openInvoices,
      expectedOutflows: [{ id: "bill", date: "2026-03-08", amountPaise: 300_000 }],
      options: { seed: 42, horizonDays: 14, simulations: 10, rho: 0.5 },
    });

    const result = prioritiseInvoiceChases({
      forecast,
      candidates: openInvoices.map((i) => ({
        invoiceId: i.invoiceId,
        outstandingPaise: i.outstandingPaise,
      })),
      options: { maxSelections: 3 },
    });

    expect(result.candidatesConsidered).toBe(200);
    expect(result.selectedInvoices).toHaveLength(3);

    expect(() =>
      prioritiseInvoiceChases({
        forecast,
        candidates: [{ invoiceId: "missing-id", outstandingPaise: 1000 }],
      }),
    ).toThrowError(EngineValidationError);

    expect(() =>
      prioritiseInvoiceChases({
        forecast,
        candidates: [
          { invoiceId: "inv-001", outstandingPaise: 1000 },
          { invoiceId: "inv-001", outstandingPaise: 1000 },
        ],
      }),
    ).toThrowError(EngineValidationError);

    expect(() =>
      prioritiseInvoiceChases({
        forecast,
        candidates: [],
        options: { chaseSuccessProbability: 1.2 },
      }),
    ).toThrowError(EngineValidationError);

    expect(() =>
      prioritiseInvoiceChases({
        forecast,
        candidates: [],
        options: { chasePaymentDays: 0 },
      }),
    ).toThrowError(EngineValidationError);

    expect(() =>
      prioritiseInvoiceChases({
        forecast,
        candidates: [],
        options: { maxSelections: -1 },
      }),
    ).toThrowError(EngineValidationError);
  });

  it(
    "benchmarks 5,000 simulations x 84 days x 200 candidates within reasonable runtime",
    { timeout: 15_000 },
    () => {
      const curve = makeCurve([
        { delayDays: 10, survivalProbability: 0.7 },
        { delayDays: 25, survivalProbability: 0.4 },
        { delayDays: 50, survivalProbability: 0.1 },
      ]);
      const openInvoices: OpenInvoiceInput[] = Array.from({ length: 200 }, (_, idx) => ({
        invoiceId: `bench-${String(idx + 1).padStart(3, "0")}`,
        customerId: `cust-${idx % 25}`,
        dueDate: "2026-03-01",
        outstandingPaise: 50_000 + idx * 500,
        survivalCurve: curve,
      }));

      const t0 = performance.now();
      const forecast = runCashFlowForecast({
        asOfDate: "2026-03-01",
        openingCashPaise: 2_000_000,
        cashBufferPaise: 1_500_000,
        openInvoices,
        expectedOutflows: [
          { id: "payroll-1", date: "2026-03-08", amountPaise: 4_000_000 },
          { id: "payroll-2", date: "2026-04-15", amountPaise: 6_000_000 },
        ],
        options: { seed: 2026, horizonDays: 84, simulations: 5000, rho: 0.5 },
      });
      const tForecast = performance.now() - t0;

      const t1 = performance.now();
      const prioritised = prioritiseInvoiceChases({
        forecast,
        candidates: openInvoices.map((i) => ({
          invoiceId: i.invoiceId,
          outstandingPaise: i.outstandingPaise,
        })),
        options: { maxSelections: 10 },
      });
      const tPrioritise = performance.now() - t1;

      console.info(
        `[Benchmark 5000x84x200] forecast=${tForecast.toFixed(1)}ms, prioritise(top10)=${tPrioritise.toFixed(1)}ms, selected=${prioritised.selectedInvoices.length}`,
      );

      expect(prioritised.candidatesConsidered).toBe(200);
      expect(prioritised.selectedInvoices).toHaveLength(10);
      expect(tPrioritise).toBeLessThan(10_000);
    },
  );

  it("verifies day 10->7 indexing, day 6/7 no-ops, inside/outside minima, overlapping shifts, and invalid offsets", () => {
    // 1. Day 10 -> Day 7:
    // Opening = 100_000, buffer = 100_000, horizon = 12
    // Outflow 40_000 on day 6 => day 6 = 60_000 (unchanged by chase at day 7!)
    // Outflow 30_000 on day 8 => day 8 = 30_000 (inside [7, 9]!)
    // Invoice inv-10 (50_000) pays on day 10 => day 10 becomes 80_000
    // Baseline lowest = 30_000 (day 8), shortfall = 70_000
    // Chasing inv-10 to day 7 raises days 7, 8, 9 by +50_000 (day 6 stays 60_000, day 10 stays 80_000):
    //   new day 8 = 80_000, minOutside = min(day6=60_000, day10=80_000) = 60_000
    //   newLowest = min(60_000, 80_000) = 60_000 => shortfall = 40_000, reduction = 30_000
    const f1 = runCashFlowForecast({
      asOfDate: "2026-03-01",
      openingCashPaise: 100_000,
      cashBufferPaise: 100_000,
      openInvoices: [
        {
          invoiceId: "inv-10",
          customerId: "c1",
          dueDate: "2026-03-01",
          outstandingPaise: 50_000,
          survivalCurve: makeCurve([{ delayDays: 10, survivalProbability: 0 }]),
        },
        {
          invoiceId: "inv-7",
          customerId: "c2",
          dueDate: "2026-03-01",
          outstandingPaise: 50_000,
          survivalCurve: makeCurve([{ delayDays: 7, survivalProbability: 0 }]),
        },
        {
          invoiceId: "inv-6",
          customerId: "c3",
          dueDate: "2026-03-01",
          outstandingPaise: 50_000,
          survivalCurve: makeCurve([{ delayDays: 6, survivalProbability: 0 }]),
        },
      ],
      expectedOutflows: [
        { id: "o6", date: "2026-03-07", amountPaise: 140_000 },
        { id: "o8", date: "2026-03-09", amountPaise: 30_000 },
      ],
      options: { seed: 1, horizonDays: 12, simulations: 1, rho: 0.5 },
    });

    // Day 6: 100_000 + 50_000 (inv-6) - 140_000 = 10_000
    // Day 7: 10_000 + 50_000 (inv-7) = 60_000
    // Day 8: 60_000 - 30_000 = 30_000
    // Day 10: 30_000 + 50_000 (inv-10) = 80_000
    // Wait: here day 6 = 10_000 is OUTSIDE [7, 9] and < day 8 (30_000), so minOutside = 10_000 <= currentLow!
    // Thus inv-10, inv-7, and inv-6 must ALL give 0 benefit!
    const outsideMinResult = prioritiseInvoiceChases({
      forecast: f1,
      candidates: [
        { invoiceId: "inv-10", outstandingPaise: 50_000 },
        { invoiceId: "inv-7", outstandingPaise: 50_000 },
        { invoiceId: "inv-6", outstandingPaise: 50_000 },
      ],
      options: { chaseSuccessProbability: 1, chasePaymentDays: 7 },
    });
    expect(outsideMinResult.baselineExpectedShortfallPaise).toBe(90_000);
    expect(outsideMinResult.selectedInvoices).toEqual([]);

    // 2. Minimum INSIDE [7, 9] (day 8 = 30_000), day 6 = 60_000, day 10 = 80_000:
    // Chasing inv-10 (50_000) to day 7 raises day 8 from 30_000 to 80_000; newLowest = min(60_000, 80_000) = 60_000.
    // inv-7 and inv-6 are already <= 7 so they give 0 benefit.
    const f2 = runCashFlowForecast({
      asOfDate: "2026-03-01",
      openingCashPaise: 100_000,
      cashBufferPaise: 100_000,
      openInvoices: [
        {
          invoiceId: "inv-10",
          customerId: "c1",
          dueDate: "2026-03-01",
          outstandingPaise: 50_000,
          survivalCurve: makeCurve([{ delayDays: 10, survivalProbability: 0 }]),
        },
        {
          invoiceId: "inv-7",
          customerId: "c2",
          dueDate: "2026-03-01",
          outstandingPaise: 50_000,
          survivalCurve: makeCurve([{ delayDays: 7, survivalProbability: 0 }]),
        },
        {
          invoiceId: "inv-6",
          customerId: "c3",
          dueDate: "2026-03-01",
          outstandingPaise: 50_000,
          survivalCurve: makeCurve([{ delayDays: 6, survivalProbability: 0 }]),
        },
      ],
      expectedOutflows: [
        { id: "o6", date: "2026-03-07", amountPaise: 90_000 },
        { id: "o7", date: "2026-03-08", amountPaise: 50_000 },
        { id: "o8", date: "2026-03-09", amountPaise: 30_000 },
      ],
      options: { seed: 1, horizonDays: 12, simulations: 1, rho: 0.5 },
    });

    // Day 6: 100_000 + 50_000 - 90_000 = 60_000
    // Day 7: 60_000 + 50_000 - 50_000 = 60_000
    // Day 8: 60_000 - 30_000 = 30_000 (lowest)
    // Day 10: 30_000 + 50_000 = 80_000
    const insideMinResult = prioritiseInvoiceChases({
      forecast: f2,
      candidates: [
        { invoiceId: "inv-10", outstandingPaise: 50_000 },
        { invoiceId: "inv-7", outstandingPaise: 50_000 },
        { invoiceId: "inv-6", outstandingPaise: 50_000 },
      ],
      options: { chaseSuccessProbability: 1, chasePaymentDays: 7 },
    });
    expect(insideMinResult.baselineExpectedShortfallPaise).toBe(70_000);
    expect(insideMinResult.selectedInvoices).toEqual([
      {
        rank: 1,
        invoiceId: "inv-10",
        outstandingPaise: 50_000,
        marginalShortfallReductionPaise: 30_000,
        expectedShortfallAfterPaise: 40_000,
      },
    ]);

    // 3. Multiple overlapping shifts in the same simulation:
    // Opening = 100_000, buffer = 100_000, horizon = 12
    // Outflow 80_000 on day 8 => balance = 20_000 on days 8..12 (shortfall = 80_000)
    // inv-a (30_000) pays day 10; inv-b (40_000) pays day 12 => both overlap on days 7..9
    // Round 1: inv-b (40_000) raises days 7..11 to 60_000 => shortfall 40_000 (red 40_000)
    // Round 2: inv-a (30_000) raises days 7..9 to 90_000, but days 10..11 stay 60_000 => minAfter = 60_000!
    // Wait: if inv-b is unpaid (-1) instead of day 12, inv-b raises days 7..12 to 60_000,
    // and then inv-a (day 10) raises days 7..9 to 90_000 while days 10..12 stay 60_000 (red = 0).
    // If both are unpaid (-1), both raise days 7..12 cumulatively: 20_000 + 40_000 + 30_000 = 90_000!
    const f3 = runCashFlowForecast({
      asOfDate: "2026-03-01",
      openingCashPaise: 100_000,
      cashBufferPaise: 100_000,
      openInvoices: [
        {
          invoiceId: "inv-a",
          customerId: "c1",
          dueDate: "2026-03-01",
          outstandingPaise: 30_000,
          survivalCurve: makeCurve([]),
        },
        {
          invoiceId: "inv-b",
          customerId: "c2",
          dueDate: "2026-03-01",
          outstandingPaise: 40_000,
          survivalCurve: makeCurve([]),
        },
      ],
      expectedOutflows: [{ id: "o8", date: "2026-03-09", amountPaise: 80_000 }],
      options: { seed: 1, horizonDays: 12, simulations: 1, rho: 0.5 },
    });

    const overlapResult = prioritiseInvoiceChases({
      forecast: f3,
      candidates: [
        { invoiceId: "inv-a", outstandingPaise: 30_000 },
        { invoiceId: "inv-b", outstandingPaise: 40_000 },
      ],
      options: { chaseSuccessProbability: 1, chasePaymentDays: 7 },
    });
    expect(overlapResult.baselineExpectedShortfallPaise).toBe(80_000);
    expect(overlapResult.selectedInvoices).toEqual([
      {
        rank: 1,
        invoiceId: "inv-b",
        outstandingPaise: 40_000,
        marginalShortfallReductionPaise: 40_000,
        expectedShortfallAfterPaise: 40_000,
      },
      {
        rank: 2,
        invoiceId: "inv-a",
        outstandingPaise: 30_000,
        marginalShortfallReductionPaise: 30_000,
        expectedShortfallAfterPaise: 10_000,
      },
    ]);

    // 4. Invalid sampled offsets (-2, 0, horizonDays + 1) must be rejected
    for (const badOffset of [-2, 0, 13]) {
      const badMap = new Map<string, Int16Array>([["inv-a", new Int16Array([badOffset])]]);
      const badForecast = { ...f3, sampledPaymentDayOffsetsByInvoice: badMap };
      expect(() =>
        prioritiseInvoiceChases({
          forecast: badForecast,
          candidates: [{ invoiceId: "inv-a", outstandingPaise: 30_000 }],
        }),
      ).toThrowError(EngineValidationError);
    }
  });

  it("keeps forecast flat when an old overdue invoice has no survival mass in horizon and breaks ties by extra cash, amount, then daysOverdue", () => {
    // 1. Very old invoice (330 days overdue) with max delay 30d -> S(330)=0, unpaid in 100% of runs
    const flatForecast = runCashFlowForecast({
      asOfDate: "2026-03-01",
      openingCashPaise: 500_000,
      cashBufferPaise: 100_000,
      openInvoices: [
        {
          invoiceId: "inv-old",
          customerId: "c-old",
          dueDate: "2025-04-05",
          outstandingPaise: 100_000,
          survivalCurve: makeCurve([
            { delayDays: 10, survivalProbability: 0.5 },
            { delayDays: 30, survivalProbability: 0 },
          ]),
        },
      ],
      options: { seed: 7, horizonDays: 56, simulations: 50, rho: 0.5 },
    });

    for (const wk of flatForecast.weeklyForecast) {
      expect(wk.p10BalancePaise).toBe(500_000);
      expect(wk.p50BalancePaise).toBe(500_000);
      expect(wk.p90BalancePaise).toBe(500_000);
    }
    const oldOffsets = flatForecast.sampledPaymentDayOffsetsByInvoice.get("inv-old");
    expect(oldOffsets?.every((d) => d === -1)).toBe(true);

    // 2. Tie-break: equal shortfall reduction (50_000), inv-unpaid adds extra cash in horizon whereas inv-late-in-horizon does not
    const tieForecast: CashFlowForecastResult = {
      asOfDate: "2026-03-01",
      horizonDays: 14,
      simulations: 1,
      rho: 0.5,
      seed: 1,
      openingCashPaise: 100_000,
      cashBufferPaise: 100_000,
      weeklyForecast: [],
      horizonBreachProbability: 1,
      expectedShortfallPaise: 50_000,
      dailyBalancePaths: [
        Float64Array.from([
          100_000, 100_000, 100_000, 100_000, 100_000, 100_000, 100_000, 50_000, 50_000, 50_000,
          100_000, 100_000, 100_000, 100_000,
        ]),
      ],
      lowestBalanceBySimulation: Float64Array.from([50_000]),
      sampledPaymentDayOffsetsByInvoice: new Map([
        ["inv-late-in-horizon", new Int16Array([11])], // already collected on day 11
        ["inv-unpaid", new Int16Array([-1])], // unpaid in horizon -> chasing adds cash in horizon
        ["inv-unpaid-older", new Int16Array([-1])],
      ]),
    };

    const tieRanked = prioritiseInvoiceChases({
      forecast: tieForecast,
      candidates: [
        { invoiceId: "inv-late-in-horizon", outstandingPaise: 60_000, daysOverdue: 90 },
        { invoiceId: "inv-unpaid", outstandingPaise: 50_000, daysOverdue: 10 },
        { invoiceId: "inv-unpaid-older", outstandingPaise: 50_000, daysOverdue: 45 },
      ],
      options: { chaseSuccessProbability: 1, chasePaymentDays: 7, maxSelections: 1 },
    });

    // inv-unpaid-older and inv-unpaid both tie inv-late-in-horizon on shortfall reduction (50_000),
    // beat it on extra cash in horizon (50_000 > 0), and inv-unpaid-older beats inv-unpaid on daysOverdue (45 > 10).
    expect(tieRanked.selectedInvoices[0]?.invoiceId).toBe("inv-unpaid-older");
  });
});
