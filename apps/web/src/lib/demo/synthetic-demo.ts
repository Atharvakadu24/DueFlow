import {
  DEFAULT_CHASE_PAYMENT_DAYS,
  DEFAULT_CHASE_SUCCESS_PROBABILITY,
  DEFAULT_HORIZON_DAYS,
  DEFAULT_RHO,
  addCalendarDays,
  blendSurvivalCurves,
  diffCalendarDays,
  estimateBusinessSurvivalCurve,
  estimateCustomerSurvivalCurve,
  prioritiseInvoiceChases,
  runCashFlowForecast,
  type InvoiceObservationInput,
  type OpenInvoiceInput,
  type PaymentEventInput,
  type ScheduledCashFlowInput,
  type SurvivalCurve,
  type WeeklyForecastPoint,
} from "@dueflow/engine";
import { generateSyntheticLedger, type SyntheticLedger } from "@dueflow/synth";

export const DEMO_AS_OF_DATE = "2026-12-15";
export const DEMO_START_DATE = "2026-06-01";
export const DEMO_SEED = 20261227;
export const DEMO_DEFAULT_OPENING_CASH_PAISE = 18_500_000; // ₹1,85,000
export const DEMO_DEFAULT_BUFFER_PAISE = 10_000_000; // ₹1,00,000
export const DEMO_DEFAULT_SIMULATIONS = 1500;

export interface DemoScenarioParams {
  readonly openingCashPaise?: number;
  readonly cashBufferPaise?: number;
  readonly biggestCustomerExtraDelayDays?: number;
  readonly chaseSuccessProbability?: number;
  readonly chasePaymentDays?: number;
  readonly simulations?: number;
  readonly whatIfInvoiceId?: string | null;
}

export interface DemoChaseItem {
  readonly rank: number;
  readonly invoiceId: string;
  readonly invoiceNumber: string;
  readonly customerName: string;
  readonly dueDate: string;
  readonly daysOverdue: number;
  readonly outstandingPaise: number;
  readonly marginalShortfallReductionPaise: number;
  readonly expectedShortfallAfterPaise: number;
}

export interface DemoWhatIfResult {
  readonly invoiceId: string;
  readonly invoiceNumber: string;
  readonly customerName: string;
  readonly outstandingPaise: number;
  readonly baselineExpectedShortfallPaise: number;
  readonly chasedExpectedShortfallPaise: number;
  readonly shortfallReductionPaise: number;
}

export interface DemoSimulationOutput {
  readonly asOfDate: string;
  readonly horizonDays: number;
  readonly simulations: number;
  readonly openingCashPaise: number;
  readonly cashBufferPaise: number;
  readonly biggestCustomerExtraDelayDays: number;
  readonly chaseSuccessProbability: number;
  readonly chasePaymentDays: number;
  readonly biggestCustomer: {
    readonly customerId: string;
    readonly customerName: string;
    readonly totalOutstandingPaise: number;
  };
  readonly totalOpenReceivablesPaise: number;
  readonly totalScheduledOutflowsPaise: number;
  readonly horizonBreachProbability: number;
  readonly expectedShortfallPaise: number;
  readonly weeklyForecast: readonly WeeklyForecastPoint[];
  readonly heroSamplePaths: readonly (readonly number[])[];
  readonly chaseItems: readonly DemoChaseItem[];
  readonly whatIfResult: DemoWhatIfResult | null;
  readonly ledgerStats: {
    readonly customerCount: number;
    readonly invoiceCount: number;
    readonly receiptCount: number;
  };
}

let cachedLedger: SyntheticLedger | null = null;

export function getDemoSyntheticLedger(): SyntheticLedger {
  if (cachedLedger) {
    return cachedLedger;
  }
  cachedLedger = generateSyntheticLedger({
    seed: DEMO_SEED,
    startDate: DEMO_START_DATE,
    observationDate: DEMO_AS_OF_DATE,
    customers: {
      mode: "counts",
      counts: {
        reliable: 6,
        frequently_delayed: 4,
        highly_variable: 3,
        low_history: 2,
      },
    },
    invoiceCountRange: { min: 4, max: 9 },
    invoiceAmountRangePaise: { min: 2_500_000, max: 14_000_000 },
    creditTermsDays: [15, 30, 45],
  });
  return cachedLedger;
}

function buildScheduledOutflows(asOfDate: string): ScheduledCashFlowInput[] {
  return [
    { id: "bill-gst-w1", date: addCalendarDays(asOfDate, 5), amountPaise: 6_500_000 },
    { id: "bill-raw-w2", date: addCalendarDays(asOfDate, 12), amountPaise: 14_000_000 },
    { id: "bill-payroll-w3", date: addCalendarDays(asOfDate, 17), amountPaise: 18_500_000 },
    { id: "bill-vendor-w4", date: addCalendarDays(asOfDate, 25), amountPaise: 11_000_000 },
    { id: "bill-rent-w5", date: addCalendarDays(asOfDate, 32), amountPaise: 5_500_000 },
    { id: "bill-raw-w6", date: addCalendarDays(asOfDate, 40), amountPaise: 12_500_000 },
    { id: "bill-payroll-w7", date: addCalendarDays(asOfDate, 48), amountPaise: 18_500_000 },
  ];
}

