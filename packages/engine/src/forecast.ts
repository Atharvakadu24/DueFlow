import { findFirstSupportedPaymentDelay } from "./blend";
import { dayNumberToIsoDate, parseIsoDateToDayNumber } from "./dates";
import { deriveSimulationRng, normalCdf } from "./random";
import {
  EngineValidationError,
  type CashFlowForecastInput,
  type CashFlowForecastResult,
  type OpenInvoiceInput,
  type ScheduledCashFlowInput,
  type SurvivalCurve,
  type WeeklyForecastPoint,
} from "./types";

/** Default forecast horizon: 8 weeks (56 days). Tuning assumption. */
export const DEFAULT_HORIZON_DAYS = 56;

/** Maximum supported forecast horizon: 12 weeks (84 days). */
export const MAX_HORIZON_DAYS = 84;

/** Default Monte Carlo simulation count. Tuning assumption. */
export const DEFAULT_SIMULATIONS = 5000;

/** Default customer-level correlation rho. Tuning assumption. */
export const DEFAULT_RHO = 0.5;

interface ValidatedInvoice {
  readonly invoiceId: string;
  readonly customerId: string;
  readonly dueDay: number;
  readonly outstandingPaise: number;
  readonly survivalCurve: SurvivalCurve;
}

function assertNonNegativeSafeInt(value: unknown, fieldName: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    throw new EngineValidationError(
      `${fieldName} must be a non-negative safe integer, got ${String(value)}`,
    );
  }
  return value;
}

function assertPositiveSafeInt(value: unknown, fieldName: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value <= 0) {
    throw new EngineValidationError(
      `${fieldName} must be a positive safe integer, got ${String(value)}`,
    );
  }
  return value;
}

function validateSurvivalCurveStructure(curve: SurvivalCurve, invoiceId: string): void {
  if (curve === null || typeof curve !== "object" || !Array.isArray(curve.points)) {
    throw new EngineValidationError(`Invoice "${invoiceId}": survivalCurve is invalid`);
  }
  let prevDelay = Number.NEGATIVE_INFINITY;
  let prevProb = 1;
  for (let i = 0; i < curve.points.length; i++) {
    const pt = curve.points[i];
    if (!pt || !Number.isSafeInteger(pt.delayDays) || !Number.isFinite(pt.survivalProbability)) {
      throw new EngineValidationError(
        `Invoice "${invoiceId}": survivalCurve.points[${i}] must have integer delayDays and finite probability`,
      );
    }
    if (pt.delayDays <= prevDelay) {
      throw new EngineValidationError(
        `Invoice "${invoiceId}": survivalCurve.points must have strictly ascending delayDays`,
      );
    }
    if (
      pt.survivalProbability < 0 ||
      pt.survivalProbability > 1 ||
      pt.survivalProbability > prevProb
    ) {
      throw new EngineValidationError(
        `Invoice "${invoiceId}": survivalCurve.points[${i}] probability (${pt.survivalProbability}) violates [0, 1] or monotonicity`,
      );
    }
    prevDelay = pt.delayDays;
    prevProb = pt.survivalProbability;
  }
}

function validateScheduledFlows(
  flows: readonly ScheduledCashFlowInput[] | undefined,
  label: string,
  asOfDay: number,
  maxDay: number,
  seenFlowIds: Set<string>,
  dailyNet: Float64Array,
  sign: 1 | -1,
): void {
  if (flows === undefined) {
    return;
  }
  if (!Array.isArray(flows)) {
    throw new EngineValidationError(`${label} must be an array`);
  }
  for (let i = 0; i < flows.length; i++) {
    const flow = flows[i];
    if (!flow || typeof flow !== "object") {
      throw new EngineValidationError(`${label}[${i}] must be an object`);
    }
    if (typeof flow.id !== "string" || flow.id.trim().length === 0) {
      throw new EngineValidationError(`${label}[${i}].id must be a non-empty string`);
    }
    if (seenFlowIds.has(flow.id)) {
      throw new EngineValidationError(`Duplicate scheduled cash flow id "${flow.id}"`);
    }
    seenFlowIds.add(flow.id);

    const flowDay = parseIsoDateToDayNumber(flow.date, `${label}[${i}].date`);
    if (flowDay <= asOfDay || flowDay > maxDay) {
      throw new EngineValidationError(
        `${label}[${i}].date (${flow.date}) must be strictly after asOfDate and within horizon`,
      );
    }
    const amountPaise = assertPositiveSafeInt(flow.amountPaise, `${label}[${i}].amountPaise`);
    const dayIdx = flowDay - asOfDay - 1;
    const updated = (dailyNet[dayIdx] ?? 0) + sign * amountPaise;
    if (!Number.isSafeInteger(updated)) {
      throw new EngineValidationError(`Scheduled cash flow overflow on ${flow.date}`);
    }
    dailyNet[dayIdx] = updated;
  }
}

