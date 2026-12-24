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
