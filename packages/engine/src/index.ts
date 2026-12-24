export const ENGINE_VERSION = "0.1.0" as const;

export function getEngineStatus(): { name: string; version: string } {
  return {
    name: "@dueflow/engine",
    version: ENGINE_VERSION,
  };
}

export {
  DEFAULT_SHRINK_K,
  blendSurvivalCurves,
  evaluateConditionalSurvival,
  findFirstSupportedPaymentDelay,
} from "./blend";
export { addCalendarDays, diffCalendarDays } from "./dates";
export {
  DEFAULT_HORIZON_DAYS,
  DEFAULT_RHO,
  DEFAULT_SIMULATIONS,
  MAX_HORIZON_DAYS,
  computeQuantilePaise,
  runCashFlowForecast,
} from "./forecast";
export { DeterministicRng, deriveSimulationRng, hashSeed, normalCdf } from "./random";
export {
  DEFAULT_RECENCY_HALF_LIFE_DAYS,
  estimateBusinessSurvivalCurve,
  estimateCustomerSurvivalCurve,
  evaluateSurvivalAtDelay,
} from "./survival";
export {
  EngineValidationError,
  type BlendOptions,
  type BlendedSurvivalCurve,
  type CashFlowForecastInput,
  type CashFlowForecastResult,
  type DelayIntervalResult,
  type ForecastSimulationOptions,
  type InvoiceObservationInput,
  type IsoDateString,
  type OpenInvoiceInput,
  type PaymentEventInput,
  type ScheduledCashFlowInput,
  type SurvivalCurve,
  type SurvivalEstimationOptions,
  type SurvivalPoint,
  type WeeklyForecastPoint,
} from "./types";
