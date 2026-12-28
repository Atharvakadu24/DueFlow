import {
  DEFAULT_CHASE_PAYMENT_DAYS,
  DEFAULT_CHASE_SUCCESS_PROBABILITY,
  DEFAULT_HORIZON_DAYS,
  MAX_CHASE_CANDIDATES,
  diffCalendarDays,
  findFirstSupportedPaymentDelay,
  prioritiseInvoiceChases,
  runCashFlowForecast,
} from "@dueflow/engine";
import {
  buildForecastInputs,
  getKolkataTodayIsoDate,
  type DbBillRow,
  type DbCashBalanceRow,
  type DbExpectedFlowRow,
  type DbInvoiceBalanceRow,
  type DbPaymentAllocationRow,
} from "@/lib/forecast/input-builder";
import { loadOrgFinancialSnapshot, type ForecastSupabaseClient } from "@/lib/forecast/service";

export const MIN_HISTORICAL_PAID_INVOICES = 3;

export interface ChaseFollowUpSummary {
  readonly id: string;
  readonly channel: string;
  readonly outcome: string;
  readonly notes: string | null;
  readonly contactedAt: string;
}

export interface ChasePromiseSummary {
  readonly id: string;
  readonly promisedDate: string;
  readonly promisedAmountPaise: number;
  readonly status: string;
}

export interface ChaseQueueItem {
  readonly rank: number;
  readonly invoiceId: string;
  readonly invoiceNumber: string;
  readonly customerId: string;
  readonly customerName: string;
  readonly dueDate: string;
  readonly daysOverdue: number;
  readonly daysUntilDue: number;
  readonly outstandingPaise: number;
  readonly marginalShortfallReductionPaise: number;
  readonly expectedShortfallAfterPaise: number;
  readonly hasSufficientHistory: boolean;
  readonly customerPaidInvoiceCount: number;
  readonly estimatedMedianDaysFromAsOf: number | null;
  readonly priorityReason: string;
  readonly latestFollowUp: ChaseFollowUpSummary | null;
  readonly latestPromise: ChasePromiseSummary | null;
}

export interface ChaseQueueViewModel {
  readonly orgId: string;
  readonly asOfDate: string;
  readonly cashBufferPaise: number;
  readonly openingCashPaise: number;
  readonly baselineExpectedShortfallPaise: number;
  readonly baselineBreachProbability: number;
  readonly chaseSuccessProbability: number;
  readonly chasePaymentDays: number;
  readonly maxCandidatesConsidered: number;
  readonly totalEligibleOpenInvoices: number;
  readonly businessPaidInvoiceCount: number;
  readonly hasSufficientBusinessHistory: boolean;
  readonly items: readonly ChaseQueueItem[];
  readonly warnings: readonly string[];
}

export type LoadChaseQueueOutcome =
  | { readonly status: "ready"; readonly queue: ChaseQueueViewModel }
  | { readonly status: "stale_data"; readonly message: string }
  | { readonly status: "error"; readonly message: string };

export interface ChaseWhatIfResult {
  readonly invoiceId: string;
  readonly invoiceNumber: string;
  readonly customerName: string;
  readonly outstandingPaise: number;
  readonly chaseSuccessProbability: number;
  readonly chasePaymentDays: number;
  readonly baselineExpectedShortfallPaise: number;
  readonly chasedExpectedShortfallPaise: number;
  readonly shortfallReductionPaise: number;
}

function formatInrSimple(paise: number): string {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(paise / 100);
}