/**
 * Computes a quantile using Type 7 linear interpolation:
 *   idx = p * (n - 1), value = v[lo] + (idx - lo) * (v[hi] - v[lo])
 * Rounds the interpolated result to the nearest integer paise via Math.round.
 */
export function computeQuantilePaise(sortedValues: Float64Array, probability: number): number {
  const n = sortedValues.length;
  if (n === 0) {
    throw new EngineValidationError("Cannot compute quantile of empty array");
  }
  if (n === 1) {
    return sortedValues[0] ?? 0;
  }
  const index = probability * (n - 1);
  const lo = Math.floor(index);
  const hi = Math.ceil(index);
  const loVal = sortedValues[lo] ?? 0;
  const hiVal = sortedValues[hi] ?? 0;
  const frac = index - lo;
  return Math.round(loVal * (1 - frac) + hiVal * frac);
}

function validateAndPrepareInvoices(
  openInvoices: readonly OpenInvoiceInput[],
  asOfDate: string,
  asOfDay: number,
): ValidatedInvoice[] {
  if (!Array.isArray(openInvoices)) {
    throw new EngineValidationError("openInvoices must be an array");
  }
  const seenInvoiceIds = new Set<string>();
  const prepared: ValidatedInvoice[] = [];

  for (let i = 0; i < openInvoices.length; i++) {
    const inv = openInvoices[i];
    if (!inv || typeof inv !== "object") {
      throw new EngineValidationError(`openInvoices[${i}] must be an object`);
    }
    if (typeof inv.invoiceId !== "string" || inv.invoiceId.trim().length === 0) {
      throw new EngineValidationError(`openInvoices[${i}].invoiceId must be a non-empty string`);
    }
    if (seenInvoiceIds.has(inv.invoiceId)) {
      throw new EngineValidationError(`Duplicate open invoiceId "${inv.invoiceId}"`);
    }
    seenInvoiceIds.add(inv.invoiceId);

    if (typeof inv.customerId !== "string" || inv.customerId.trim().length === 0) {
      throw new EngineValidationError(`openInvoices[${i}].customerId must be a non-empty string`);
    }

    const dueDay = parseIsoDateToDayNumber(inv.dueDate, `openInvoices[${i}].dueDate`);
    if (inv.issueDate !== undefined) {
      const issueDay = parseIsoDateToDayNumber(inv.issueDate, `openInvoices[${i}].issueDate`);
      if (issueDay > asOfDay) {
        throw new EngineValidationError(
          `Open invoice "${inv.invoiceId}" issueDate (${inv.issueDate}) cannot be after asOfDate (${asOfDate})`,
        );
      }
      if (issueDay > dueDay) {
        throw new EngineValidationError(
          `Open invoice "${inv.invoiceId}" issueDate (${inv.issueDate}) cannot be after dueDate (${inv.dueDate})`,
        );
      }
    }

    const outstandingPaise = assertPositiveSafeInt(
      inv.outstandingPaise,
      `openInvoices[${i}].outstandingPaise`,
    );
    validateSurvivalCurveStructure(inv.survivalCurve, inv.invoiceId);
    if (inv.survivalCurve.observationDate !== asOfDate) {
      throw new EngineValidationError(
        `Open invoice "${inv.invoiceId}" survivalCurve.observationDate (${inv.survivalCurve.observationDate}) must match asOfDate (${asOfDate})`,
      );
    }

    prepared.push({
      invoiceId: inv.invoiceId,
      customerId: inv.customerId,
      dueDay,
      outstandingPaise,
      survivalCurve: inv.survivalCurve,
    });
  }

  // Sort by invoiceId so simulation results are completely independent of input array order.
  prepared.sort((a, b) => (a.invoiceId < b.invoiceId ? -1 : a.invoiceId > b.invoiceId ? 1 : 0));
  return prepared;
}

