import { deriveSimulationRng } from "./random";
import {
  EngineValidationError,
  type CashFlowForecastResult,
  type ChaseCandidateInput,
  type ChasePrioritisationInput,
  type ChasePrioritisationResult,
  type RankedChaseInvoice,
} from "./types";

/** Default probability that chasing an invoice succeeds. Tuning assumption. */
export const DEFAULT_CHASE_SUCCESS_PROBABILITY = 0.5;

/** Default settlement delay in days after asOfDate for a successful chase. Tuning assumption. */
export const DEFAULT_CHASE_PAYMENT_DAYS = 7;

/** Maximum number of largest open invoices considered for chase ranking. */
export const MAX_CHASE_CANDIDATES = 200;

interface PreparedCandidate {
  readonly invoiceId: string;
  readonly outstandingPaise: number;
  readonly daysOverdue: number;
  readonly sampledOffsets: Int16Array;
  readonly chaseSucceeded: Uint8Array;
}

function validateForecastResult(forecast: CashFlowForecastResult): void {
  if (forecast === null || typeof forecast !== "object" || Array.isArray(forecast)) {
    throw new EngineValidationError("forecast must be a non-null object");
  }
  if (!Number.isSafeInteger(forecast.simulations) || forecast.simulations < 1) {
    throw new EngineValidationError("forecast.simulations must be a safe integer >= 1");
  }
  if (!Number.isSafeInteger(forecast.horizonDays) || forecast.horizonDays < 1) {
    throw new EngineValidationError("forecast.horizonDays must be a safe integer >= 1");
  }
  if (!Number.isSafeInteger(forecast.seed)) {
    throw new EngineValidationError("forecast.seed must be a safe integer");
  }
  if (!Number.isSafeInteger(forecast.openingCashPaise) || forecast.openingCashPaise < 0) {
    throw new EngineValidationError(
      "forecast.openingCashPaise must be a non-negative safe integer",
    );
  }
  if (!Number.isSafeInteger(forecast.cashBufferPaise) || forecast.cashBufferPaise < 0) {
    throw new EngineValidationError("forecast.cashBufferPaise must be a non-negative safe integer");
  }
  if (
    !Array.isArray(forecast.dailyBalancePaths) ||
    forecast.dailyBalancePaths.length !== forecast.simulations
  ) {
    throw new EngineValidationError(
      "forecast.dailyBalancePaths length must match forecast.simulations",
    );
  }
  for (let s = 0; s < forecast.simulations; s++) {
    const path = forecast.dailyBalancePaths[s];
    if (!(path instanceof Float64Array) || path.length !== forecast.horizonDays) {
      throw new EngineValidationError(
        `forecast.dailyBalancePaths[${s}] must be a Float64Array of length ${forecast.horizonDays}`,
      );
    }
  }
  if (
    !(forecast.lowestBalanceBySimulation instanceof Float64Array) ||
    forecast.lowestBalanceBySimulation.length !== forecast.simulations
  ) {
    throw new EngineValidationError(
      "forecast.lowestBalanceBySimulation must be a Float64Array matching forecast.simulations",
    );
  }
  if (!(forecast.sampledPaymentDayOffsetsByInvoice instanceof Map)) {
    throw new EngineValidationError(
      "forecast.sampledPaymentDayOffsetsByInvoice must be a ReadonlyMap",
    );
  }
}

