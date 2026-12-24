import { parseIsoDateToDayNumber } from "./dates";
import {
  EngineValidationError,
  type InvoiceObservationInput,
  type SurvivalCurve,
  type SurvivalEstimationOptions,
  type SurvivalPoint,
} from "./types";

/**
 * Default exponential recency half-life in days.
 * Tuning assumption (not an empirically proven value).
 */
export const DEFAULT_RECENCY_HALF_LIFE_DAYS = 180;

interface ValidatedObservation {
  readonly customerId: string;
  readonly invoiceId: string;
  readonly issueDay: number;
  readonly dueDay: number;
  readonly amountPaise: number;
  readonly outstandingPaise: number;
  readonly payments: ReadonlyArray<{ readonly paymentDay: number; readonly amountPaise: number }>;
}

function assertPositiveSafeInt(value: unknown, fieldName: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value <= 0) {
    throw new EngineValidationError(
      `${fieldName} must be a positive safe integer, got ${String(value)}`,
    );
  }
  return value;
}

function assertNonNegativeSafeInt(value: unknown, fieldName: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    throw new EngineValidationError(
      `${fieldName} must be a non-negative safe integer, got ${String(value)}`,
    );
  }
  return value;
}

function resolveHalfLife(raw: number | null | undefined): number | null {
  if (raw === undefined) {
    return DEFAULT_RECENCY_HALF_LIFE_DAYS;
  }
  if (raw === null) {
    return null;
  }
  if (typeof raw !== "number" || !Number.isFinite(raw) || raw <= 0) {
    throw new EngineValidationError(
      `recencyHalfLifeDays must be a positive finite number or null, got ${String(raw)}`,
    );
  }
  return raw;
}

/**
 * Computes exponential recency weight: 0.5 ^ (ageDays / halfLifeDays).
 * Uses observationDate as the deterministic reference date.
 */
export function computeRecencyWeight(
  issueDay: number,
  observationDay: number,
  halfLifeDays: number | null,
): number {
  if (halfLifeDays === null) {
    return 1;
  }
  const ageDays = Math.max(0, observationDay - issueDay);
  return Math.pow(0.5, ageDays / halfLifeDays);
}

