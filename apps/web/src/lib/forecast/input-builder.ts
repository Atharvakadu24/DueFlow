import { createHash } from "node:crypto";
import {
  DEFAULT_HORIZON_DAYS,
  DEFAULT_RHO,
  DEFAULT_SIMULATIONS,
  ENGINE_VERSION,
  addCalendarDays,
  blendSurvivalCurves,
  diffCalendarDays,
  estimateBusinessSurvivalCurve,
  estimateCustomerSurvivalCurve,
  hashSeed,
  type CashFlowForecastInput,
  type InvoiceObservationInput,
  type OpenInvoiceInput,
  type PaymentEventInput,
  type ScheduledCashFlowInput,
  type SurvivalCurve,
} from "@dueflow/engine";

export const STALE_CASH_BALANCE_DAYS = 7;

export interface DbCashBalanceRow {
  readonly as_of_date: string;
  readonly balance_paise: number;
}

export interface DbInvoiceBalanceRow {
  readonly invoice_id: string;
  readonly customer_id: string;
  readonly issue_date: string;
  readonly due_date: string;
  readonly amount_paise: number;
  readonly outstanding_paise: number;
  readonly voided_at: string | null;
}

export interface DbPaymentAllocationRow {
  readonly invoice_id: string;
  readonly amount_paise: number;
  readonly payment_date: string;
}

export interface DbBillRow {
  readonly id: string;
  readonly due_date: string;
  readonly amount_paise: number;
  readonly status: string;
  readonly vendor_name?: string;
}

export interface DbExpectedFlowRow {
  readonly id: string;
  readonly direction: "inflow" | "outflow";
  readonly expected_date: string;
  readonly amount_paise: number;
  readonly is_active: boolean;
  readonly label?: string;
}

export interface BuiltForecastInputs {
  readonly forecastInput: CashFlowForecastInput;
  readonly inputHash: string;
  readonly engineVersion: string;
  readonly asOfDate: string;
  readonly cashAsOfDate: string | null;
  readonly missingOpeningCash: boolean;
  readonly isCashBalanceStale: boolean;
  readonly cashBalanceAgeDays: number | null;
  readonly openInvoiceCount: number;
  readonly openReceivablesPaise: number;
  readonly openPayablesPaise: number;
  readonly businessPaidInvoiceCount: number;
  readonly customerPaidInvoiceCounts: Readonly<Record<string, number>>;
  readonly observations: readonly InvoiceObservationInput[];
  readonly warnings: readonly string[];
}

/**
 * Returns the current calendar date in Asia/Kolkata as YYYY-MM-DD.
 */
export function getKolkataTodayIsoDate(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);

  const year = parts.find((p) => p.type === "year")?.value ?? "1970";
  const month = parts.find((p) => p.type === "month")?.value ?? "01";
  const day = parts.find((p) => p.type === "day")?.value ?? "01";
  return `${year}-${month}-${day}`;
}

