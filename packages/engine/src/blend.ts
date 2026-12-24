import { evaluateSurvivalAtDelay } from "./survival";
import {
  EngineValidationError,
  type BlendOptions,
  type BlendedSurvivalCurve,
  type DelayIntervalResult,
  type SurvivalCurve,
  type SurvivalPoint,
} from "./types";

/**
 * Default shrinkage constant k in w = n / (n + k).
 * Tuning assumption (not an empirically proven value).
 */
export const DEFAULT_SHRINK_K = 5;

function resolveShrinkK(raw: number | undefined): number {
  if (raw === undefined) {
    return DEFAULT_SHRINK_K;
  }
  if (typeof raw !== "number" || !Number.isFinite(raw) || raw < 0) {
    throw new EngineValidationError(`shrinkK must be a finite number >= 0, got ${String(raw)}`);
  }
  return raw;
}

/**
 * Blends a customer survival curve with the business-wide survival curve:
 *   S = w * S_customer + (1 - w) * S_business, where w = n / (n + shrinkK).
 * Edge-case conventions:
 *   - If n = 0 (including when shrinkK = 0), w = 0 (falls back to business curve).
 *   - If n > 0 and shrinkK = 0, w = 1 (uses customer curve only).
 * Preserves a valid, non-increasing survival curve across the union of event-time grids.
 */
export function blendSurvivalCurves(
  customerCurve: SurvivalCurve,
  businessCurve: SurvivalCurve,
  options?: BlendOptions,
): BlendedSurvivalCurve {
  if (customerCurve.observationDate !== businessCurve.observationDate) {
    throw new EngineValidationError(
      `Cannot blend curves with different observationDate values ("${customerCurve.observationDate}" vs "${businessCurve.observationDate}")`,
    );
  }
  if (customerCurve.halfLifeDays !== businessCurve.halfLifeDays) {
    throw new EngineValidationError(
      `Cannot blend curves with different halfLifeDays values (${String(customerCurve.halfLifeDays)} vs ${String(businessCurve.halfLifeDays)})`,
    );
  }

  const shrinkK = resolveShrinkK(options?.shrinkK);
  const n = customerCurve.paidInvoiceCount;
  let customerWeight: number;
  if (n <= 0) {
    customerWeight = 0;
  } else if (shrinkK === 0) {
    customerWeight = 1;
  } else {
    customerWeight = n / (n + shrinkK);
  }
  const businessWeight = 1 - customerWeight;

  const gridSet = new Set<number>();
  for (const p of customerCurve.points) {
    gridSet.add(p.delayDays);
  }
  for (const p of businessCurve.points) {
    gridSet.add(p.delayDays);
  }
  const sortedGrid = [...gridSet].sort((a, b) => a - b);

  const points: SurvivalPoint[] = [];
  let prevSurvival = 1;

  for (const delayDays of sortedGrid) {
    const sCust = evaluateSurvivalAtDelay(customerCurve, delayDays);
    const sBiz = evaluateSurvivalAtDelay(businessCurve, delayDays);
    const raw = customerWeight * sCust + businessWeight * sBiz;
    const survivalProbability = Math.max(0, Math.min(prevSurvival, raw));
    prevSurvival = survivalProbability;

    points.push({
      delayDays,
      survivalProbability,
      atRiskWeight: 0,
      eventWeight: 0,
      censoredWeight: 0,
    });
  }

  return {
    curve: {
      points,
      paidInvoiceCount: n,
      totalObservationWeight:
        customerWeight * customerCurve.totalObservationWeight +
        businessWeight * businessCurve.totalObservationWeight,
      observationDate: customerCurve.observationDate,
      halfLifeDays: customerCurve.halfLifeDays,
    },
    customerWeight,
    businessWeight,
    customerPaidInvoiceCount: n,
    shrinkK,
  };
}

/**
 * Evaluates the conditional survival probability P(T > targetDelayDays | T > elapsedDelayDays).
 * Returns 1 for targetDelayDays <= elapsedDelayDays, and 0 if S(elapsedDelayDays) = 0.
 */
export function evaluateConditionalSurvival(
  curve: SurvivalCurve,
  elapsedDelayDays: number,
  targetDelayDays: number,
): number {
  if (!Number.isFinite(elapsedDelayDays) || !Number.isFinite(targetDelayDays)) {
    throw new EngineValidationError("elapsedDelayDays and targetDelayDays must be finite numbers");
  }
  if (targetDelayDays <= elapsedDelayDays) {
    return 1;
  }
  const sElapsed = evaluateSurvivalAtDelay(curve, elapsedDelayDays);
  if (sElapsed <= 0) {
    return 0;
  }
  const sTarget = evaluateSurvivalAtDelay(curve, targetDelayDays);
  return Math.max(0, Math.min(1, sTarget / sElapsed));
}

/**
 * Finds the earliest delay >= elapsedDelayDays where conditional survival drops to or below
 * targetConditionalSurvival. Returns supported: false if S(elapsedDelayDays) = 0 or no
 * future event on the curve reaches the target probability.
 */
export function findFirstSupportedPaymentDelay(
  curve: SurvivalCurve,
  elapsedDelayDays: number,
  targetConditionalSurvival: number,
): DelayIntervalResult {
  if (!Number.isFinite(elapsedDelayDays)) {
    throw new EngineValidationError("elapsedDelayDays must be finite");
  }
  if (
    !Number.isFinite(targetConditionalSurvival) ||
    targetConditionalSurvival < 0 ||
    targetConditionalSurvival >= 1
  ) {
    throw new EngineValidationError(
      `targetConditionalSurvival must be in [0, 1), got ${String(targetConditionalSurvival)}`,
    );
  }

  const sElapsed = evaluateSurvivalAtDelay(curve, elapsedDelayDays);
  if (sElapsed <= 0) {
    return {
      supported: false,
      delayDays: null,
      conditionalSurvivalProbability: null,
    };
  }

  for (const point of curve.points) {
    if (point.delayDays < elapsedDelayDays) {
      continue;
    }
    const condProb = Math.max(0, Math.min(1, point.survivalProbability / sElapsed));
    if (condProb <= targetConditionalSurvival) {
      return {
        supported: true,
        delayDays: point.delayDays,
        conditionalSurvivalProbability: condProb,
      };
    }
  }

  return {
    supported: false,
    delayDays: null,
    conditionalSurvivalProbability: null,
  };
}