function validateAndSelectCandidates(
  candidates: readonly ChaseCandidateInput[],
  forecast: CashFlowForecastResult,
  chaseSuccessProbability: number,
): PreparedCandidate[] {
  if (!Array.isArray(candidates)) {
    throw new EngineValidationError("candidates must be an array");
  }

  const seenIds = new Set<string>();
  const validated: Array<{
    invoiceId: string;
    outstandingPaise: number;
    daysOverdue: number;
    sampledOffsets: Int16Array;
  }> = [];

  for (let i = 0; i < candidates.length; i++) {
    const c = candidates[i];
    if (!c || typeof c !== "object") {
      throw new EngineValidationError(`candidates[${i}] must be an object`);
    }
    if (typeof c.invoiceId !== "string" || c.invoiceId.trim().length === 0) {
      throw new EngineValidationError(`candidates[${i}].invoiceId must be a non-empty string`);
    }
    if (seenIds.has(c.invoiceId)) {
      throw new EngineValidationError(`Duplicate candidate invoiceId "${c.invoiceId}"`);
    }
    seenIds.add(c.invoiceId);

    if (
      typeof c.outstandingPaise !== "number" ||
      !Number.isSafeInteger(c.outstandingPaise) ||
      c.outstandingPaise <= 0
    ) {
      throw new EngineValidationError(
        `candidates[${i}].outstandingPaise must be a positive safe integer`,
      );
    }

    const offsets = forecast.sampledPaymentDayOffsetsByInvoice.get(c.invoiceId);
    if (!(offsets instanceof Int16Array) || offsets.length !== forecast.simulations) {
      throw new EngineValidationError(
        `Candidate "${c.invoiceId}" is missing valid sampledPaymentDayOffsetsByInvoice`,
      );
    }
    for (let s = 0; s < offsets.length; s++) {
      const offset = offsets[s];
      if (
        offset === undefined ||
        (offset !== -1 && (offset < 1 || offset > forecast.horizonDays))
      ) {
        throw new EngineValidationError(
          `Candidate "${c.invoiceId}" has invalid sampled payment offset ${String(offset)} at simulation ${s}`,
        );
      }
    }

    const daysOverdue = c.daysOverdue ?? 0;
    if (typeof daysOverdue !== "number" || !Number.isFinite(daysOverdue) || daysOverdue < 0) {
      throw new EngineValidationError(
        `candidates[${i}].daysOverdue must be a non-negative finite number`,
      );
    }

    validated.push({
      invoiceId: c.invoiceId,
      outstandingPaise: c.outstandingPaise,
      daysOverdue,
      sampledOffsets: offsets,
    });
  }

  // Consider at most the 200 largest open invoices by outstanding amount, tie-broken by invoiceId.
  validated.sort((a, b) => {
    if (b.outstandingPaise !== a.outstandingPaise) {
      return b.outstandingPaise - a.outstandingPaise;
    }
    return a.invoiceId < b.invoiceId ? -1 : a.invoiceId > b.invoiceId ? 1 : 0;
  });

  const limited = validated.slice(0, MAX_CHASE_CANDIDATES);
  const simulations = forecast.simulations;

  // Derive deterministic chase-success outcomes independently per (seed, sim, invoiceId)
  // using a dedicated "chase-success" domain distinct from payment-delay streams.
  return limited.map((item) => {
    const chaseSucceeded = new Uint8Array(simulations);
    for (let s = 0; s < simulations; s++) {
      const u = deriveSimulationRng(
        forecast.seed,
        "chase-success",
        s,
        item.invoiceId,
      ).nextOpenUnitFloat();
      chaseSucceeded[s] = u < chaseSuccessProbability ? 1 : 0;
    }
    return {
      ...item,
      chaseSucceeded,
    };
  });
}

function updatePrefixSuffixMinForSim(
  path: Float64Array,
  prefixMin: Float64Array,
  suffixMin: Float64Array,
  openingCashPaise: number,
  horizonDays: number,
): number {
  let runPrefix = openingCashPaise;
  for (let d = 0; d < horizonDays; d++) {
    const val = path[d] ?? 0;
    if (val < runPrefix) {
      runPrefix = val;
    }
    prefixMin[d] = runPrefix;
  }

  let runSuffix = Number.POSITIVE_INFINITY;
  for (let d = horizonDays - 1; d >= 0; d--) {
    const val = path[d] ?? 0;
    if (val < runSuffix) {
      runSuffix = val;
    }
    suffixMin[d] = runSuffix;
  }

  return runPrefix;
}

/**
 * Greedily ranks open invoices by marginal reduction in expected cash shortfall,
 * reusing the saved Phase 3B Monte Carlo simulation paths without re-simulating.
 */
