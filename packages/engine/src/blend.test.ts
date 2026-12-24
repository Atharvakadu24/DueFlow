import { describe, expect, it } from "vitest";
import {
  EngineValidationError,
  blendSurvivalCurves,
  evaluateConditionalSurvival,
  evaluateSurvivalAtDelay,
  findFirstSupportedPaymentDelay,
  type SurvivalCurve,
} from "./index";

function makeCurve(
  points: ReadonlyArray<{ readonly delayDays: number; readonly survivalProbability: number }>,
  paidInvoiceCount: number,
): SurvivalCurve {
  return {
    points: points.map((p) => ({
      delayDays: p.delayDays,
      survivalProbability: p.survivalProbability,
      atRiskWeight: 1,
      eventWeight: 0,
      censoredWeight: 0,
    })),
    paidInvoiceCount,
    totalObservationWeight: paidInvoiceCount,
    observationDate: "2026-06-30",
    halfLifeDays: 180,
  };
}

describe("@dueflow/engine customer/business blending", () => {
  it("falls back to the business curve when the customer has no paid history", () => {
    const customer = makeCurve([], 0);
    const business = makeCurve(
      [
        { delayDays: 0, survivalProbability: 0.6 },
        { delayDays: 15, survivalProbability: 0.2 },
      ],
      30,
    );

    const blended = blendSurvivalCurves(customer, business, { shrinkK: 5 });
    expect(blended.customerWeight).toBe(0);
    expect(blended.businessWeight).toBe(1);
    expect(evaluateSurvivalAtDelay(blended.curve, 0)).toBeCloseTo(0.6, 10);
    expect(evaluateSurvivalAtDelay(blended.curve, 15)).toBeCloseTo(0.2, 10);
  });

  it("computes exact shrinkage blend with shrinkK = 5 across different event-time grids", () => {
    // n = 5, shrinkK = 5 => w = 5 / (5 + 5) = 0.5
    // Grid union: [0, 5, 10, 20]
    // t=0:  0.5 * 0.4 + 0.5 * 1.0 = 0.7
    // t=5:  0.5 * 0.4 + 0.5 * 0.8 = 0.6
    // t=10: 0.5 * 0.0 + 0.5 * 0.8 = 0.4
    // t=20: 0.5 * 0.0 + 0.5 * 0.2 = 0.1
    const customer = makeCurve(
      [
        { delayDays: 0, survivalProbability: 0.4 },
        { delayDays: 10, survivalProbability: 0.0 },
      ],
      5,
    );
    const business = makeCurve(
      [
        { delayDays: 5, survivalProbability: 0.8 },
        { delayDays: 20, survivalProbability: 0.2 },
      ],
      40,
    );

    const blended = blendSurvivalCurves(customer, business, { shrinkK: 5 });
    expect(blended.customerWeight).toBeCloseTo(0.5, 10);
    expect(blended.businessWeight).toBeCloseTo(0.5, 10);
    expect(blended.curve.points.map((p) => p.delayDays)).toEqual([0, 5, 10, 20]);
    expect(evaluateSurvivalAtDelay(blended.curve, 0)).toBeCloseTo(0.7, 10);
    expect(evaluateSurvivalAtDelay(blended.curve, 5)).toBeCloseTo(0.6, 10);
    expect(evaluateSurvivalAtDelay(blended.curve, 10)).toBeCloseTo(0.4, 10);
    expect(evaluateSurvivalAtDelay(blended.curve, 20)).toBeCloseTo(0.1, 10);
  });

  it("converges toward the customer curve as customer history grows", () => {
    // n = 95, shrinkK = 5 => w = 0.95
    const customer = makeCurve([{ delayDays: 0, survivalProbability: 0.1 }], 95);
    const business = makeCurve([{ delayDays: 0, survivalProbability: 0.9 }], 100);

    const blended = blendSurvivalCurves(customer, business, { shrinkK: 5 });
    expect(blended.customerWeight).toBeCloseTo(0.95, 10);
    expect(evaluateSurvivalAtDelay(blended.curve, 0)).toBeCloseTo(0.95 * 0.1 + 0.05 * 0.9, 10);
  });

  it("rejects mismatched observationDate or halfLifeDays, invalid shrinkK, and defines shrinkK=0 with n=0", () => {
    const customer = makeCurve([{ delayDays: 0, survivalProbability: 0.5 }], 0);
    const business = makeCurve([{ delayDays: 0, survivalProbability: 0.8 }], 10);

    expect(() =>
      blendSurvivalCurves({ ...customer, observationDate: "2026-07-01" }, business, { shrinkK: 5 }),
    ).toThrowError(EngineValidationError);

    expect(() =>
      blendSurvivalCurves({ ...customer, halfLifeDays: 90 }, business, { shrinkK: 5 }),
    ).toThrowError(EngineValidationError);

    for (const badShrinkK of [-1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => blendSurvivalCurves(customer, business, { shrinkK: badShrinkK })).toThrowError(
        EngineValidationError,
      );
    }

    // With n = 0 and shrinkK = 0, falls back to business curve (w = 0, no NaN)
    const zeroHistoryZeroShrink = blendSurvivalCurves(customer, business, { shrinkK: 0 });
    expect(zeroHistoryZeroShrink.customerWeight).toBe(0);
    expect(zeroHistoryZeroShrink.businessWeight).toBe(1);
    expect(Number.isNaN(zeroHistoryZeroShrink.customerWeight)).toBe(false);
    expect(evaluateSurvivalAtDelay(zeroHistoryZeroShrink.curve, 0)).toBeCloseTo(0.8, 10);

    // With n > 0 and shrinkK = 0, uses customer curve exclusively (w = 1)
    const positiveHistoryZeroShrink = blendSurvivalCurves(
      makeCurve([{ delayDays: 0, survivalProbability: 0.5 }], 3),
      business,
      { shrinkK: 0 },
    );
    expect(positiveHistoryZeroShrink.customerWeight).toBe(1);
    expect(positiveHistoryZeroShrink.businessWeight).toBe(0);
    expect(evaluateSurvivalAtDelay(positiveHistoryZeroShrink.curve, 0)).toBeCloseTo(0.5, 10);

    // Normal formula: n > 0 and shrinkK > 0 (n = 3, shrinkK = 3 => w = 0.5)
    const normalShrink = blendSurvivalCurves(
      makeCurve([{ delayDays: 0, survivalProbability: 0.2 }], 3),
      business,
      { shrinkK: 3 },
    );
    expect(normalShrink.customerWeight).toBeCloseTo(0.5, 10);
    expect(normalShrink.businessWeight).toBeCloseTo(0.5, 10);
    expect(evaluateSurvivalAtDelay(normalShrink.curve, 0)).toBeCloseTo(0.5, 10);
  });
});

