import { describe, expect, it } from "vitest";
import {
  EngineValidationError,
  estimateBusinessSurvivalCurve,
  estimateCustomerSurvivalCurve,
  evaluateSurvivalAtDelay,
  type InvoiceObservationInput,
} from "./index";

describe("@dueflow/engine Kaplan–Meier survival estimator", () => {
  it("computes exact survival probabilities for simple fully paid observations with ties", () => {
    // 4 invoices paid at delays [-2, 5, 5, 10] with equal weights (halfLife = null):
    // t = -2: Y = 4, d = 1 => S(-2) = 1 - 1/4 = 0.75
    // t =  5: Y = 3, d = 2 => S(5)  = 0.75 * (1 - 2/3) = 0.25
    // t = 10: Y = 1, d = 1 => S(10) = 0.25 * (1 - 1/1) = 0
    const observations: InvoiceObservationInput[] = [
      {
        customerId: "c1",
        invoiceId: "inv1",
        issueDate: "2026-01-01",
        dueDate: "2026-01-31",
        amountPaise: 10_000,
        payments: [{ paymentDate: "2026-01-29", amountPaise: 10_000 }],
        outstandingPaise: 0,
      },
      {
        customerId: "c1",
        invoiceId: "inv2",
        issueDate: "2026-01-01",
        dueDate: "2026-01-31",
        amountPaise: 20_000,
        payments: [{ paymentDate: "2026-02-05", amountPaise: 20_000 }],
        outstandingPaise: 0,
      },
      {
        customerId: "c1",
        invoiceId: "inv3",
        issueDate: "2026-01-01",
        dueDate: "2026-01-31",
        amountPaise: 30_000,
        payments: [{ paymentDate: "2026-02-05", amountPaise: 30_000 }],
        outstandingPaise: 0,
      },
      {
        customerId: "c1",
        invoiceId: "inv4",
        issueDate: "2026-01-01",
        dueDate: "2026-01-31",
        amountPaise: 40_000,
        payments: [{ paymentDate: "2026-02-10", amountPaise: 40_000 }],
        outstandingPaise: 0,
      },
    ];

    const curve = estimateBusinessSurvivalCurve(observations, {
      observationDate: "2026-03-01",
      recencyHalfLifeDays: null,
    });

    expect(curve.paidInvoiceCount).toBe(4);
    expect(curve.points).toHaveLength(3);
    expect(curve.points[0]?.delayDays).toBe(-2);
    expect(curve.points[0]?.survivalProbability).toBeCloseTo(0.75, 10);
    expect(curve.points[1]?.delayDays).toBe(5);
    expect(curve.points[1]?.survivalProbability).toBeCloseTo(0.25, 10);
    expect(curve.points[2]?.delayDays).toBe(10);
    expect(curve.points[2]?.survivalProbability).toBeCloseTo(0, 10);

    expect(evaluateSurvivalAtDelay(curve, -3)).toBe(1);
    expect(evaluateSurvivalAtDelay(curve, 0)).toBeCloseTo(0.75, 10);
    expect(evaluateSurvivalAtDelay(curve, 7)).toBeCloseTo(0.25, 10);
    expect(evaluateSurvivalAtDelay(curve, 15)).toBe(0);
  });

  it("handles mixed paid and right-censored unpaid invoices", () => {
    // Observation date: 2026-03-01
    // inv1: due 2026-02-20, paid 2026-02-20 -> event at t = 0
    // inv2: due 2026-02-24, unpaid         -> censored at t = 5
    // inv3: due 2026-02-15, paid 2026-02-25 -> event at t = 10
    // inv4: due 2026-02-14, unpaid         -> censored at t = 15
    // S(0) = 3/4 = 0.75; at t=5 Y drops 3->2; S(10) = 0.75 * (1 - 1/2) = 0.375
    const observations: InvoiceObservationInput[] = [
      {
        customerId: "c1",
        invoiceId: "inv1",
        issueDate: "2026-01-20",
        dueDate: "2026-02-20",
        amountPaise: 10_000,
        payments: [{ paymentDate: "2026-02-20", amountPaise: 10_000 }],
        outstandingPaise: 0,
      },
      {
        customerId: "c1",
        invoiceId: "inv2",
        issueDate: "2026-01-24",
        dueDate: "2026-02-24",
        amountPaise: 10_000,
        payments: [],
        outstandingPaise: 10_000,
      },
      {
        customerId: "c1",
        invoiceId: "inv3",
        issueDate: "2026-01-15",
        dueDate: "2026-02-15",
        amountPaise: 10_000,
        payments: [{ paymentDate: "2026-02-25", amountPaise: 10_000 }],
        outstandingPaise: 0,
      },
      {
        customerId: "c1",
        invoiceId: "inv4",
        issueDate: "2026-01-14",
        dueDate: "2026-02-14",
        amountPaise: 10_000,
        payments: [],
        outstandingPaise: 10_000,
      },
    ];

    const curve = estimateBusinessSurvivalCurve(observations, {
      observationDate: "2026-03-01",
      recencyHalfLifeDays: null,
    });

    expect(curve.paidInvoiceCount).toBe(2);
    expect(curve.points.map((p) => p.delayDays)).toEqual([0, 10]);
    expect(curve.points[0]?.survivalProbability).toBeCloseTo(0.75, 10);
    expect(curve.points[1]?.survivalProbability).toBeCloseTo(0.375, 10);
    expect(evaluateSurvivalAtDelay(curve, 100)).toBeCloseTo(0.375, 10);
  });

  it("applies payment events before removing observations censored at the same delay", () => {
    // Observation date: 2026-03-01
    // inv1: due 2026-02-10, paid 2026-02-15 -> event at t = 5
    // inv2: due 2026-02-24, unpaid         -> censored at t = 5
    // inv3: due 2026-02-01, paid 2026-02-11 -> event at t = 10
    // inv4: due 2026-02-01, paid 2026-02-21 -> event at t = 20
    // At t=5: Y=4, d=1, c=1 => S(5) = 1 - 1/4 = 0.75, then Y becomes 2.
    // At t=10: Y=2, d=1 => S(10) = 0.75 * 0.5 = 0.375.
    const observations: InvoiceObservationInput[] = [
      {
        customerId: "c1",
        invoiceId: "inv1",
        issueDate: "2026-01-10",
        dueDate: "2026-02-10",
        amountPaise: 10_000,
        payments: [{ paymentDate: "2026-02-15", amountPaise: 10_000 }],
        outstandingPaise: 0,
      },
      {
        customerId: "c1",
        invoiceId: "inv2",
        issueDate: "2026-01-24",
        dueDate: "2026-02-24",
        amountPaise: 10_000,
        payments: [],
        outstandingPaise: 10_000,
      },
      {
        customerId: "c1",
        invoiceId: "inv3",
        issueDate: "2026-01-01",
        dueDate: "2026-02-01",
        amountPaise: 10_000,
        payments: [{ paymentDate: "2026-02-11", amountPaise: 10_000 }],
        outstandingPaise: 0,
      },
      {
        customerId: "c1",
        invoiceId: "inv4",
        issueDate: "2026-01-01",
        dueDate: "2026-02-01",
        amountPaise: 10_000,
        payments: [{ paymentDate: "2026-02-21", amountPaise: 10_000 }],
        outstandingPaise: 0,
      },
    ];

    const curve = estimateBusinessSurvivalCurve(observations, {
      observationDate: "2026-03-01",
      recencyHalfLifeDays: null,
    });

    expect(curve.points[0]?.delayDays).toBe(5);
    expect(curve.points[0]?.atRiskWeight).toBeCloseTo(4, 10);
    expect(curve.points[0]?.survivalProbability).toBeCloseTo(0.75, 10);
    expect(curve.points[1]?.delayDays).toBe(10);
    expect(curve.points[1]?.atRiskWeight).toBeCloseTo(2, 10);
    expect(curve.points[1]?.survivalProbability).toBeCloseTo(0.375, 10);
  });

  it("weights partial payments proportionally by amount and censors unpaid balance", () => {
    // inv1: 10,000 paise, 4,000 paid at t=0 (weight 0.4), 6,000 unpaid censored at t=10 (weight 0.6)
    // inv2: 10,000 paise, 10,000 paid at t=15 (weight 1.0)
    // Total weight = 2.0
    // t=0: Y=2.0, d=0.4 => S(0) = 1 - 0.4/2.0 = 0.8
    // t=10: c=0.6 => Y becomes 1.0
    // t=15: Y=1.0, d=1.0 => S(15) = 0
    const observations: InvoiceObservationInput[] = [
      {
        customerId: "c1",
        invoiceId: "inv1",
        issueDate: "2026-01-20",
        dueDate: "2026-02-19",
        amountPaise: 10_000,
        payments: [{ paymentDate: "2026-02-19", amountPaise: 4_000 }],
        outstandingPaise: 6_000,
      },
      {
        customerId: "c1",
        invoiceId: "inv2",
        issueDate: "2026-01-05",
        dueDate: "2026-02-04",
        amountPaise: 10_000,
        payments: [{ paymentDate: "2026-02-19", amountPaise: 10_000 }],
        outstandingPaise: 0,
      },
    ];

    const curve = estimateBusinessSurvivalCurve(observations, {
      observationDate: "2026-03-01",
      recencyHalfLifeDays: null,
    });

    expect(curve.paidInvoiceCount).toBe(2);
    expect(curve.totalObservationWeight).toBeCloseTo(2.0, 10);
    expect(curve.points[0]?.delayDays).toBe(0);
    expect(curve.points[0]?.survivalProbability).toBeCloseTo(0.8, 10);
    expect(curve.points[1]?.delayDays).toBe(15);
    expect(curve.points[1]?.survivalProbability).toBeCloseTo(0, 10);
  });

  it("handles empty observations and all-censored observations explicitly", () => {
    const empty = estimateBusinessSurvivalCurve([], { observationDate: "2026-03-01" });
    expect(empty.points).toEqual([]);
    expect(empty.paidInvoiceCount).toBe(0);
    expect(evaluateSurvivalAtDelay(empty, 30)).toBe(1);

    const allCensored = estimateBusinessSurvivalCurve(
      [
        {
          customerId: "c1",
          invoiceId: "inv1",
          issueDate: "2026-01-01",
          dueDate: "2026-01-31",
          amountPaise: 10_000,
          payments: [],
          outstandingPaise: 10_000,
        },
      ],
      { observationDate: "2026-03-01" },
    );

    expect(allCensored.points).toEqual([]);
    expect(allCensored.paidInvoiceCount).toBe(0);
    expect(evaluateSurvivalAtDelay(allCensored, 50)).toBe(1);
  });

  it("applies deterministic exponential recency weighting relative to observationDate", () => {
    // inv1 issued 180 days before 2026-07-01 (2026-01-02): weight = 0.5, paid at t = 10
    // inv2 issued on 2026-07-01: weight = 1.0, paid at t = 0
    // Total weight = 1.5; S(0) = 1 - 1.0/1.5 = 1/3
    const observations: InvoiceObservationInput[] = [
      {
        customerId: "c1",
        invoiceId: "inv1",
        issueDate: "2026-01-02",
        dueDate: "2026-01-12",
        amountPaise: 10_000,
        payments: [{ paymentDate: "2026-01-22", amountPaise: 10_000 }],
        outstandingPaise: 0,
      },
      {
        customerId: "c1",
        invoiceId: "inv2",
        issueDate: "2026-07-01",
        dueDate: "2026-07-01",
        amountPaise: 10_000,
        payments: [{ paymentDate: "2026-07-01", amountPaise: 10_000 }],
        outstandingPaise: 0,
      },
    ];

    const curve = estimateCustomerSurvivalCurve(observations, "c1", {
      observationDate: "2026-07-01",
      recencyHalfLifeDays: 180,
    });

    expect(curve.totalObservationWeight).toBeCloseTo(1.5, 10);
    expect(curve.points[0]?.delayDays).toBe(0);
    expect(curve.points[0]?.survivalProbability).toBeCloseTo(1 / 3, 10);

    // Changing observationDate shifts weights deterministically (both older, ratio unchanged here,
    // totalObservationWeight decreases by 0.5^(30/180))
    const shifted = estimateCustomerSurvivalCurve(observations, "c1", {
      observationDate: "2026-07-31",
      recencyHalfLifeDays: 180,
    });
    expect(shifted.totalObservationWeight).toBeCloseTo(1.5 * Math.pow(0.5, 30 / 180), 10);
  });

  it("rejects invalid dates, impossible payment dates, over-allocation, and inconsistent balances", () => {
    const validObs: InvoiceObservationInput = {
      customerId: "c1",
      invoiceId: "inv1",
      issueDate: "2026-01-10",
      dueDate: "2026-02-09",
      amountPaise: 10_000,
      payments: [{ paymentDate: "2026-02-01", amountPaise: 10_000 }],
      outstandingPaise: 0,
    };

    expect(() =>
      estimateBusinessSurvivalCurve([{ ...validObs, issueDate: "2026-02-30" }], {
        observationDate: "2026-03-01",
      }),
    ).toThrowError(EngineValidationError);

    expect(() =>
      estimateBusinessSurvivalCurve(
        [{ ...validObs, payments: [{ paymentDate: "2026-01-05", amountPaise: 10_000 }] }],
        { observationDate: "2026-03-01" },
      ),
    ).toThrowError(EngineValidationError);

    expect(() =>
      estimateBusinessSurvivalCurve(
        [{ ...validObs, payments: [{ paymentDate: "2026-03-05", amountPaise: 10_000 }] }],
        { observationDate: "2026-03-01" },
      ),
    ).toThrowError(EngineValidationError);

    expect(() =>
      estimateBusinessSurvivalCurve([{ ...validObs, amountPaise: -100 }], {
        observationDate: "2026-03-01",
      }),
    ).toThrowError(EngineValidationError);

    expect(() =>
      estimateBusinessSurvivalCurve(
        [
          {
            ...validObs,
            payments: [{ paymentDate: "2026-02-01", amountPaise: 12_000 }],
            outstandingPaise: 0,
          },
        ],
        { observationDate: "2026-03-01" },
      ),
    ).toThrowError(EngineValidationError);

    expect(() =>
      estimateBusinessSurvivalCurve(
        [
          {
            ...validObs,
            payments: [{ paymentDate: "2026-02-01", amountPaise: 4_000 }],
            outstandingPaise: 5_000,
          },
        ],
        { observationDate: "2026-03-01" },
      ),
    ).toThrowError(EngineValidationError);

    expect(() =>
      estimateBusinessSurvivalCurve([validObs, { ...validObs }], {
        observationDate: "2026-03-01",
      }),
    ).toThrowError(EngineValidationError);

    expect(() =>
      estimateBusinessSurvivalCurve([{ ...validObs, customerId: "   " }], {
        observationDate: "2026-03-01",
      }),
    ).toThrowError(EngineValidationError);

    expect(() =>
      estimateBusinessSurvivalCurve([{ ...validObs, invoiceId: "" }], {
        observationDate: "2026-03-01",
      }),
    ).toThrowError(EngineValidationError);

    expect(() =>
      estimateBusinessSurvivalCurve(
        [{ ...validObs, amountPaise: 0, payments: [], outstandingPaise: 0 }],
        { observationDate: "2026-03-01" },
      ),
    ).toThrowError(EngineValidationError);

    expect(() =>
      estimateBusinessSurvivalCurve(
        [
          {
            ...validObs,
            payments: [{ paymentDate: "2026-02-01", amountPaise: 0 }],
            outstandingPaise: 10_000,
          },
        ],
        { observationDate: "2026-03-01" },
      ),
    ).toThrowError(EngineValidationError);

    for (const badHalfLife of [0, -10, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() =>
        estimateBusinessSurvivalCurve([validObs], {
          observationDate: "2026-03-01",
          recencyHalfLifeDays: badHalfLife,
        }),
      ).toThrowError(EngineValidationError);
    }

    expect(() =>
      estimateBusinessSurvivalCurve(null as unknown as InvoiceObservationInput[], {
        observationDate: "2026-03-01",
      }),
    ).toThrowError(EngineValidationError);

    expect(() =>
      estimateBusinessSurvivalCurve([validObs], null as unknown as { observationDate: string }),
    ).toThrowError(EngineValidationError);
  });

  it("handles multiple partial payments on a single invoice (30% at t=0, 40% at t=10, 30% censored at t=20)", () => {
    // Total weight = 1.0 (halfLife = null)
    // t = 0:  Y = 1.0, d = 0.3 => S(0)  = 1 - 0.3/1.0 = 0.7
    // t = 10: Y = 0.7, d = 0.4 => S(10) = 0.7 * (1 - 0.4/0.7) = 0.3
    // t = 20: censored c = 0.3 => Y becomes 0, S(20) remains 0.3
    const observations: InvoiceObservationInput[] = [
      {
        customerId: "c1",
        invoiceId: "inv_partial_multi",
        issueDate: "2026-01-10",
        dueDate: "2026-02-09",
        amountPaise: 10_000,
        payments: [
          { paymentDate: "2026-02-09", amountPaise: 3_000 },
          { paymentDate: "2026-02-19", amountPaise: 4_000 },
        ],
        outstandingPaise: 3_000,
      },
    ];

    const curve = estimateBusinessSurvivalCurve(observations, {
      observationDate: "2026-03-01",
      recencyHalfLifeDays: null,
    });

    expect(curve.paidInvoiceCount).toBe(1);
    expect(curve.totalObservationWeight).toBeCloseTo(1.0, 10);
    expect(curve.points.map((p) => p.delayDays)).toEqual([0, 10]);
    expect(curve.points[0]?.survivalProbability).toBeCloseTo(0.7, 10);
    expect(curve.points[1]?.survivalProbability).toBeCloseTo(0.3, 10);
    expect(evaluateSurvivalAtDelay(curve, 20)).toBeCloseTo(0.3, 10);
  });

  it("handles single fully paid invoice and single completely unpaid invoice", () => {
    const paidCurve = estimateBusinessSurvivalCurve(
      [
        {
          customerId: "c1",
          invoiceId: "inv_single_paid",
          issueDate: "2026-01-01",
          dueDate: "2026-01-31",
          amountPaise: 10_000,
          payments: [{ paymentDate: "2026-02-05", amountPaise: 10_000 }],
          outstandingPaise: 0,
        },
      ],
      { observationDate: "2026-03-01", recencyHalfLifeDays: null },
    );

    expect(paidCurve.paidInvoiceCount).toBe(1);
    expect(paidCurve.points).toHaveLength(1);
    expect(paidCurve.points[0]?.delayDays).toBe(5);
    expect(paidCurve.points[0]?.survivalProbability).toBe(0);
    expect(evaluateSurvivalAtDelay(paidCurve, 4)).toBe(1);
    expect(evaluateSurvivalAtDelay(paidCurve, 5)).toBe(0);

    const unpaidCurve = estimateBusinessSurvivalCurve(
      [
        {
          customerId: "c1",
          invoiceId: "inv_single_unpaid",
          issueDate: "2026-01-01",
          dueDate: "2026-01-31",
          amountPaise: 10_000,
          payments: [],
          outstandingPaise: 10_000,
        },
      ],
      { observationDate: "2026-03-01", recencyHalfLifeDays: null },
    );

    expect(unpaidCurve.paidInvoiceCount).toBe(0);
    expect(unpaidCurve.points).toEqual([]);
    expect(evaluateSurvivalAtDelay(unpaidCurve, 100)).toBe(1);
  });
});