export function prioritiseInvoiceChases(
  input: ChasePrioritisationInput,
): ChasePrioritisationResult {
  if (input === null || typeof input !== "object" || Array.isArray(input)) {
    throw new EngineValidationError("input must be a non-null object");
  }
  validateForecastResult(input.forecast);

  const options = input.options;
  if (
    options !== undefined &&
    (options === null || typeof options !== "object" || Array.isArray(options))
  ) {
    throw new EngineValidationError("input.options must be an object");
  }

  const chaseSuccessProbability =
    options?.chaseSuccessProbability ?? DEFAULT_CHASE_SUCCESS_PROBABILITY;
  if (
    typeof chaseSuccessProbability !== "number" ||
    !Number.isFinite(chaseSuccessProbability) ||
    chaseSuccessProbability < 0 ||
    chaseSuccessProbability > 1
  ) {
    throw new EngineValidationError(
      `options.chaseSuccessProbability must be a finite number in [0, 1], got ${String(chaseSuccessProbability)}`,
    );
  }

  const chasePaymentDays = options?.chasePaymentDays ?? DEFAULT_CHASE_PAYMENT_DAYS;
  if (!Number.isSafeInteger(chasePaymentDays) || chasePaymentDays < 1) {
    throw new EngineValidationError(
      `options.chasePaymentDays must be a safe integer >= 1, got ${String(chasePaymentDays)}`,
    );
  }

  const prepared = validateAndSelectCandidates(
    input.candidates,
    input.forecast,
    chaseSuccessProbability,
  );
  const candidatesConsidered = prepared.length;

  const maxSelections = options?.maxSelections ?? candidatesConsidered;
  if (!Number.isSafeInteger(maxSelections) || maxSelections < 0) {
    throw new EngineValidationError(
      `options.maxSelections must be a safe integer >= 0, got ${String(maxSelections)}`,
    );
  }

  const { simulations, horizonDays, openingCashPaise, cashBufferPaise } = input.forecast;

  // Clone simulation paths so the caller's Phase 3B forecast result is never mutated.
  const workingPaths: Float64Array[] = Array.from({ length: simulations }, (_, s) => {
    const src = input.forecast.dailyBalancePaths[s];
    return src ? new Float64Array(src) : new Float64Array(horizonDays);
  });

  const prefixMins: Float64Array[] = Array.from(
    { length: simulations },
    () => new Float64Array(horizonDays),
  );
  const suffixMins: Float64Array[] = Array.from(
    { length: simulations },
    () => new Float64Array(horizonDays),
  );
  const workingLowest = new Float64Array(simulations);
  const workingShortfalls = new Float64Array(simulations);

  let baselineMeanShortfall = 0;
  for (let s = 0; s < simulations; s++) {
    const path = workingPaths[s];
    const pMin = prefixMins[s];
    const sMin = suffixMins[s];
    if (!path || !pMin || !sMin) {
      continue;
    }
    const lowest = updatePrefixSuffixMinForSim(path, pMin, sMin, openingCashPaise, horizonDays);
    workingLowest[s] = lowest;
    const shortfall = lowest < cashBufferPaise ? cashBufferPaise - lowest : 0;
    workingShortfalls[s] = shortfall;
    baselineMeanShortfall += (shortfall - baselineMeanShortfall) / (s + 1);
  }

  const baselineExpectedShortfallPaise = Math.round(baselineMeanShortfall);

  if (
    candidatesConsidered === 0 ||
    maxSelections === 0 ||
    chasePaymentDays > horizonDays ||
    chaseSuccessProbability === 0 ||
    baselineMeanShortfall === 0
  ) {
    return {
      baselineExpectedShortfallPaise,
      selectedInvoices: [],
      chaseSuccessProbability,
      chasePaymentDays,
      candidatesConsidered,
    };
  }

  const startIdx = chasePaymentDays - 1;
  const remaining = [...prepared];
  const selectedInvoices: RankedChaseInvoice[] = [];

  let currentRoundedShortfall = baselineExpectedShortfallPaise;

  while (selectedInvoices.length < maxSelections && remaining.length > 0) {
    let bestIdx = -1;
    let bestReductionMean = 0;
    let bestExtraCashMean = 0;

    for (let cIdx = 0; cIdx < remaining.length; cIdx++) {
      const candidate = remaining[cIdx];
      if (!candidate) {
        continue;
      }

      const amount = candidate.outstandingPaise;
      const offsets = candidate.sampledOffsets;
      const succeeded = candidate.chaseSucceeded;
      const countsInHorizon = chasePaymentDays <= horizonDays;
      let reductionMean = 0;
      let extraCashCount = 0;

      for (let s = 0; s < simulations; s++) {
        if (succeeded[s] !== 1) {
          continue;
        }
        const origDay = offsets[s] ?? -1;
        if (countsInHorizon && origDay === -1) {
          extraCashCount += 1;
        }
        const currentShortfall = workingShortfalls[s] ?? 0;
        if (currentShortfall <= 0) {
          continue;
        }

        // Already paid on or before the chase date: do not delay.
        if (origDay !== -1 && origDay <= chasePaymentDays) {
          continue;
        }

        const endIdx = origDay === -1 ? horizonDays - 1 : origDay - 2;
        if (endIdx < startIdx) {
          continue;
        }

        const pMin = prefixMins[s];
        const sMin = suffixMins[s];
        const path = workingPaths[s];
        if (!pMin || !sMin || !path) {
          continue;
        }

        const minBefore =
          startIdx === 0 ? openingCashPaise : (pMin[startIdx - 1] ?? openingCashPaise);
        const minAfter =
          endIdx === horizonDays - 1
            ? Number.POSITIVE_INFINITY
            : (sMin[endIdx + 1] ?? Number.POSITIVE_INFINITY);
        const minOutside = minBefore < minAfter ? minBefore : minAfter;
        const currentLow = workingLowest[s] ?? 0;

        // If the minimum outside the shifted window is already <= currentLow, shifting [startIdx, endIdx] cannot raise lowest.
        if (minOutside <= currentLow) {
          continue;
        }

        let minInside = Number.POSITIVE_INFINITY;
        for (let d = startIdx; d <= endIdx; d++) {
          const val = path[d] ?? 0;
          if (val < minInside) {
            minInside = val;
          }
        }

        const shiftedInside = minInside + amount;
        if (!Number.isSafeInteger(shiftedInside)) {
          throw new EngineValidationError(
            `Chase adjustment overflow for invoice "${candidate.invoiceId}" in simulation ${s}`,
          );
        }

        const newLowest = minOutside < shiftedInside ? minOutside : shiftedInside;
        const newShortfall = newLowest < cashBufferPaise ? cashBufferPaise - newLowest : 0;
        if (newShortfall < currentShortfall) {
          reductionMean += (currentShortfall - newShortfall) / simulations;
        }
      }

      const extraCashMean = countsInHorizon ? (extraCashCount / simulations) * amount : 0;
      if (reductionMean > bestReductionMean) {
        bestReductionMean = reductionMean;
        bestExtraCashMean = extraCashMean;
        bestIdx = cIdx;
      } else if (reductionMean > 0 && reductionMean === bestReductionMean && bestIdx !== -1) {
        const bestCandidate = remaining[bestIdx];
        if (bestCandidate) {
          const winsTie =
            extraCashMean > bestExtraCashMean ||
            (extraCashMean === bestExtraCashMean &&
              (candidate.outstandingPaise > bestCandidate.outstandingPaise ||
                (candidate.outstandingPaise === bestCandidate.outstandingPaise &&
                  (candidate.daysOverdue > bestCandidate.daysOverdue ||
                    (candidate.daysOverdue === bestCandidate.daysOverdue &&
                      candidate.invoiceId < bestCandidate.invoiceId)))));
          if (winsTie) {
            bestExtraCashMean = extraCashMean;
            bestIdx = cIdx;
          }
        }
      }
    }

    if (bestIdx === -1 || bestReductionMean <= 0) {
      break;
    }

    const winner = remaining[bestIdx];
    if (!winner) {
      break;
    }
    remaining.splice(bestIdx, 1);

    // Apply winner's successful-run payment shifts to the working scenario.
    let updatedMeanShortfall = 0;
    const amount = winner.outstandingPaise;
    const offsets = winner.sampledOffsets;
    const succeeded = winner.chaseSucceeded;

    for (let s = 0; s < simulations; s++) {
      const path = workingPaths[s];
      const pMin = prefixMins[s];
      const sMin = suffixMins[s];
      if (!path || !pMin || !sMin) {
        continue;
      }

      if (succeeded[s] === 1) {
        const origDay = offsets[s] ?? -1;
        if (origDay === -1 || origDay > chasePaymentDays) {
          const endIdx = origDay === -1 ? horizonDays - 1 : origDay - 2;
          if (endIdx >= startIdx) {
            for (let d = startIdx; d <= endIdx; d++) {
              const nextVal = (path[d] ?? 0) + amount;
              if (!Number.isSafeInteger(nextVal)) {
                throw new EngineValidationError(
                  `Chase adjustment overflow for invoice "${winner.invoiceId}" in simulation ${s}`,
                );
              }
              path[d] = nextVal;
            }
            const newLowest = updatePrefixSuffixMinForSim(
              path,
              pMin,
              sMin,
              openingCashPaise,
              horizonDays,
            );
            workingLowest[s] = newLowest;
            workingShortfalls[s] = newLowest < cashBufferPaise ? cashBufferPaise - newLowest : 0;
          }
        }
      }

      const shortfall = workingShortfalls[s] ?? 0;
      updatedMeanShortfall += (shortfall - updatedMeanShortfall) / (s + 1);
    }

    const nextRoundedShortfall = Math.round(updatedMeanShortfall);
    const marginalShortfallReductionPaise = currentRoundedShortfall - nextRoundedShortfall;
    currentRoundedShortfall = nextRoundedShortfall;

    selectedInvoices.push({
      rank: selectedInvoices.length + 1,
      invoiceId: winner.invoiceId,
      outstandingPaise: winner.outstandingPaise,
      marginalShortfallReductionPaise,
      expectedShortfallAfterPaise: nextRoundedShortfall,
    });
  }

  return {
    baselineExpectedShortfallPaise,
    selectedInvoices,
    chaseSuccessProbability,
    chasePaymentDays,
    candidatesConsidered,
  };
}
