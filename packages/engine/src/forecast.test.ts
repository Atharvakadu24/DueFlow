import { describe, expect, it } from "vitest";
import {
  EngineValidationError,
  computeQuantilePaise,
  deriveSimulationRng,
  normalCdf,
  runCashFlowForecast,
  type CashFlowForecastInput,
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

function makeBaseInput(overrides: Partial<CashFlowForecastInput> = {}): CashFlowForecastInput {
  return {
    asOfDate: "2026-03-01",
    openingCashPaise: 500_000,
    cashBufferPaise: 200_000,
    openInvoices: [
      {
        invoiceId: "inv-1",
        customerId: "cust-a",
        dueDate: "2026-03-06",
        outstandingPaise: 100_000,
        survivalCurve: makeCurve([
          { delayDays: -2, survivalProbability: 0.7 },
          { delayDays: 0, survivalProbability: 0.4 },
          { delayDays: 5, survivalProbability: 0.1 },
          { delayDays: 10, survivalProbability: 0.0 },
        ]),
      },
      {
        invoiceId: "inv-2",
        customerId: "cust-b",
        dueDate: "2026-02-24",
        outstandingPaise: 150_000,
        survivalCurve: makeCurve([
          { delayDays: 0, survivalProbability: 0.8 },
          { delayDays: 8, survivalProbability: 0.4 },
          { delayDays: 15, survivalProbability: 0.0 },
        ]),
      },
    ],
    expectedInflows: [{ id: "in-1", date: "2026-03-10", amountPaise: 50_000 }],
    expectedOutflows: [{ id: "out-1", date: "2026-03-12", amountPaise: 120_000 }],
    options: {
      seed: 42,
      horizonDays: 28,
      simulations: 200,
      rho: 0.5,
    },
    ...overrides,
  };
}

describe("@dueflow/engine Monte Carlo determinism & stream isolation", () => {
  it("produces identical output for identical inputs and seed, and differs for different seeds", () => {
    const input = makeBaseInput();
    const first = runCashFlowForecast(input);
    const second = runCashFlowForecast(input);

    expect(first.weeklyForecast).toEqual(second.weeklyForecast);
    expect(first.horizonBreachProbability).toBe(second.horizonBreachProbability);
    expect(first.expectedShortfallPaise).toBe(second.expectedShortfallPaise);
    expect(first.lowestBalanceBySimulation).toEqual(second.lowestBalanceBySimulation);
    expect(first.dailyBalancePaths).toEqual(second.dailyBalancePaths);

    const differentSeed = runCashFlowForecast(
      makeBaseInput({ options: { ...input.options, seed: 99 } }),
    );
    expect(differentSeed.sampledPaymentDayOffsetsByInvoice.get("inv-1")).not.toEqual(
      first.sampledPaymentDayOffsetsByInvoice.get("inv-1"),
    );
  });

  it("is independent of openInvoices order and adding an unrelated invoice", () => {
    const base = runCashFlowForecast(makeBaseInput());
    const reversed = runCashFlowForecast(
      makeBaseInput({ openInvoices: [...makeBaseInput().openInvoices].reverse() }),
    );

    expect(reversed.weeklyForecast).toEqual(base.weeklyForecast);
    expect(reversed.sampledPaymentDayOffsetsByInvoice.get("inv-1")).toEqual(
      base.sampledPaymentDayOffsetsByInvoice.get("inv-1"),
    );

    const extraInvoice: OpenInvoiceInput = {
      invoiceId: "inv-3",
      customerId: "cust-c",
      dueDate: "2026-03-15",
      outstandingPaise: 80_000,
      survivalCurve: makeCurve([{ delayDays: 0, survivalProbability: 0 }]),
    };
    const withExtra = runCashFlowForecast(
      makeBaseInput({ openInvoices: [...makeBaseInput().openInvoices, extraInvoice] }),
    );

    expect(withExtra.sampledPaymentDayOffsetsByInvoice.get("inv-1")).toEqual(
      base.sampledPaymentDayOffsetsByInvoice.get("inv-1"),
    );
    expect(withExtra.sampledPaymentDayOffsetsByInvoice.get("inv-2")).toEqual(
      base.sampledPaymentDayOffsetsByInvoice.get("inv-2"),
    );
  });
});

describe("@dueflow/engine correlation structure", () => {
  const sharedCurve = makeCurve([
    { delayDays: 1, survivalProbability: 0.75 },
    { delayDays: 5, survivalProbability: 0.5 },
    { delayDays: 10, survivalProbability: 0.25 },
    { delayDays: 15, survivalProbability: 0.0 },
  ]);

  it("uses only customer shock when rho = 1 so identical customer invoices match every run", () => {
    const result = runCashFlowForecast(
      makeBaseInput({
        openInvoices: [
          {
            invoiceId: "inv-a1",
            customerId: "cust-shared",
            dueDate: "2026-03-01",
            outstandingPaise: 50_000,
            survivalCurve: sharedCurve,
          },
          {
            invoiceId: "inv-a2",
            customerId: "cust-shared",
            dueDate: "2026-03-01",
            outstandingPaise: 50_000,
            survivalCurve: sharedCurve,
          },
        ],
        options: { seed: 123, horizonDays: 21, simulations: 100, rho: 1 },
      }),
    );

    const offsets1 = result.sampledPaymentDayOffsetsByInvoice.get("inv-a1");
    const offsets2 = result.sampledPaymentDayOffsetsByInvoice.get("inv-a2");
    expect(offsets1).toEqual(offsets2);

    // Different curves/dueDates for the same customer at rho=1 share z_c (same u),
    // but sample their own curve-appropriate payment dates.
    const diffResult = runCashFlowForecast(
      makeBaseInput({
        openInvoices: [
          {
            invoiceId: "inv-b1",
            customerId: "cust-shared",
            dueDate: "2026-03-01",
            outstandingPaise: 50_000,
            survivalCurve: makeCurve([{ delayDays: 2, survivalProbability: 0 }]),
          },
          {
            invoiceId: "inv-b2",
            customerId: "cust-shared",
            dueDate: "2026-03-03",
            outstandingPaise: 50_000,
            survivalCurve: makeCurve([{ delayDays: 4, survivalProbability: 0 }]),
          },
        ],
        options: { seed: 123, horizonDays: 21, simulations: 10, rho: 1 },
      }),
    );
    expect(diffResult.sampledPaymentDayOffsetsByInvoice.get("inv-b1")?.[0]).toBe(2);
    expect(diffResult.sampledPaymentDayOffsetsByInvoice.get("inv-b2")?.[0]).toBe(6);
  });

  it("uses only invoice shock when rho = 0 matching manual normalCdf(z_i) sampling", () => {
    const seed = 777;
    const result = runCashFlowForecast(
      makeBaseInput({
        openInvoices: [
          {
            invoiceId: "inv-x",
            customerId: "cust-1",
            dueDate: "2026-03-01",
            outstandingPaise: 50_000,
            survivalCurve: sharedCurve,
          },
        ],
        options: { seed, horizonDays: 21, simulations: 20, rho: 0 },
      }),
    );

    const offsets = result.sampledPaymentDayOffsetsByInvoice.get("inv-x");
    expect(offsets).toBeDefined();

    for (let s = 0; s < 20; s++) {
      const zi = deriveSimulationRng(seed, "sim", s, "invoice", "inv-x").standardNormal();
      const u = normalCdf(zi);
      const expectedDay = u >= 0.75 ? 1 : u >= 0.5 ? 5 : u >= 0.25 ? 10 : 15;
      expect(offsets?.[s]).toBe(expectedDay);
    }
  });
});

describe("@dueflow/engine payment sampling & cash accounting", () => {
  it("handles early, on-time, overdue, unsupported horizons, and S(a)=0 without duplicate receipts", () => {
    // asOfDate = 2026-03-10
    // inv-early: due 2026-03-20 (a = -10), curve hits 0 at delayDays = -5 => payDate 2026-03-15 (dayOffset = 5)
    // inv-zero:  due 2026-03-01 (a = 9), curve hits 0 at delayDays = 5 => S(9)=0 => unpaid (-1)
    // inv-flat:  due 2026-03-10 (a = 0), curve plateaus at 0.9999999 => unsupported for almost all u,
    //            let's use plateau 1.0 (empty curve) => always unpaid (-1)
    const result = runCashFlowForecast({
      asOfDate: "2026-03-10",
      openingCashPaise: 100_000,
      cashBufferPaise: 100_000,
      openInvoices: [
        {
          invoiceId: "inv-early",
          customerId: "c1",
          dueDate: "2026-03-20",
          outstandingPaise: 40_000,
          survivalCurve: makeCurve([{ delayDays: -5, survivalProbability: 0 }], "2026-03-10"),
        },
        {
          invoiceId: "inv-zero",
          customerId: "c2",
          dueDate: "2026-03-01",
          outstandingPaise: 30_000,
          survivalCurve: makeCurve([{ delayDays: 5, survivalProbability: 0 }], "2026-03-10"),
        },
        {
          invoiceId: "inv-unpaid",
          customerId: "c3",
          dueDate: "2026-03-10",
          outstandingPaise: 20_000,
          survivalCurve: makeCurve([], "2026-03-10"),
        },
      ],
      expectedInflows: [{ id: "in-1", date: "2026-03-15", amountPaise: 10_000 }],
      expectedOutflows: [{ id: "bill-1", date: "2026-03-12", amountPaise: 60_000 }],
      options: { seed: 1, horizonDays: 7, simulations: 10, rho: 0.5 },
    });

    // Day 2 (2026-03-12): 100_000 - 60_000 = 40_000 (breaches 100_000 buffer; shortfall = 60_000)
    // Day 5 (2026-03-15): 40_000 + 10_000 + 40_000 = 90_000 (inv-early paid once on day 5)
    // Day 7 (2026-03-17): 90_000 (still < 100_000)
    expect(result.sampledPaymentDayOffsetsByInvoice.get("inv-early")?.[0]).toBe(5);
    expect(result.sampledPaymentDayOffsetsByInvoice.get("inv-zero")?.[0]).toBe(-1);
    expect(result.sampledPaymentDayOffsetsByInvoice.get("inv-unpaid")?.[0]).toBe(-1);

    const path = result.dailyBalancePaths[0];
    expect(path?.[0]).toBe(100_000);
    expect(path?.[1]).toBe(40_000);
    expect(path?.[4]).toBe(90_000);
    expect(path?.[6]).toBe(90_000);

    expect(result.lowestBalanceBySimulation[0]).toBe(40_000);
    expect(result.horizonBreachProbability).toBe(1);
    expect(result.expectedShortfallPaise).toBe(60_000);
    expect(result.weeklyForecast[0]).toEqual({
      week: 1,
      date: "2026-03-17",
      dayIndex: 7,
      p10BalancePaise: 90_000,
      p50BalancePaise: 90_000,
      p90BalancePaise: 90_000,
      breachProbability: 1,
    });
  });

  it("computes Type 7 quantile interpolation and rounding consistently", () => {
    // Sorted: [100, 200, 300, 400] (n = 4)
    // p = 0.1 => idx = 0.3 => 100 + 0.3 * 100 = 130
    // p = 0.5 => idx = 1.5 => 200 + 0.5 * 100 = 250
    // p = 0.9 => idx = 2.7 => 300 + 0.7 * 100 = 370
    const values = new Float64Array([100, 200, 300, 400]);
    expect(computeQuantilePaise(values, 0.1)).toBe(130);
    expect(computeQuantilePaise(values, 0.5)).toBe(250);
    expect(computeQuantilePaise(values, 0.9)).toBe(370);

    // Fractional paise rounding: [0, 1] at p = 0.5 => 0.5 => rounds to 1
    expect(computeQuantilePaise(new Float64Array([0, 1]), 0.5)).toBe(1);
  });
});

describe("@dueflow/engine forecast validation & overflow checks", () => {
  it("rejects malformed inputs, out-of-horizon flows, invalid rho/seed/horizon, and overflow", () => {
    const base = makeBaseInput();

    expect(() => runCashFlowForecast({ ...base, asOfDate: "2026-02-30" })).toThrowError(
      EngineValidationError,
    );

    expect(() =>
      runCashFlowForecast({ ...base, options: { ...base.options, rho: 1.1 } }),
    ).toThrowError(EngineValidationError);

    expect(() =>
      runCashFlowForecast({ ...base, options: { ...base.options, rho: -0.01 } }),
    ).toThrowError(EngineValidationError);

    expect(() =>
      runCashFlowForecast({ ...base, options: { ...base.options, seed: 1.5 } }),
    ).toThrowError(EngineValidationError);

    expect(() =>
      runCashFlowForecast({ ...base, options: { ...base.options, horizonDays: 85 } }),
    ).toThrowError(EngineValidationError);

    expect(() =>
      runCashFlowForecast({ ...base, options: { ...base.options, simulations: 0 } }),
    ).toThrowError(EngineValidationError);

    expect(() =>
      runCashFlowForecast({
        ...base,
        expectedInflows: [{ id: "bad-date", date: "2026-03-01", amountPaise: 1000 }],
      }),
    ).toThrowError(EngineValidationError);

    expect(() =>
      runCashFlowForecast({
        ...base,
        expectedOutflows: [{ id: "after-horizon", date: "2026-04-01", amountPaise: 1000 }],
      }),
    ).toThrowError(EngineValidationError);

    expect(() =>
      runCashFlowForecast({
        ...base,
        openingCashPaise: Number.MAX_SAFE_INTEGER,
        expectedInflows: [{ id: "overflow", date: "2026-03-02", amountPaise: 1 }],
        options: { seed: 1, horizonDays: 7, simulations: 1 },
      }),
    ).toThrowError(EngineValidationError);

    expect(() =>
      runCashFlowForecast({
        ...base,
        openInvoices: [
          {
            invoiceId: "bad-delay",
            customerId: "c1",
            dueDate: "2026-03-05",
            outstandingPaise: 10_000,
            survivalCurve: makeCurve([{ delayDays: 2.5, survivalProbability: 0 }]),
          },
        ],
      }),
    ).toThrowError(EngineValidationError);

    expect(() =>
      runCashFlowForecast({
        ...base,
        openInvoices: [
          {
            invoiceId: "future-issue",
            customerId: "c1",
            issueDate: "2026-03-05",
            dueDate: "2026-03-10",
            outstandingPaise: 10_000,
            survivalCurve: makeCurve([{ delayDays: 0, survivalProbability: 0 }]),
          },
        ],
      }),
    ).toThrowError(EngineValidationError);
  });

  it("handles simulations=1, negative balances, and opening cash below buffer", () => {
    const result = runCashFlowForecast({
      asOfDate: "2026-03-01",
      openingCashPaise: 20_000,
      cashBufferPaise: 50_000,
      openInvoices: [],
      expectedOutflows: [{ id: "rent", date: "2026-03-03", amountPaise: 40_000 }],
      options: { seed: 1, horizonDays: 7, simulations: 1, rho: 0.5 },
    });

    // Day 2: 20_000 - 40_000 = -20_000 => shortfall = 50_000 - (-20_000) = 70_000
    expect(result.dailyBalancePaths[0]?.[1]).toBe(-20_000);
    expect(result.lowestBalanceBySimulation[0]).toBe(-20_000);
    expect(result.horizonBreachProbability).toBe(1);
    expect(result.expectedShortfallPaise).toBe(70_000);
    expect(result.weeklyForecast[0]?.p10BalancePaise).toBe(-20_000);
    expect(result.weeklyForecast[0]?.p50BalancePaise).toBe(-20_000);
    expect(result.weeklyForecast[0]?.p90BalancePaise).toBe(-20_000);
  });
});
