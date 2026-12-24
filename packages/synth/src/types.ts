export type IsoDateString = string;

export type CustomerBehaviourKind =
  "reliable" | "frequently_delayed" | "highly_variable" | "low_history";

export type InvoiceStatus = "unpaid" | "partially_paid" | "paid";

export interface BehaviourProfile {
  readonly kind: CustomerBehaviourKind;
  readonly label: string;
  readonly delayMeanDays: number;
  readonly delayStdDays: number;
  readonly lateTailProbability: number;
  readonly lateTailExtraDays: number;
  readonly partialPaymentProbability: number;
  readonly nonPaymentProbability: number;
  readonly unallocatedReceiptProbability: number;
  readonly maxInvoices?: number;
  readonly recentWindowDays?: number;
}

export type CustomerMixConfig =
  | {
      readonly mode: "counts";
      readonly counts: Partial<Record<CustomerBehaviourKind, number>>;
    }
  | {
      readonly mode: "weighted";
      readonly totalCustomers: number;
      readonly weights: Partial<Record<CustomerBehaviourKind, number>>;
    };

export interface CustomerOverride {
  readonly customerIndex: number;
  readonly name?: string;
  readonly behaviour?: CustomerBehaviourKind;
  readonly creditTermsDays?: number;
  readonly invoiceCount?: number;
}

export interface IntegerRange {
  readonly min: number;
  readonly max: number;
}

export interface SynthConfig {
  readonly seed: string | number;
  readonly startDate: IsoDateString;
  readonly observationDate: IsoDateString;
  readonly customers: CustomerMixConfig;
  readonly invoiceAmountRangePaise: IntegerRange;
  readonly invoiceCountRange?: IntegerRange;
  readonly creditTermsDays?: readonly number[];
  readonly customerOverrides?: readonly CustomerOverride[];
}

export interface Customer {
  readonly id: string;
  readonly name: string;
  readonly behaviour: CustomerBehaviourKind;
  readonly creditTermsDays: number;
  readonly createdAt: IsoDateString;
}

export interface Invoice {
  readonly id: string;
  readonly customerId: string;
  readonly issueDate: IsoDateString;
  readonly dueDate: IsoDateString;
  readonly amountPaise: number;
  readonly paidPaise: number;
  readonly outstandingPaise: number;
  readonly status: InvoiceStatus;
}

export interface PaymentReceipt {
  readonly id: string;
  readonly customerId: string;
  readonly paymentDate: IsoDateString;
  readonly amountPaise: number;
  readonly unallocatedPaise: number;
}

export interface PaymentAllocation {
  readonly id: string;
  readonly receiptId: string;
  readonly invoiceId: string;
  readonly amountPaise: number;
  readonly allocationDate: IsoDateString;
}

export interface SyntheticLedger {
  readonly seed: string | number;
  readonly startDate: IsoDateString;
  readonly observationDate: IsoDateString;
  readonly customers: readonly Customer[];
  readonly invoices: readonly Invoice[];
  readonly receipts: readonly PaymentReceipt[];
  readonly allocations: readonly PaymentAllocation[];
}

export interface LedgerInvariantViolation {
  readonly entityType: "ledger" | "customer" | "invoice" | "receipt" | "allocation";
  readonly entityId: string;
  readonly invariant: string;
  readonly message: string;
}

export interface LedgerValidationResult {
  readonly valid: boolean;
  readonly violations: readonly LedgerInvariantViolation[];
}

export class SynthValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SynthValidationError";
  }
}