function validateObservations(
  observations: readonly InvoiceObservationInput[],
  observationDay: number,
): ValidatedObservation[] {
  const seenInvoiceIds = new Set<string>();
  const validated: ValidatedObservation[] = [];

  for (let i = 0; i < observations.length; i++) {
    const obs = observations[i];
    if (!obs || typeof obs !== "object") {
      throw new EngineValidationError(`observations[${i}] must be an object`);
    }
    if (typeof obs.customerId !== "string" || obs.customerId.trim().length === 0) {
      throw new EngineValidationError(`observations[${i}].customerId must be a non-empty string`);
    }
    if (typeof obs.invoiceId !== "string" || obs.invoiceId.trim().length === 0) {
      throw new EngineValidationError(`observations[${i}].invoiceId must be a non-empty string`);
    }
    if (seenInvoiceIds.has(obs.invoiceId)) {
      throw new EngineValidationError(`Duplicate invoiceId "${obs.invoiceId}" in observations`);
    }
    seenInvoiceIds.add(obs.invoiceId);

    const issueDay = parseIsoDateToDayNumber(obs.issueDate, `observations[${i}].issueDate`);
    const dueDay = parseIsoDateToDayNumber(obs.dueDate, `observations[${i}].dueDate`);
    if (issueDay > dueDay) {
      throw new EngineValidationError(
        `Invoice "${obs.invoiceId}": issueDate (${obs.issueDate}) must be <= dueDate (${obs.dueDate})`,
      );
    }
    if (issueDay > observationDay) {
      throw new EngineValidationError(
        `Invoice "${obs.invoiceId}": issueDate (${obs.issueDate}) exceeds observationDate`,
      );
    }

    const amountPaise = assertPositiveSafeInt(obs.amountPaise, `observations[${i}].amountPaise`);
    const outstandingPaise = assertNonNegativeSafeInt(
      obs.outstandingPaise,
      `observations[${i}].outstandingPaise`,
    );

    if (!Array.isArray(obs.payments)) {
      throw new EngineValidationError(`observations[${i}].payments must be an array`);
    }

    let totalPaidPaise = 0;
    const validatedPayments: Array<{ paymentDay: number; amountPaise: number }> = [];
    for (let p = 0; p < obs.payments.length; p++) {
      const payment = obs.payments[p];
      if (!payment || typeof payment !== "object") {
        throw new EngineValidationError(`observations[${i}].payments[${p}] must be an object`);
      }
      const paymentDay = parseIsoDateToDayNumber(
        payment.paymentDate,
        `observations[${i}].payments[${p}].paymentDate`,
      );
      if (paymentDay < issueDay) {
        throw new EngineValidationError(
          `Invoice "${obs.invoiceId}": paymentDate (${payment.paymentDate}) is before issueDate (${obs.issueDate})`,
        );
      }
      if (paymentDay > observationDay) {
        throw new EngineValidationError(
          `Invoice "${obs.invoiceId}": paymentDate (${payment.paymentDate}) exceeds observationDate`,
        );
      }
      const payAmount = assertPositiveSafeInt(
        payment.amountPaise,
        `observations[${i}].payments[${p}].amountPaise`,
      );
      totalPaidPaise += payAmount;
      validatedPayments.push({ paymentDay, amountPaise: payAmount });
    }

    if (totalPaidPaise > amountPaise) {
      throw new EngineValidationError(
        `Invoice "${obs.invoiceId}": total paid (${totalPaidPaise}) exceeds amountPaise (${amountPaise})`,
      );
    }
    if (totalPaidPaise + outstandingPaise !== amountPaise) {
      throw new EngineValidationError(
        `Invoice "${obs.invoiceId}": total paid (${totalPaidPaise}) + outstandingPaise (${outstandingPaise}) !== amountPaise (${amountPaise})`,
      );
    }

    validated.push({
      customerId: obs.customerId,
      invoiceId: obs.invoiceId,
      issueDay,
      dueDay,
      amountPaise,
      outstandingPaise,
      payments: validatedPayments,
    });
  }

  return validated;
}

function estimateFromValidated(
  observations: readonly ValidatedObservation[],
  observationDay: number,
  options: SurvivalEstimationOptions,
  halfLifeDays: number | null,
): SurvivalCurve {
  const buckets = new Map<number, { eventWeight: number; censoredWeight: number }>();
  let totalObservationWeight = 0;
  let paidInvoiceCount = 0;

  for (const obs of observations) {
    const recencyWeight = computeRecencyWeight(obs.issueDay, observationDay, halfLifeDays);
    if (obs.payments.length > 0) {
      paidInvoiceCount += 1;
    }

    for (const payment of obs.payments) {
      const delayDays = payment.paymentDay - obs.dueDay;
      const weight = recencyWeight * (payment.amountPaise / obs.amountPaise);
      totalObservationWeight += weight;

      const bucket = buckets.get(delayDays);
      if (bucket) {
        bucket.eventWeight += weight;
      } else {
        buckets.set(delayDays, { eventWeight: weight, censoredWeight: 0 });
      }
    }

    if (obs.outstandingPaise > 0) {
      const censorDelayDays = observationDay - obs.dueDay;
      const weight = recencyWeight * (obs.outstandingPaise / obs.amountPaise);
      totalObservationWeight += weight;

      const bucket = buckets.get(censorDelayDays);
      if (bucket) {
        bucket.censoredWeight += weight;
      } else {
        buckets.set(censorDelayDays, { eventWeight: 0, censoredWeight: weight });
      }
    }
  }

  const sortedDelays = [...buckets.keys()].sort((a, b) => a - b);
  const points: SurvivalPoint[] = [];

  let atRiskWeight = totalObservationWeight;
  let survivalProbability = 1;

  for (const delayDays of sortedDelays) {
    const bucket = buckets.get(delayDays);
    if (!bucket) {
      continue;
    }
    const { eventWeight, censoredWeight } = bucket;

    // Apply payment events before removing observations censored at the same delay.
    if (eventWeight > 0 && atRiskWeight > 0) {
      const hazard = Math.min(1, eventWeight / atRiskWeight);
      const nextSurvival = Math.max(
        0,
        Math.min(survivalProbability, survivalProbability * (1 - hazard)),
      );
      survivalProbability = nextSurvival;

      points.push({
        delayDays,
        survivalProbability,
        atRiskWeight,
        eventWeight,
        censoredWeight,
      });
    }

    atRiskWeight = Math.max(0, atRiskWeight - eventWeight - censoredWeight);
  }

  return {
    points,
    paidInvoiceCount,
    totalObservationWeight,
    observationDate: options.observationDate,
    halfLifeDays,
  };
}

