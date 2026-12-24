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
  DEFAULT_RECENCY_HALF_LIFE_DAYS,
  estimateBusinessSurvivalCurve,
  estimateCustomerSurvivalCurve,
  evaluateSurvivalAtDelay,
} from "./survival";
export {
  EngineValidationError,
  type BlendOptions,
  type BlendedSurvivalCurve,
  type DelayIntervalResult,
  type InvoiceObservationInput,
  type IsoDateString,
  type PaymentEventInput,
  type SurvivalCurve,
  type SurvivalEstimationOptions,
  type SurvivalPoint,
} from "./types";