/**
 * Runs a deterministic, correlated Monte Carlo cash-flow simulation over a 1..84 day horizon.
 *
 * Daily accounting order for each dayOffset in 1..horizonDays:
 *   closingBalance[d] = closingBalance[d - 1] + scheduledInflows[d] - scheduledOutflows[d] + sampledInvoiceReceipts[d]
 */
export function runCashFlowForecast(input: CashFlowForecastInput): CashFlowForecastResult {
  if (input === null || typeof input !== "object" || Array.isArray(input)) {
    throw new EngineValidationError("input must be a non-null object");
  }
  if (input.options === null || typeof input.options !== "object" || Array.isArray(input.options)) {
    throw new EngineValidationError("input.options must be a non-null object");
  }

  const asOfDay = parseIsoDateToDayNumber(input.asOfDate, "asOfDate");
  const openingCashPaise = assertNonNegativeSafeInt(input.openingCashPaise, "openingCashPaise");
  const cashBufferPaise = assertNonNegativeSafeInt(input.cashBufferPaise, "cashBufferPaise");

  const seed = input.options.seed;
  if (typeof seed !== "number" || !Number.isSafeInteger(seed)) {
    throw new EngineValidationError(`options.seed must be a safe integer, got ${String(seed)}`);
  }

  const horizonDays = input.options.horizonDays ?? DEFAULT_HORIZON_DAYS;
  if (!Number.isSafeInteger(horizonDays) || horizonDays < 1 || horizonDays > MAX_HORIZON_DAYS) {
    throw new EngineValidationError(
      `options.horizonDays must be a safe integer in [1, ${MAX_HORIZON_DAYS}], got ${String(horizonDays)}`,
    );
  }

  const simulations = input.options.simulations ?? DEFAULT_SIMULATIONS;
  if (!Number.isSafeInteger(simulations) || simulations < 1) {
    throw new EngineValidationError(
      `options.simulations must be a safe integer >= 1, got ${String(simulations)}`,
    );
  }

  const rho = input.options.rho ?? DEFAULT_RHO;
  if (typeof rho !== "number" || !Number.isFinite(rho) || rho < 0 || rho > 1) {
    throw new EngineValidationError(
      `options.rho must be a finite number in [0, 1], got ${String(rho)}`,
    );
  }

  const maxDay = asOfDay + horizonDays;
  const scheduledDailyNet = new Float64Array(horizonDays);
  const seenFlowIds = new Set<string>();
  validateScheduledFlows(
    input.expectedInflows,
    "expectedInflows",
    asOfDay,
    maxDay,
    seenFlowIds,
    scheduledDailyNet,
    1,
  );
  validateScheduledFlows(
    input.expectedOutflows,
    "expectedOutflows",
    asOfDay,
    maxDay,
    seenFlowIds,
    scheduledDailyNet,
    -1,
  );

  const sortedInvoices = validateAndPrepareInvoices(input.openInvoices, input.asOfDate, asOfDay);
  const sortedCustomerIds = [...new Set(sortedInvoices.map((inv) => inv.customerId))].sort(
    (a, b) => (a < b ? -1 : a > b ? 1 : 0),
  );

  const dailyBalancePaths: Float64Array[] = Array.from(
    { length: simulations },
    () => new Float64Array(horizonDays),
  );
  const lowestBalanceBySimulation = new Float64Array(simulations);
  const sampledPaymentDayOffsetsByInvoice = new Map<string, Int16Array>();
  for (const inv of sortedInvoices) {
    const offsets = new Int16Array(simulations);
    offsets.fill(-1);
    sampledPaymentDayOffsetsByInvoice.set(inv.invoiceId, offsets);
  }

  const sqrtRho = Math.sqrt(rho);
  const sqrtOneMinusRho = Math.sqrt(1 - rho);
  const customerShocks = new Map<string, number>();
  const simDailyNet = new Float64Array(horizonDays);

  let horizonBreachCount = 0;
  let meanShortfallPaise = 0;

  for (let s = 0; s < simulations; s++) {
    customerShocks.clear();
    for (const customerId of sortedCustomerIds) {
      const zc = deriveSimulationRng(seed, "sim", s, "customer", customerId).standardNormal();
      customerShocks.set(customerId, zc);
    }

    simDailyNet.set(scheduledDailyNet);

    for (const inv of sortedInvoices) {
      const zc = customerShocks.get(inv.customerId) ?? 0;
      const zi = deriveSimulationRng(seed, "sim", s, "invoice", inv.invoiceId).standardNormal();
      const z = sqrtRho * zc + sqrtOneMinusRho * zi;

      // Clamp u strictly below 1 so findFirstSupportedPaymentDelay only matches t > a.
      const u = Math.min(1 - 1e-12, Math.max(0, normalCdf(z)));
      const elapsedDelay = asOfDay - inv.dueDay;
      const sampled = findFirstSupportedPaymentDelay(inv.survivalCurve, elapsedDelay, u);

      if (
        sampled.supported &&
        sampled.delayDays !== null &&
        sampled.delayDays > elapsedDelay &&
        sampled.delayDays <= elapsedDelay + horizonDays
      ) {
        const dayOffset = sampled.delayDays - elapsedDelay;
        const dayIdx = dayOffset - 1;
        const nextNet = (simDailyNet[dayIdx] ?? 0) + inv.outstandingPaise;
        if (!Number.isSafeInteger(nextNet)) {
          throw new EngineValidationError("Daily net cash flow exceeded safe integer range");
        }
        simDailyNet[dayIdx] = nextNet;
        const offsets = sampledPaymentDayOffsetsByInvoice.get(inv.invoiceId);
        if (offsets) {
          offsets[s] = dayOffset;
        }
      }
    }

    const simPath = dailyBalancePaths[s];
    if (!simPath) {
      continue;
    }

    let balance = openingCashPaise;
    let lowest = openingCashPaise;

    for (let d = 0; d < horizonDays; d++) {
      const nextBalance = balance + (simDailyNet[d] ?? 0);
      if (!Number.isSafeInteger(nextBalance)) {
        throw new EngineValidationError(
          `Daily cash balance exceeded safe integer range on day offset ${d + 1}`,
        );
      }
      balance = nextBalance;
      simPath[d] = balance;
      if (balance < lowest) {
        lowest = balance;
      }
    }

    lowestBalanceBySimulation[s] = lowest;
    const shortfall = lowest < cashBufferPaise ? cashBufferPaise - lowest : 0;
    if (lowest < cashBufferPaise) {
      horizonBreachCount += 1;
    }
    meanShortfallPaise += (shortfall - meanShortfallPaise) / (s + 1);
  }

  const completedWeeks = Math.floor(horizonDays / 7);
  const weeklyForecast: WeeklyForecastPoint[] = [];
  const weekBalances = new Float64Array(simulations);

  for (let week = 1; week <= completedWeeks; week++) {
    const dayIndex = week * 7;
    const dayIdx = dayIndex - 1;
    let breachCount = 0;

    for (let s = 0; s < simulations; s++) {
      const bal = dailyBalancePaths[s]?.[dayIdx] ?? 0;
      weekBalances[s] = bal;
      if (bal < cashBufferPaise) {
        breachCount += 1;
      }
    }

    weekBalances.sort();
    weeklyForecast.push({
      week,
      date: dayNumberToIsoDate(asOfDay + dayIndex),
      dayIndex,
      p10BalancePaise: computeQuantilePaise(weekBalances, 0.1),
      p50BalancePaise: computeQuantilePaise(weekBalances, 0.5),
      p90BalancePaise: computeQuantilePaise(weekBalances, 0.9),
      breachProbability: breachCount / simulations,
    });
  }

  return {
    asOfDate: input.asOfDate,
    horizonDays,
    simulations,
    rho,
    seed,
    openingCashPaise,
    cashBufferPaise,
    weeklyForecast,
    horizonBreachProbability: horizonBreachCount / simulations,
    expectedShortfallPaise: Math.round(meanShortfallPaise),
    dailyBalancePaths,
    lowestBalanceBySimulation,
    sampledPaymentDayOffsetsByInvoice,
  };
}