function validateEstimationInputs(
  observations: readonly InvoiceObservationInput[],
  options: SurvivalEstimationOptions,
): { observationDay: number; halfLifeDays: number | null } {
  if (!Array.isArray(observations)) {
    throw new EngineValidationError("observations must be an array");
  }
  if (options === null || typeof options !== "object" || Array.isArray(options)) {
    throw new EngineValidationError("options must be a non-null object");
  }
  if (typeof options.observationDate !== "string") {
    throw new EngineValidationError(
      `observationDate must be a YYYY-MM-DD string, got ${String(options.observationDate)}`,
    );
  }
  const observationDay = parseIsoDateToDayNumber(options.observationDate, "observationDate");
  const halfLifeDays = resolveHalfLife(options.recencyHalfLifeDays);
  return { observationDay, halfLifeDays };
}

/**
 * Estimates a business-wide weighted Kaplan–Meier survival curve across all observations.
 */
export function estimateBusinessSurvivalCurve(
  observations: readonly InvoiceObservationInput[],
  options: SurvivalEstimationOptions,
): SurvivalCurve {
  const { observationDay, halfLifeDays } = validateEstimationInputs(observations, options);
  const validated = validateObservations(observations, observationDay);

  return estimateFromValidated(validated, observationDay, options, halfLifeDays);
}

/**
 * Estimates a customer-specific weighted Kaplan–Meier survival curve.
 * Validates all provided observations, then filters to the requested customerId.
 */
export function estimateCustomerSurvivalCurve(
  observations: readonly InvoiceObservationInput[],
  customerId: string,
  options: SurvivalEstimationOptions,
): SurvivalCurve {
  if (typeof customerId !== "string" || customerId.trim().length === 0) {
    throw new EngineValidationError("customerId must be a non-empty string");
  }
  const { observationDay, halfLifeDays } = validateEstimationInputs(observations, options);
  const validated = validateObservations(observations, observationDay);
  const customerObservations = validated.filter((obs) => obs.customerId === customerId);

  return estimateFromValidated(customerObservations, observationDay, options, halfLifeDays);
}

/**
 * Evaluates S(delayDays) = P(T > delayDays) for a right-continuous step survival curve.
 * Returns 1 before the first observed payment event.
 */
export function evaluateSurvivalAtDelay(curve: SurvivalCurve, delayDays: number): number {
  if (!Number.isFinite(delayDays)) {
    throw new EngineValidationError(`delayDays must be finite, got ${String(delayDays)}`);
  }
  const points = curve.points;
  if (points.length === 0) {
    return 1;
  }
  const first = points[0];
  if (!first || delayDays < first.delayDays) {
    return 1;
  }

  let low = 0;
  let high = points.length - 1;
  let resultIndex = 0;

  while (low <= high) {
    const mid = (low + high) >> 1;
    const midPoint = points[mid];
    if (!midPoint) {
      break;
    }
    if (midPoint.delayDays <= delayDays) {
      resultIndex = mid;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }

  return points[resultIndex]?.survivalProbability ?? 1;
}