export function buildForecastInputs(params: {
  readonly orgId: string;
  readonly cashBufferPaise: number;
  readonly latestCashBalance: DbCashBalanceRow | null;
  readonly invoiceBalances: readonly DbInvoiceBalanceRow[];
  readonly paymentAllocations: readonly DbPaymentAllocationRow[];
  readonly bills: readonly DbBillRow[];
  readonly expectedFlows: readonly DbExpectedFlowRow[];
  readonly asOfDate?: string;
  readonly horizonDays?: number;
}): BuiltForecastInputs {
  const asOfDate = params.asOfDate ?? getKolkataTodayIsoDate();
  const horizonDays = params.horizonDays ?? DEFAULT_HORIZON_DAYS;
  const horizonEndDate = addCalendarDays(asOfDate, horizonDays);
  const warnings: string[] = [];

  const missingOpeningCash = params.latestCashBalance === null;
  const openingCashPaise = params.latestCashBalance?.balance_paise ?? 0;
  const cashAsOfDate = params.latestCashBalance?.as_of_date ?? null;

  let cashBalanceAgeDays: number | null = null;
  let isCashBalanceStale = false;

  if (missingOpeningCash) {
    warnings.push(
      "No opening cash balance has been recorded. Using ₹0 until an opening balance is entered.",
    );
  } else if (cashAsOfDate !== null) {
    cashBalanceAgeDays = diffCalendarDays(asOfDate, cashAsOfDate);
    if (cashBalanceAgeDays > STALE_CASH_BALANCE_DAYS) {
      isCashBalanceStale = true;
      warnings.push(
        `Opening cash balance is ${cashBalanceAgeDays} days old (recorded as of ${cashAsOfDate}).`,
      );
    }
  }

  // Group payment allocations by invoice_id for historical survival estimation.
  const allocationsByInvoice = new Map<string, PaymentEventInput[]>();
  for (const alloc of params.paymentAllocations) {
    if (alloc.amount_paise <= 0 || alloc.payment_date > asOfDate) {
      continue;
    }
    const existing = allocationsByInvoice.get(alloc.invoice_id);
    const event: PaymentEventInput = {
      paymentDate: alloc.payment_date,
      amountPaise: alloc.amount_paise,
    };
    if (existing) {
      existing.push(event);
    } else {
      allocationsByInvoice.set(alloc.invoice_id, [event]);
    }
  }

  const activeInvoices = params.invoiceBalances.filter(
    (inv) => inv.voided_at === null && inv.issue_date <= asOfDate,
  );

  // Build historical observations; already-paid and partially-paid invoices only leave
  // remaining outstanding_paise, preventing double-counting of prior receipts.
  const observations: InvoiceObservationInput[] = [];
  const observationsByCustomer = new Map<string, InvoiceObservationInput[]>();

  for (const inv of activeInvoices) {
    const rawPayments = [...(allocationsByInvoice.get(inv.invoice_id) ?? [])].sort(
      (a, b) => a.paymentDate.localeCompare(b.paymentDate) || a.amountPaise - b.amountPaise,
    );
    const clampedPayments: PaymentEventInput[] = [];
    let remainingAllowed = Math.max(0, inv.amount_paise - inv.outstanding_paise);

    for (const p of rawPayments) {
      if (remainingAllowed <= 0) {
        break;
      }
      const amt = Math.min(p.amountPaise, remainingAllowed);
      if (amt > 0) {
        clampedPayments.push({ paymentDate: p.paymentDate, amountPaise: amt });
        remainingAllowed -= amt;
      }
    }

    const obs: InvoiceObservationInput = {
      customerId: inv.customer_id,
      invoiceId: inv.invoice_id,
      issueDate: inv.issue_date,
      dueDate: inv.due_date,
      amountPaise: inv.amount_paise,
      payments: clampedPayments,
      outstandingPaise: inv.outstanding_paise,
    };
    observations.push(obs);

    const custList = observationsByCustomer.get(inv.customer_id);
    if (custList) {
      custList.push(obs);
    } else {
      observationsByCustomer.set(inv.customer_id, [obs]);
    }
  }

  const businessCurve = estimateBusinessSurvivalCurve(observations, {
    observationDate: asOfDate,
  });

  const blendedCurveCache = new Map<string, SurvivalCurve>();
  const customerPaidInvoiceCounts: Record<string, number> = {};
  const getCustomerCurve = (customerId: string): SurvivalCurve => {
    const cached = blendedCurveCache.get(customerId);
    if (cached) {
      return cached;
    }
    const custObs = observationsByCustomer.get(customerId) ?? [];
    const custCurve = estimateCustomerSurvivalCurve(custObs, customerId, {
      observationDate: asOfDate,
    });
    customerPaidInvoiceCounts[customerId] = custCurve.paidInvoiceCount;
    const blended = blendSurvivalCurves(custCurve, businessCurve).curve;
    blendedCurveCache.set(customerId, blended);
    return blended;
  };

  const openInvoices: OpenInvoiceInput[] = [];
  let openReceivablesPaise = 0;

  for (const inv of activeInvoices) {
    if (inv.outstanding_paise <= 0) {
      continue;
    }
    openReceivablesPaise += inv.outstanding_paise;
    openInvoices.push({
      invoiceId: inv.invoice_id,
      customerId: inv.customer_id,
      issueDate: inv.issue_date,
      dueDate: inv.due_date,
      outstandingPaise: inv.outstanding_paise,
      survivalCurve: getCustomerCurve(inv.customer_id),
    });
  }

  openInvoices.sort((a, b) => a.invoiceId.localeCompare(b.invoiceId));

  // Only include future scheduled inflows/outflows strictly after asOfDate and within horizon
  // so receipts/payments already reflected in opening cash are never double-counted.
  const expectedInflows: ScheduledCashFlowInput[] = [];
  const expectedOutflows: ScheduledCashFlowInput[] = [];
  let openPayablesPaise = 0;

  for (const bill of params.bills) {
    if (bill.status !== "open" || bill.amount_paise <= 0) {
      continue;
    }
    if (bill.due_date > asOfDate && bill.due_date <= horizonEndDate) {
      openPayablesPaise += bill.amount_paise;
      expectedOutflows.push({
        id: `bill:${bill.id}`,
        date: bill.due_date,
        amountPaise: bill.amount_paise,
      });
    }
  }

  for (const flow of params.expectedFlows) {
    if (!flow.is_active || flow.amount_paise <= 0) {
      continue;
    }
    if (flow.expected_date > asOfDate && flow.expected_date <= horizonEndDate) {
      const item: ScheduledCashFlowInput = {
        id: `flow:${flow.id}`,
        date: flow.expected_date,
        amountPaise: flow.amount_paise,
      };
      if (flow.direction === "inflow") {
        expectedInflows.push(item);
      } else {
        openPayablesPaise += flow.amount_paise;
        expectedOutflows.push(item);
      }
    }
  }

  expectedInflows.sort((a, b) => a.id.localeCompare(b.id));
  expectedOutflows.sort((a, b) => a.id.localeCompare(b.id));

  if (openInvoices.length === 0 && expectedInflows.length === 0 && expectedOutflows.length === 0) {
    warnings.push(
      "No open invoices, bills, or scheduled cash flows found within the 8-week horizon.",
    );
  }

  const seed = hashSeed(`${params.orgId}:${asOfDate}`);
  const forecastInput: CashFlowForecastInput = {
    asOfDate,
    openingCashPaise,
    cashBufferPaise: params.cashBufferPaise,
    openInvoices,
    expectedInflows,
    expectedOutflows,
    options: {
      seed,
      horizonDays,
      simulations: DEFAULT_SIMULATIONS,
      rho: DEFAULT_RHO,
    },
  };

  const hashPayload = {
    engineVersion: ENGINE_VERSION,
    orgId: params.orgId,
    asOfDate,
    horizonDays,
    simulations: DEFAULT_SIMULATIONS,
    rho: DEFAULT_RHO,
    seed,
    openingCashPaise,
    cashAsOfDate,
    cashBufferPaise: params.cashBufferPaise,
    openInvoices: openInvoices.map((inv) => ({
      invoiceId: inv.invoiceId,
      customerId: inv.customerId,
      dueDate: inv.dueDate,
      outstandingPaise: inv.outstandingPaise,
    })),
    observations: observations
      .map((obs) => ({
        invoiceId: obs.invoiceId,
        customerId: obs.customerId,
        issueDate: obs.issueDate,
        dueDate: obs.dueDate,
        amountPaise: obs.amountPaise,
        outstandingPaise: obs.outstandingPaise,
        payments: obs.payments,
      }))
      .sort((a, b) => a.invoiceId.localeCompare(b.invoiceId)),
    expectedInflows,
    expectedOutflows,
  };

  const inputHash = createHash("sha256").update(JSON.stringify(hashPayload)).digest("hex");

  return {
    forecastInput,
    inputHash,
    engineVersion: ENGINE_VERSION,
    asOfDate,
    cashAsOfDate,
    missingOpeningCash,
    isCashBalanceStale,
    cashBalanceAgeDays,
    openInvoiceCount: openInvoices.length,
    openReceivablesPaise,
    openPayablesPaise,
    businessPaidInvoiceCount: businessCurve.paidInvoiceCount,
    customerPaidInvoiceCounts,
    observations,
    warnings,
  };
}