export function buildChaseQueueFromSnapshot(params: {
  readonly orgId: string;
  readonly cashBufferPaise: number;
  readonly latestCashBalance: DbCashBalanceRow | null;
  readonly invoiceBalances: readonly DbInvoiceBalanceRow[];
  readonly paymentAllocations: readonly DbPaymentAllocationRow[];
  readonly bills: readonly DbBillRow[];
  readonly expectedFlows: readonly DbExpectedFlowRow[];
  readonly invoiceNumbersById: ReadonlyMap<string, string>;
  readonly customerNamesById: ReadonlyMap<string, string>;
  readonly latestFollowUpsByInvoice: ReadonlyMap<string, ChaseFollowUpSummary>;
  readonly latestPromisesByInvoice: ReadonlyMap<string, ChasePromiseSummary>;
  readonly asOfDate?: string;
  readonly chaseSuccessProbability?: number;
  readonly chasePaymentDays?: number;
  readonly maxSelections?: number;
}): ChaseQueueViewModel {
  const asOfDate = params.asOfDate ?? getKolkataTodayIsoDate();
  const chaseSuccessProbability =
    params.chaseSuccessProbability ?? DEFAULT_CHASE_SUCCESS_PROBABILITY;
  const chasePaymentDays = params.chasePaymentDays ?? DEFAULT_CHASE_PAYMENT_DAYS;

  const built = buildForecastInputs({
    orgId: params.orgId,
    cashBufferPaise: params.cashBufferPaise,
    latestCashBalance: params.latestCashBalance,
    invoiceBalances: params.invoiceBalances,
    paymentAllocations: params.paymentAllocations,
    bills: params.bills,
    expectedFlows: params.expectedFlows,
    asOfDate,
    horizonDays: DEFAULT_HORIZON_DAYS,
  });

  const simResult = runCashFlowForecast(built.forecastInput);
  const warnings = [...built.warnings];
  const hasSufficientBusinessHistory =
    built.businessPaidInvoiceCount >= MIN_HISTORICAL_PAID_INVOICES;

  if (!hasSufficientBusinessHistory && built.openInvoiceCount > 0) {
    warnings.push(
      `Insufficient historical paid invoice data (${built.businessPaidInvoiceCount} paid invoice(s); at least ${MIN_HISTORICAL_PAID_INVOICES} recommended). Expected collection timing is uncalibrated.`,
    );
  }

  const openInvMap = new Map(built.forecastInput.openInvoices.map((inv) => [inv.invoiceId, inv]));
  const candidates = built.forecastInput.openInvoices.map((inv) => ({
    invoiceId: inv.invoiceId,
    outstandingPaise: inv.outstandingPaise,
    daysOverdue: Math.max(0, diffCalendarDays(asOfDate, inv.dueDate)),
  }));

  const prioritisation = prioritiseInvoiceChases({
    forecast: simResult,
    candidates,
    options: {
      chaseSuccessProbability,
      chasePaymentDays,
      maxSelections: params.maxSelections ?? MAX_CHASE_CANDIDATES,
    },
  });

  const rankedIds = new Set(prioritisation.selectedInvoices.map((r) => r.invoiceId));
  const lastShortfall =
    prioritisation.selectedInvoices[prioritisation.selectedInvoices.length - 1]
      ?.expectedShortfallAfterPaise ?? prioritisation.baselineExpectedShortfallPaise;

  const extraCashByInvoice = new Map<string, number>();
  for (const inv of built.forecastInput.openInvoices) {
    if (rankedIds.has(inv.invoiceId) || chasePaymentDays > DEFAULT_HORIZON_DAYS) {
      continue;
    }
    const offsets = simResult.sampledPaymentDayOffsetsByInvoice.get(inv.invoiceId);
    if (!offsets || offsets.length === 0) {
      continue;
    }
    let unpaidCount = 0;
    for (let s = 0; s < offsets.length; s++) {
      if (offsets[s] === -1) {
        unpaidCount += 1;
      }
    }
    const extraCash =
      (unpaidCount / offsets.length) * inv.outstandingPaise * chaseSuccessProbability;
    extraCashByInvoice.set(inv.invoiceId, extraCash);
  }

  const unrankedCandidates = built.forecastInput.openInvoices
    .filter((inv) => !rankedIds.has(inv.invoiceId))
    .sort((a, b) => {
      const extraA = extraCashByInvoice.get(a.invoiceId) ?? 0;
      const extraB = extraCashByInvoice.get(b.invoiceId) ?? 0;
      if (extraB !== extraA) return extraB - extraA;
      if (b.outstandingPaise !== a.outstandingPaise) return b.outstandingPaise - a.outstandingPaise;
      const overdueA = Math.max(0, diffCalendarDays(asOfDate, a.dueDate));
      const overdueB = Math.max(0, diffCalendarDays(asOfDate, b.dueDate));
      if (overdueB !== overdueA) return overdueB - overdueA;
      return a.invoiceId.localeCompare(b.invoiceId);
    });

  const combinedRanked = [
    ...prioritisation.selectedInvoices,
    ...unrankedCandidates.map((inv, idx) => ({
      rank: prioritisation.selectedInvoices.length + idx + 1,
      invoiceId: inv.invoiceId,
      outstandingPaise: inv.outstandingPaise,
      marginalShortfallReductionPaise: 0,
      expectedShortfallAfterPaise: lastShortfall,
    })),
  ];

  const items: ChaseQueueItem[] = combinedRanked.map((ranked) => {
    const openInv = openInvMap.get(ranked.invoiceId);
    const dueDate = openInv?.dueDate ?? asOfDate;
    const customerId = openInv?.customerId ?? "";
    const elapsedDelay = diffCalendarDays(asOfDate, dueDate);
    const daysOverdue = Math.max(0, elapsedDelay);
    const daysUntilDue = Math.max(0, -elapsedDelay);

    const customerPaidInvoiceCount = built.customerPaidInvoiceCounts[customerId] ?? 0;
    const hasSufficientHistory = hasSufficientBusinessHistory;

    let estimatedMedianDaysFromAsOf: number | null = null;
    if (hasSufficientHistory && openInv) {
      const medianResult = findFirstSupportedPaymentDelay(openInv.survivalCurve, elapsedDelay, 0.5);
      if (medianResult.supported && medianResult.delayDays !== null) {
        estimatedMedianDaysFromAsOf = Math.max(1, medianResult.delayDays - elapsedDelay);
      }
    }

    const pctProb = Math.round(chaseSuccessProbability * 100);
    const priorityReason =
      ranked.marginalShortfallReductionPaise > 0
        ? `Ranked #${ranked.rank}: chasing is projected to reduce expected cash shortfall by ${formatInrSimple(ranked.marginalShortfallReductionPaise)} on ${formatInrSimple(ranked.outstandingPaise)} outstanding (at ${pctProb}% chase-success, ${chasePaymentDays}d settlement assumption).`
        : `Ranked #${ranked.rank}: no additional shortfall reduction projected under current cash buffer and ${DEFAULT_HORIZON_DAYS}-day horizon assumptions.`;

    return {
      rank: ranked.rank,
      invoiceId: ranked.invoiceId,
      invoiceNumber: params.invoiceNumbersById.get(ranked.invoiceId) ?? ranked.invoiceId,
      customerId,
      customerName: params.customerNamesById.get(customerId) ?? "Unknown Customer",
      dueDate,
      daysOverdue,
      daysUntilDue,
      outstandingPaise: ranked.outstandingPaise,
      marginalShortfallReductionPaise: ranked.marginalShortfallReductionPaise,
      expectedShortfallAfterPaise: ranked.expectedShortfallAfterPaise,
      hasSufficientHistory,
      customerPaidInvoiceCount,
      estimatedMedianDaysFromAsOf,
      priorityReason,
      latestFollowUp: params.latestFollowUpsByInvoice.get(ranked.invoiceId) ?? null,
      latestPromise: params.latestPromisesByInvoice.get(ranked.invoiceId) ?? null,
    };
  });

  return {
    orgId: params.orgId,
    asOfDate,
    cashBufferPaise: params.cashBufferPaise,
    openingCashPaise: built.forecastInput.openingCashPaise,
    baselineExpectedShortfallPaise: prioritisation.baselineExpectedShortfallPaise,
    baselineBreachProbability: simResult.horizonBreachProbability,
    chaseSuccessProbability,
    chasePaymentDays,
    maxCandidatesConsidered: MAX_CHASE_CANDIDATES,
    totalEligibleOpenInvoices: built.openInvoiceCount,
    businessPaidInvoiceCount: built.businessPaidInvoiceCount,
    hasSufficientBusinessHistory,
    items,
    warnings,
  };
}

