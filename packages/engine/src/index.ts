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
export {
  DEFAULT_CHASE_PAYMENT_DAYS,
  DEFAULT_CHASE_SUCCESS_PROBABILITY,
  MAX_CHASE_CANDIDATES,
  prioritiseInvoiceChases,
} from "./prioritise";
export { DeterministicRng, deriveSimulationRng, hashSeed, normalCdf } from "./random";
export {
  DEFAULT_RECENCY_HALF_LIFE_DAYS,
  estimateBusinessSurvivalCurve,
  estimateCustomerSurvivalCurve,
  evaluateSurvivalAtDelay,
} from "./survival";
export {
  classifyBankTransaction,
  matchBankTransaction,
  type BankClassificationResult,
  type BankMatchCandidate,
  type BankMatchCandidateKind,
  type BankMatchConfidence,
  type BankTransactionClassification,
  type BankTransactionMatchResult,
  type ReconcileBankTransactionInput,
  type ReconcileCustomerInput,
  type ReconcileExistingPaymentInput,
  type ReconcileOpenInvoiceInput,
  type SuggestedInvoiceAllocation,
} from "./reconcile";
export {
  EngineValidationError,
  type BlendOptions,
  type BlendedSurvivalCurve,
  type CashFlowForecastInput,
  type CashFlowForecastResult,
  type ChaseCandidateInput,
  type ChasePrioritisationInput,
  type ChasePrioritisationOptions,
  type ChasePrioritisationResult,
  type DelayIntervalResult,
  type ForecastSimulationOptions,
  type InvoiceObservationInput,
  type IsoDateString,
  type OpenInvoiceInput,
  type PaymentEventInput,
  type RankedChaseInvoice,
  type ScheduledCashFlowInput,
  type SurvivalCurve,
  type SurvivalEstimationOptions,
  type SurvivalPoint,
  type WeeklyForecastPoint,
} from "./types";