describe("@dueflow/engine conditional survival & delay interval", () => {
  const curve = makeCurve(
    [
      { delayDays: 0, survivalProbability: 0.8 },
      { delayDays: 10, survivalProbability: 0.4 },
      { delayDays: 20, survivalProbability: 0.2 },
    ],
    10,
  );

  it("computes conditional survival for invoices not yet due and overdue", () => {
    // Not yet due: elapsedDelayDays = -5 => S(-5) = 1.0
    expect(evaluateConditionalSurvival(curve, -5, 10)).toBeCloseTo(0.4, 10);
    expect(evaluateConditionalSurvival(curve, -5, -10)).toBe(1);

    // Overdue: elapsedDelayDays = 5 => S(5) = 0.8
    // P(T > 10 | T > 5) = 0.4 / 0.8 = 0.5
    // P(T > 20 | T > 5) = 0.2 / 0.8 = 0.25
    expect(evaluateConditionalSurvival(curve, 5, 10)).toBeCloseTo(0.5, 10);
    expect(evaluateConditionalSurvival(curve, 5, 20)).toBeCloseTo(0.25, 10);
    expect(evaluateConditionalSurvival(curve, 5, 0)).toBe(1);
  });

  it("never returns a past payment delay and handles unsupported horizons or S(a)=0", () => {
    // Conditioned on elapsedDelayDays = 5, target <= 0.5 first hits at delayDays = 10 (not 0)
    const hit = findFirstSupportedPaymentDelay(curve, 5, 0.5);
    expect(hit).toEqual({
      supported: true,
      delayDays: 10,
      conditionalSurvivalProbability: 0.5,
    });

    // Curve plateaus at S(20) = 0.2; conditioned on a=5 (S(5)=0.8), min condProb = 0.25 > 0.1
    const unsupported = findFirstSupportedPaymentDelay(curve, 5, 0.1);
    expect(unsupported).toEqual({
      supported: false,
      delayDays: null,
      conditionalSurvivalProbability: null,
    });

    // S(a) = 0 case
    const zeroCurve = makeCurve([{ delayDays: 10, survivalProbability: 0 }], 5);
    expect(evaluateConditionalSurvival(zeroCurve, 10, 20)).toBe(0);
    expect(findFirstSupportedPaymentDelay(zeroCurve, 10, 0.5)).toEqual({
      supported: false,
      delayDays: null,
      conditionalSurvivalProbability: null,
    });
  });

  it("skips the current exact event time in findFirstSupportedPaymentDelay and returns the next eligible delay", () => {
    // Curve: S(0) = 0.8, S(5) = 0.5, S(10) = 0.25
    // At elapsedDelayDays = 5: S(5) = 0.5.
    // At t = 5, conditional survival P(T > 5 | T > 5) = 0.5 / 0.5 = 1.0 > 0.6 (must not return t=5).
    // Next eligible event is t = 10, where P(T > 10 | T > 5) = 0.25 / 0.5 = 0.5 <= 0.6.
    const stepCurve = makeCurve(
      [
        { delayDays: 0, survivalProbability: 0.8 },
        { delayDays: 5, survivalProbability: 0.5 },
        { delayDays: 10, survivalProbability: 0.25 },
      ],
      10,
    );

    const result = findFirstSupportedPaymentDelay(stepCurve, 5, 0.6);
    expect(result).toEqual({
      supported: true,
      delayDays: 10,
      conditionalSurvivalProbability: 0.5,
    });
  });
});