async function loadChaseMetadata(
  supabase: ForecastSupabaseClient,
  orgId: string,
): Promise<{
  invoiceNumbersById: Map<string, string>;
  customerNamesById: Map<string, string>;
  latestFollowUpsByInvoice: Map<string, ChaseFollowUpSummary>;
  latestPromisesByInvoice: Map<string, ChasePromiseSummary>;
}> {
  const [invNumRes, custRes, followRes, promiseRes] = await Promise.all([
    supabase.from("invoice_balances").select("invoice_id, invoice_number").eq("org_id", orgId),
    supabase.from("customers").select("id, name").eq("org_id", orgId),
    supabase
      .from("follow_ups")
      .select("id, invoice_id, channel, outcome, notes, contacted_at")
      .eq("org_id", orgId)
      .order("contacted_at", { ascending: false }),
    supabase
      .from("promises")
      .select("id, invoice_id, promised_date, promised_amount_paise, status, created_at")
      .eq("org_id", orgId)
      .order("created_at", { ascending: false }),
  ]);

  if (invNumRes.error || custRes.error || followRes.error || promiseRes.error) {
    throw new Error("Failed to load chase queue metadata.");
  }

  const invoiceNumbersById = new Map<string, string>();
  for (const row of invNumRes.data ?? []) {
    invoiceNumbersById.set(String(row.invoice_id), String(row.invoice_number));
  }

  const customerNamesById = new Map<string, string>();
  for (const row of custRes.data ?? []) {
    customerNamesById.set(String(row.id), String(row.name));
  }

  const latestFollowUpsByInvoice = new Map<string, ChaseFollowUpSummary>();
  for (const row of followRes.data ?? []) {
    const invId = String(row.invoice_id);
    if (!latestFollowUpsByInvoice.has(invId)) {
      latestFollowUpsByInvoice.set(invId, {
        id: String(row.id),
        channel: String(row.channel),
        outcome: String(row.outcome),
        notes: row.notes ? String(row.notes) : null,
        contactedAt: String(row.contacted_at),
      });
    }
  }

  const latestPromisesByInvoice = new Map<string, ChasePromiseSummary>();
  for (const row of promiseRes.data ?? []) {
    const invId = String(row.invoice_id);
    if (!latestPromisesByInvoice.has(invId)) {
      latestPromisesByInvoice.set(invId, {
        id: String(row.id),
        promisedDate: String(row.promised_date),
        promisedAmountPaise: Number(row.promised_amount_paise),
        status: String(row.status),
      });
    }
  }

  return {
    invoiceNumbersById,
    customerNamesById,
    latestFollowUpsByInvoice,
    latestPromisesByInvoice,
  };
}

