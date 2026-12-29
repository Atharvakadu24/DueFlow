import { addCalendarDays, diffCalendarDays } from "@dueflow/engine";

export type PaymentTrendStatus = "improving" | "stable" | "slowing_down" | "insufficient_history";

export interface SnapshotInvoiceRow {
  readonly invoiceId: string;
  readonly customerId: string;
  readonly invoiceNumber: string;
  readonly issueDate: string;
  readonly dueDate: string;
  readonly amountPaise: number;
  readonly outstandingPaise: number;
  readonly voidedAt: string | null;
}

export interface SnapshotAllocationRow {
  readonly invoiceId: string;
  readonly amountPaise: number;
  readonly paymentDate: string;
}

export interface SnapshotOpenInvoiceItem {
  readonly invoiceId: string;
  readonly invoiceNumber: string;
  readonly dueDate: string;
  readonly outstandingPaise: number;
  readonly isOverdue: boolean;
}

export interface PaymentTrendDetail {
  readonly windowDays: number;
  readonly recentCount: number;
  readonly earlierCount: number;
  readonly recentMedianDelayDays: number | null;
  readonly earlierMedianDelayDays: number | null;
  readonly recentStartDate: string;
  readonly recentEndDate: string;
  readonly earlierStartDate: string;
  readonly earlierEndDate: string;
}

export interface CustomerPaymentSnapshot {
  readonly customerId: string;
  readonly asOfDate: string;
  readonly totalOutstandingPaise: number;
  readonly overduePaise: number;
  readonly notYetDuePaise: number;
  readonly openInvoiceCount: number;
  readonly overdueInvoiceCount: number;
  readonly settledInvoiceCount: number;
  readonly typicalDelayDays: number | null;
  readonly trend: PaymentTrendStatus;
  readonly trendDetail: PaymentTrendDetail;
  readonly openInvoices: readonly SnapshotOpenInvoiceItem[];
}

export const MIN_SETTLED_FOR_DELAY = 2;
export const TREND_WINDOW_DAYS = 90;
export const MIN_SETTLED_PER_TREND_WINDOW = 2;
export const TREND_THRESHOLD_DAYS = 3;

export function computeMedianInteger(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) {
    return sorted[mid] ?? null;
  }
  const left = sorted[mid - 1] ?? 0;
  const right = sorted[mid] ?? 0;
  return Math.round((left + right) / 2);
}

export function computeCustomerPaymentSnapshot(params: {
  readonly customerId: string;
  readonly asOfDate: string;
  readonly invoices: readonly SnapshotInvoiceRow[];
  readonly allocationsByInvoice: ReadonlyMap<string, readonly SnapshotAllocationRow[]>;
}): CustomerPaymentSnapshot {
  const { customerId, asOfDate, invoices, allocationsByInvoice } = params;

  let totalOutstandingPaise = 0;
  let overduePaise = 0;
  let notYetDuePaise = 0;
  let openInvoiceCount = 0;
  let overdueInvoiceCount = 0;
  const openInvoices: SnapshotOpenInvoiceItem[] = [];

  const settledDelays: { settlementDate: string; delayDays: number }[] = [];

  for (const inv of invoices) {
    if (inv.customerId !== customerId || inv.voidedAt !== null) {
      continue;
    }

    if (inv.outstandingPaise > 0) {
      openInvoiceCount += 1;
      totalOutstandingPaise += inv.outstandingPaise;
      const isOverdue = inv.dueDate < asOfDate;
      if (isOverdue) {
        overdueInvoiceCount += 1;
        overduePaise += inv.outstandingPaise;
      } else {
        notYetDuePaise += inv.outstandingPaise;
      }
      openInvoices.push({
        invoiceId: inv.invoiceId,
        invoiceNumber: inv.invoiceNumber,
        dueDate: inv.dueDate,
        outstandingPaise: inv.outstandingPaise,
        isOverdue,
      });
      continue;
    }

    // Fully settled invoice (outstandingPaise === 0): requires at least one allocation.
    const allocs = allocationsByInvoice.get(inv.invoiceId);
    if (!allocs || allocs.length === 0) {
      continue;
    }

    let latestPaymentDate = allocs[0]?.paymentDate ?? "";
    for (const a of allocs) {
      if (a.paymentDate > latestPaymentDate) {
        latestPaymentDate = a.paymentDate;
      }
    }
    if (!latestPaymentDate) {
      continue;
    }

    const delayDays = diffCalendarDays(latestPaymentDate, inv.dueDate);
    settledDelays.push({ settlementDate: latestPaymentDate, delayDays });
  }

  openInvoices.sort((a, b) => a.dueDate.localeCompare(b.dueDate));

  const settledInvoiceCount = settledDelays.length;
  const typicalDelayDays =
    settledInvoiceCount >= MIN_SETTLED_FOR_DELAY
      ? computeMedianInteger(settledDelays.map((s) => s.delayDays))
      : null;

  // Trend: recent 90 days vs prior 90 days by settlement date
  const recentEndDate = asOfDate;
  const recentStartDate = addCalendarDays(asOfDate, -(TREND_WINDOW_DAYS - 1));
  const earlierEndDate = addCalendarDays(recentStartDate, -1);
  const earlierStartDate = addCalendarDays(earlierEndDate, -(TREND_WINDOW_DAYS - 1));

  const recentDelays: number[] = [];
  const earlierDelays: number[] = [];

  for (const s of settledDelays) {
    if (s.settlementDate >= recentStartDate && s.settlementDate <= recentEndDate) {
      recentDelays.push(s.delayDays);
    } else if (s.settlementDate >= earlierStartDate && s.settlementDate <= earlierEndDate) {
      earlierDelays.push(s.delayDays);
    }
  }

  const recentMedianDelayDays = computeMedianInteger(recentDelays);
  const earlierMedianDelayDays = computeMedianInteger(earlierDelays);

  let trend: PaymentTrendStatus = "insufficient_history";
  if (
    recentDelays.length >= MIN_SETTLED_PER_TREND_WINDOW &&
    earlierDelays.length >= MIN_SETTLED_PER_TREND_WINDOW &&
    recentMedianDelayDays !== null &&
    earlierMedianDelayDays !== null
  ) {
    const delta = recentMedianDelayDays - earlierMedianDelayDays;
    if (delta <= -TREND_THRESHOLD_DAYS) {
      trend = "improving";
    } else if (delta >= TREND_THRESHOLD_DAYS) {
      trend = "slowing_down";
    } else {
      trend = "stable";
    }
  }

  return {
    customerId,
    asOfDate,
    totalOutstandingPaise,
    overduePaise,
    notYetDuePaise,
    openInvoiceCount,
    overdueInvoiceCount,
    settledInvoiceCount,
    typicalDelayDays,
    trend,
    trendDetail: {
      windowDays: TREND_WINDOW_DAYS,
      recentCount: recentDelays.length,
      earlierCount: earlierDelays.length,
      recentMedianDelayDays,
      earlierMedianDelayDays,
      recentStartDate,
      recentEndDate,
      earlierStartDate,
      earlierEndDate,
    },
    openInvoices,
  };
}
