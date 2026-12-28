export type IsoDateString = string;

export class EngineValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "EngineValidationError";
  }
}

export interface PaymentEventInput {
  readonly paymentDate: IsoDateString;
  readonly amountPaise: number;
}

export interface InvoiceObservationInput {
  readonly customerId: string;
  readonly invoiceId: string;
  readonly issueDate: IsoDateString;
  readonly dueDate: IsoDateString;
  readonly amountPaise: number;
  readonly payments: readonly PaymentEventInput[];
  readonly outstandingPaise: number;
}

export interface SurvivalEstimationOptions {
  readonly observationDate: IsoDateString;
  /**
   * Exponential recency half-life in days relative to observationDate.
   * Default (180 days) is a tuning assumption, not an empirically proven constant.
   * Set to null to weight all historical observations equally.
   */
  readonly recencyHalfLifeDays?: number | null;
}

export interface SurvivalPoint {
  readonly delayDays: number;
  readonly survivalProbability: number;
  readonly atRiskWeight: number;
  readonly eventWeight: number;
  readonly censoredWeight: number;
}

export interface SurvivalCurve {
  readonly points: readonly SurvivalPoint[];
  /**
   * Count of distinct invoices that have at least one observed payment event
   * (including partially paid invoices). Unpaid invoices contribute 0.
   */
  readonly paidInvoiceCount: number;
  readonly totalObservationWeight: number;
  readonly observationDate: IsoDateString;
  readonly halfLifeDays: number | null;
}

export interface BlendOptions {
  /**
   * Shrinkage parameter k in w = n / (n + k). Defaults to 5 (tuning assumption).
   */
  readonly shrinkK?: number;
}

export interface BlendedSurvivalCurve {
  readonly curve: SurvivalCurve;
  readonly customerWeight: number;
  readonly businessWeight: number;
  readonly customerPaidInvoiceCount: number;
  readonly shrinkK: number;
}

export interface DelayIntervalResult {
  readonly supported: boolean;
  readonly delayDays: number | null;
  readonly conditionalSurvivalProbability: number | null;
}

export interface OpenInvoiceInput {
  readonly invoiceId: string;
  readonly customerId: string;
  readonly dueDate: IsoDateString;
  readonly outstandingPaise: number;
  readonly survivalCurve: SurvivalCurve;
  readonly issueDate?: IsoDateString;
}

export interface ScheduledCashFlowInput {
  readonly id: string;
  readonly date: IsoDateString;
  readonly amountPaise: number;
}

export interface ForecastSimulationOptions {
  /** Safe integer seed for deterministic simulation streams. */
  readonly seed: number;
  /** Forecast horizon in days (1..84). Defaults to 56 (8 weeks). */
  readonly horizonDays?: number;
  /** Number of Monte Carlo runs (>= 1). Defaults to 5000 (tuning assumption). */
  readonly simulations?: number;
  /** Customer-level correlation rho in [0, 1]. Defaults to 0.5 (tuning assumption). */
  readonly rho?: number;
}

export interface CashFlowForecastInput {
  readonly asOfDate: IsoDateString;
  readonly openingCashPaise: number;
  readonly cashBufferPaise: number;
  readonly openInvoices: readonly OpenInvoiceInput[];
  readonly expectedInflows?: readonly ScheduledCashFlowInput[];
  readonly expectedOutflows?: readonly ScheduledCashFlowInput[];
  readonly options: ForecastSimulationOptions;
}

export interface WeeklyForecastPoint {
  readonly week: number;
  readonly date: IsoDateString;
  readonly dayIndex: number;
  readonly p10BalancePaise: number;
  readonly p50BalancePaise: number;
  readonly p90BalancePaise: number;
  readonly breachProbability: number;
}

export interface CashFlowForecastResult {
  readonly asOfDate: IsoDateString;
  readonly horizonDays: number;
  readonly simulations: number;
  readonly rho: number;
  readonly seed: number;
  readonly openingCashPaise: number;
  readonly cashBufferPaise: number;
  readonly weeklyForecast: readonly WeeklyForecastPoint[];
  readonly horizonBreachProbability: number;
  readonly expectedShortfallPaise: number;
  /**
   * Daily closing balance paths: one Float64Array of length horizonDays per simulation.
   * Stored in Float64Array to preserve exact safe integers up to 2^53 - 1 (~3.36 MB for 5000 x 84).
   */
  readonly dailyBalancePaths: readonly Float64Array[];
  /** Lowest daily closing balance recorded across days 1..horizonDays for each simulation. */
  readonly lowestBalanceBySimulation: Float64Array;
  /**
   * Per-invoice sampled payment day offset (1..horizonDays, or -1 if unpaid) indexed by simulation,
   * keyed by invoiceId for downstream what-if / chase-ranking reuse without re-simulating.
   */
  readonly sampledPaymentDayOffsetsByInvoice: ReadonlyMap<string, Int16Array>;
}

export interface ChaseCandidateInput {
  readonly invoiceId: string;
  readonly outstandingPaise: number;
  readonly daysOverdue?: number;
}

export interface ChasePrioritisationOptions {
  /** Probability in [0, 1] that a chase succeeds. Defaults to 0.5 (tuning assumption). */
  readonly chaseSuccessProbability?: number;
  /** Days after asOfDate when a successful chase settles (>= 1). Defaults to 7 (tuning assumption). */
  readonly chasePaymentDays?: number;
  /** Maximum number of invoices to select in greedy order (>= 0). Defaults to all considered candidates. */
  readonly maxSelections?: number;
}

export interface ChasePrioritisationInput {
  readonly forecast: CashFlowForecastResult;
  readonly candidates: readonly ChaseCandidateInput[];
  readonly options?: ChasePrioritisationOptions;
}

export interface RankedChaseInvoice {
  readonly rank: number;
  readonly invoiceId: string;
  readonly outstandingPaise: number;
  readonly marginalShortfallReductionPaise: number;
  readonly expectedShortfallAfterPaise: number;
}

export interface ChasePrioritisationResult {
  readonly baselineExpectedShortfallPaise: number;
  readonly selectedInvoices: readonly RankedChaseInvoice[];
  readonly chaseSuccessProbability: number;
  readonly chasePaymentDays: number;
  readonly candidatesConsidered: number;
}