export async function loadOrgChaseQueueWithClient(params: {
  readonly supabase: ForecastSupabaseClient;
  readonly orgId: string;
  readonly cashBufferPaise: number;
  readonly asOfDate?: string;
  readonly chaseSuccessProbability?: number;
  readonly chasePaymentDays?: number;
}): Promise<LoadChaseQueueOutcome> {
  const asOfDate = params.asOfDate ?? getKolkataTodayIsoDate();

  let snapshot = null;
  let meta;
  try {
    snapshot = await loadOrgFinancialSnapshot(params.supabase, params.orgId, asOfDate);
    if (snapshot === null) {
      snapshot = await loadOrgFinancialSnapshot(params.supabase, params.orgId, asOfDate);
    }
    if (snapshot !== null) {
      meta = await loadChaseMetadata(params.supabase, params.orgId);
    }
  } catch {
    return {
      status: "error",
      message: "Unable to load invoice chase queue for this organisation.",
    };
  }

  if (snapshot === null || !meta) {
    return {
      status: "stale_data",
      message:
        "Organisation financial data was updated while loading the chase queue. Refresh to retry.",
    };
  }

  const queue = buildChaseQueueFromSnapshot({
    orgId: params.orgId,
    cashBufferPaise: params.cashBufferPaise,
    latestCashBalance: snapshot.latestCashBalance,
    invoiceBalances: snapshot.invoiceBalances,
    paymentAllocations: snapshot.paymentAllocations,
    bills: snapshot.bills,
    expectedFlows: snapshot.expectedFlows,
    invoiceNumbersById: meta.invoiceNumbersById,
    customerNamesById: meta.customerNamesById,
    latestFollowUpsByInvoice: meta.latestFollowUpsByInvoice,
    latestPromisesByInvoice: meta.latestPromisesByInvoice,
    asOfDate,
    chaseSuccessProbability: params.chaseSuccessProbability,
    chasePaymentDays: params.chasePaymentDays,
  });

  return { status: "ready", queue };
}