export function runSyntheticDemoScenario(params: DemoScenarioParams = {}): DemoSimulationOutput {
  const ledger = getDemoSyntheticLedger();
  const openingCashPaise = Math.max(
    0,
    Math.round(params.openingCashPaise ?? DEMO_DEFAULT_OPENING_CASH_PAISE),
  );
  const cashBufferPaise = Math.max(
    0,
    Math.round(params.cashBufferPaise ?? DEMO_DEFAULT_BUFFER_PAISE),
  );
  const extraDelay = Math.max(
    0,
    Math.min(45, Math.round(params.biggestCustomerExtraDelayDays ?? 0)),
  );
  const chaseSuccessProbability = Math.max(
    0,
    Math.min(1, params.chaseSuccessProbability ?? DEFAULT_CHASE_SUCCESS_PROBABILITY),
  );
  const chasePaymentDays = Math.max(
    1,
    Math.min(84, Math.round(params.chasePaymentDays ?? DEFAULT_CHASE_PAYMENT_DAYS)),
  );
  const simulations = Math.max(
    100,
    Math.min(5000, Math.round(params.simulations ?? DEMO_DEFAULT_SIMULATIONS)),
  );

  const receiptDateById = new Map(ledger.receipts.map((r) => [r.id, r.paymentDate]));
  const customerNameById = new Map(ledger.customers.map((c) => [c.id, c.name]));

  const paymentsByInvoice = new Map<string, PaymentEventInput[]>();
  for (const alloc of ledger.allocations) {
    const paymentDate = receiptDateById.get(alloc.receiptId);
    if (!paymentDate || alloc.amountPaise <= 0) continue;
    const list = paymentsByInvoice.get(alloc.invoiceId) ?? [];
    list.push({ paymentDate, amountPaise: alloc.amountPaise });
    paymentsByInvoice.set(alloc.invoiceId, list);
  }

  const observations: InvoiceObservationInput[] = ledger.invoices.map((inv) => {
    const rawPayments = [...(paymentsByInvoice.get(inv.id) ?? [])].sort(
      (a, b) => a.paymentDate.localeCompare(b.paymentDate) || a.amountPaise - b.amountPaise,
    );
    return {
      customerId: inv.customerId,
      invoiceId: inv.id,
      issueDate: inv.issueDate,
      dueDate: inv.dueDate,
      amountPaise: inv.amountPaise,
      payments: rawPayments,
      outstandingPaise: inv.outstandingPaise,
    };
  });

  const businessCurve = estimateBusinessSurvivalCurve(observations, {
    observationDate: DEMO_AS_OF_DATE,
  });

  const curveByCustomer = new Map<string, SurvivalCurve>();
  const getCurve = (customerId: string): SurvivalCurve => {
    const cached = curveByCustomer.get(customerId);
    if (cached) return cached;
    const custCurve = estimateCustomerSurvivalCurve(observations, customerId, {
      observationDate: DEMO_AS_OF_DATE,
    });
    const blended = blendSurvivalCurves(custCurve, businessCurve).curve;
    curveByCustomer.set(customerId, blended);
    return blended;
  };

  // Identify biggest customer by open outstanding balance
  const openByCustomer = new Map<string, number>();
  for (const inv of ledger.invoices) {
    if (inv.outstandingPaise > 0) {
      openByCustomer.set(
        inv.customerId,
        (openByCustomer.get(inv.customerId) ?? 0) + inv.outstandingPaise,
      );
    }
  }

  let biggestCustomerId = ledger.customers[0]?.id ?? "";
  let biggestCustomerOutstanding = -1;
  for (const [custId, total] of openByCustomer.entries()) {
    if (total > biggestCustomerOutstanding) {
      biggestCustomerOutstanding = total;
      biggestCustomerId = custId;
    }
  }

  const openInvoices: OpenInvoiceInput[] = [];
  const invoiceMetaById = new Map<
    string,
    { invoiceNumber: string; customerName: string; dueDate: string; outstandingPaise: number }
  >();
  let totalOpenReceivablesPaise = 0;

  for (const inv of ledger.invoices) {
    if (inv.outstandingPaise <= 0) continue;
    const dueDate =
      inv.customerId === biggestCustomerId && extraDelay > 0
        ? addCalendarDays(inv.dueDate, extraDelay)
        : inv.dueDate;
    const customerName = customerNameById.get(inv.customerId) ?? "Customer";

    totalOpenReceivablesPaise += inv.outstandingPaise;
    openInvoices.push({
      invoiceId: inv.id,
      customerId: inv.customerId,
      issueDate: inv.issueDate,
      dueDate,
      outstandingPaise: inv.outstandingPaise,
      survivalCurve: getCurve(inv.customerId),
    });
    invoiceMetaById.set(inv.id, {
      invoiceNumber: inv.id.toUpperCase(),
      customerName,
      dueDate,
      outstandingPaise: inv.outstandingPaise,
    });
  }

  const expectedOutflows = buildScheduledOutflows(DEMO_AS_OF_DATE);
  const totalScheduledOutflowsPaise = expectedOutflows.reduce((sum, f) => sum + f.amountPaise, 0);

  const simResult = runCashFlowForecast({
    asOfDate: DEMO_AS_OF_DATE,
    openingCashPaise,
    cashBufferPaise,
    openInvoices,
    expectedOutflows,
    options: {
      seed: DEMO_SEED,
      horizonDays: DEFAULT_HORIZON_DAYS,
      simulations,
      rho: DEFAULT_RHO,
    },
  });

  const prioritisation = prioritiseInvoiceChases({
    forecast: simResult,
    candidates: openInvoices.map((inv) => ({
      invoiceId: inv.invoiceId,
      outstandingPaise: inv.outstandingPaise,
    })),
    options: {
      chaseSuccessProbability,
      chasePaymentDays,
      maxSelections: 8,
    },
  });

  const chaseItems: DemoChaseItem[] = prioritisation.selectedInvoices.map((sel) => {
    const meta = invoiceMetaById.get(sel.invoiceId);
    const dueDate = meta?.dueDate ?? DEMO_AS_OF_DATE;
    const daysOverdue = Math.max(0, diffCalendarDays(DEMO_AS_OF_DATE, dueDate));
    return {
      rank: sel.rank,
      invoiceId: sel.invoiceId,
      invoiceNumber: meta?.invoiceNumber ?? sel.invoiceId,
      customerName: meta?.customerName ?? "Customer",
      dueDate,
      daysOverdue,
      outstandingPaise: sel.outstandingPaise,
      marginalShortfallReductionPaise: sel.marginalShortfallReductionPaise,
      expectedShortfallAfterPaise: sel.expectedShortfallAfterPaise,
    };
  });

  let whatIfResult: DemoWhatIfResult | null = null;
  if (params.whatIfInvoiceId) {
    const meta = invoiceMetaById.get(params.whatIfInvoiceId);
    if (meta) {
      const single = prioritiseInvoiceChases({
        forecast: simResult,
        candidates: [
          { invoiceId: params.whatIfInvoiceId, outstandingPaise: meta.outstandingPaise },
        ],
        options: {
          chaseSuccessProbability,
          chasePaymentDays,
          maxSelections: 1,
        },
      });
      const sel = single.selectedInvoices[0];
      whatIfResult = {
        invoiceId: params.whatIfInvoiceId,
        invoiceNumber: meta.invoiceNumber,
        customerName: meta.customerName,
        outstandingPaise: meta.outstandingPaise,
        baselineExpectedShortfallPaise: single.baselineExpectedShortfallPaise,
        chasedExpectedShortfallPaise:
          sel?.expectedShortfallAfterPaise ?? single.baselineExpectedShortfallPaise,
        shortfallReductionPaise: sel?.marginalShortfallReductionPaise ?? 0,
      };
    }
  }

  // Sample 12 weekly-sampled actual Monte Carlo paths (Day 0, 7, 14, ..., 56) for Hero animation
  const heroSamplePaths: number[][] = [];
  const pathCount = Math.min(12, simResult.dailyBalancePaths.length);
  for (let s = 0; s < pathCount; s++) {
    const path = simResult.dailyBalancePaths[s];
    if (!path) continue;
    const weeklyPts = [openingCashPaise];
    for (let w = 1; w <= 8; w++) {
      weeklyPts.push(path[w * 7 - 1] ?? openingCashPaise);
    }
    heroSamplePaths.push(weeklyPts);
  }

  return {
    asOfDate: DEMO_AS_OF_DATE,
    horizonDays: DEFAULT_HORIZON_DAYS,
    simulations,
    openingCashPaise,
    cashBufferPaise,
    biggestCustomerExtraDelayDays: extraDelay,
    chaseSuccessProbability,
    chasePaymentDays,
    biggestCustomer: {
      customerId: biggestCustomerId,
      customerName: customerNameById.get(biggestCustomerId) ?? "Customer",
      totalOutstandingPaise: Math.max(0, biggestCustomerOutstanding),
    },
    totalOpenReceivablesPaise,
    totalScheduledOutflowsPaise,
    horizonBreachProbability: simResult.horizonBreachProbability,
    expectedShortfallPaise: simResult.expectedShortfallPaise,
    weeklyForecast: simResult.weeklyForecast,
    heroSamplePaths,
    chaseItems,
    whatIfResult,
    ledgerStats: {
      customerCount: ledger.customers.length,
      invoiceCount: ledger.invoices.length,
      receiptCount: ledger.receipts.length,
    },
  };
}