export async function evaluateChaseWhatIfWithClient(params: {
  readonly supabase: ForecastSupabaseClient;
  readonly orgId: string;
  readonly cashBufferPaise: number;
  readonly invoiceId: string;
  readonly chaseSuccessProbability: number;
  readonly chasePaymentDays: number;
  readonly asOfDate?: string;
}): Promise<
  | { readonly ok: true; readonly result: ChaseWhatIfResult }
  | { readonly ok: false; readonly error: string }
> {
  const outcome = await loadOrgChaseQueueWithClient({
    supabase: params.supabase,
    orgId: params.orgId,
    cashBufferPaise: params.cashBufferPaise,
    asOfDate: params.asOfDate,
    chaseSuccessProbability: params.chaseSuccessProbability,
    chasePaymentDays: params.chasePaymentDays,
  });

  if (outcome.status !== "ready") {
    return { ok: false, error: outcome.message };
  }

  const target = outcome.queue.items.find((item) => item.invoiceId === params.invoiceId);
  if (!target) {
    return {
      ok: false,
      error: "Invoice is not eligible for chase evaluation in the active organisation.",
    };
  }

  // Evaluate isolated single-invoice impact against baseline without mutating any DB state.
  const asOfDate = params.asOfDate ?? getKolkataTodayIsoDate();
  const snapshot = await loadOrgFinancialSnapshot(params.supabase, params.orgId, asOfDate);
  if (!snapshot) {
    return { ok: false, error: "Financial data changed during what-if calculation. Retry." };
  }

  const built = buildForecastInputs({
    orgId: params.orgId,
    cashBufferPaise: params.cashBufferPaise,
    latestCashBalance: snapshot.latestCashBalance,
    invoiceBalances: snapshot.invoiceBalances,
    paymentAllocations: snapshot.paymentAllocations,
    bills: snapshot.bills,
    expectedFlows: snapshot.expectedFlows,
    asOfDate,
    horizonDays: DEFAULT_HORIZON_DAYS,
  });

  const simResult = runCashFlowForecast(built.forecastInput);
  const single = prioritiseInvoiceChases({
    forecast: simResult,
    candidates: [{ invoiceId: target.invoiceId, outstandingPaise: target.outstandingPaise }],
    options: {
      chaseSuccessProbability: params.chaseSuccessProbability,
      chasePaymentDays: params.chasePaymentDays,
      maxSelections: 1,
    },
  });

  const selected = single.selectedInvoices[0];
  const chasedExpectedShortfallPaise =
    selected?.expectedShortfallAfterPaise ?? single.baselineExpectedShortfallPaise;
  const shortfallReductionPaise = selected?.marginalShortfallReductionPaise ?? 0;

  return {
    ok: true,
    result: {
      invoiceId: target.invoiceId,
      invoiceNumber: target.invoiceNumber,
      customerName: target.customerName,
      outstandingPaise: target.outstandingPaise,
      chaseSuccessProbability: params.chaseSuccessProbability,
      chasePaymentDays: params.chasePaymentDays,
      baselineExpectedShortfallPaise: single.baselineExpectedShortfallPaise,
      chasedExpectedShortfallPaise,
      shortfallReductionPaise,
    },
  };
}
