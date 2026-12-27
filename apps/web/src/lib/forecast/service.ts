import {
  DEFAULT_HORIZON_DAYS,
  DEFAULT_RHO,
  DEFAULT_SIMULATIONS,
  ENGINE_VERSION,
  runCashFlowForecast,
  type WeeklyForecastPoint,
} from "@dueflow/engine";
import { hasMinimumRole, type OrgRole } from "@/lib/auth/org-context";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  buildForecastInputs,
  getKolkataTodayIsoDate,
  type DbBillRow,
  type DbCashBalanceRow,
  type DbExpectedFlowRow,
  type DbInvoiceBalanceRow,
  type DbPaymentAllocationRow,
} from "./input-builder";

export interface ForecastViewModel {
  readonly runId: string | null;
  readonly orgId: string;
  readonly asOfDate: string;
  readonly horizonDays: number;
  readonly simulations: number;
  readonly rho: number;
  readonly seed: number;
  readonly engineVersion: string;
  readonly dataVersion: number;
  readonly inputHash: string;
  readonly reusedFromCache: boolean;
  readonly persisted: boolean;
  readonly openingCashPaise: number;
  readonly cashAsOfDate: string | null;
  readonly cashBufferPaise: number;
  readonly missingOpeningCash: boolean;
  readonly isCashBalanceStale: boolean;
  readonly cashBalanceAgeDays: number | null;
  readonly horizonBreachProbability: number;
  readonly expectedShortfallPaise: number;
  readonly openInvoiceCount: number;
  readonly openReceivablesPaise: number;
  readonly openPayablesPaise: number;
  readonly weeklyForecast: readonly WeeklyForecastPoint[];
  readonly warnings: readonly string[];
  readonly createdAt: string;
}

export type LoadForecastOutcome =
  | { readonly status: "ready"; readonly forecast: ForecastViewModel }
  | { readonly status: "stale_data"; readonly message: string }
  | { readonly status: "error"; readonly message: string };

export interface OrgDataSnapshot {
  readonly dataVersion: number;
  readonly latestCashBalance: DbCashBalanceRow | null;
  readonly invoiceBalances: readonly DbInvoiceBalanceRow[];
  readonly paymentAllocations: readonly DbPaymentAllocationRow[];
  readonly bills: readonly DbBillRow[];
  readonly expectedFlows: readonly DbExpectedFlowRow[];
}

export type ForecastSupabaseClient = Pick<
  Awaited<ReturnType<typeof createSupabaseServerClient>>,
  "from"
>;

async function fetchDataVersion(
  supabase: ForecastSupabaseClient,
  orgId: string,
): Promise<number | null> {
  const { data, error } = await supabase
    .from("organisations")
    .select("data_version")
    .eq("id", orgId)
    .maybeSingle();

  if (error || !data || typeof data.data_version !== "number") {
    return null;
  }
  return data.data_version;
}

export async function loadOrgFinancialSnapshot(
  supabase: ForecastSupabaseClient,
  orgId: string,
  asOfDate: string,
): Promise<OrgDataSnapshot | null> {
  const versionBefore = await fetchDataVersion(supabase, orgId);
  if (versionBefore === null) {
    return null;
  }

  const [cashRes, invRes, allocRes, billsRes, flowsRes] = await Promise.all([
    supabase
      .from("cash_balances")
      .select("as_of_date, balance_paise")
      .eq("org_id", orgId)
      .lte("as_of_date", asOfDate)
      .order("as_of_date", { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from("invoice_balances")
      .select(
        "invoice_id, customer_id, issue_date, due_date, amount_paise, outstanding_paise, voided_at",
      )
      .eq("org_id", orgId),
    supabase
      .from("payment_allocations")
      .select("invoice_id, amount_paise, payments!inner(payment_date)")
      .eq("org_id", orgId),
    supabase
      .from("bills")
      .select("id, due_date, amount_paise, status")
      .eq("org_id", orgId)
      .eq("status", "open"),
    supabase
      .from("expected_flows")
      .select("id, direction, expected_date, amount_paise, is_active")
      .eq("org_id", orgId)
      .eq("is_active", true),
  ]);

  if (cashRes.error || invRes.error || allocRes.error || billsRes.error || flowsRes.error) {
    throw new Error("Failed to load organisation financial records for forecasting.");
  }

  const versionAfter = await fetchDataVersion(supabase, orgId);
  if (versionAfter === null || versionAfter !== versionBefore) {
    return null;
  }

  const latestCashBalance = cashRes.data
    ? {
        as_of_date: String(cashRes.data.as_of_date),
        balance_paise: Number(cashRes.data.balance_paise),
      }
    : null;

  const invoiceBalances: DbInvoiceBalanceRow[] = (invRes.data ?? []).map((row) => ({
    invoice_id: String(row.invoice_id),
    customer_id: String(row.customer_id),
    issue_date: String(row.issue_date),
    due_date: String(row.due_date),
    amount_paise: Number(row.amount_paise),
    outstanding_paise: Number(row.outstanding_paise),
    voided_at: row.voided_at ? String(row.voided_at) : null,
  }));

  const paymentAllocations: DbPaymentAllocationRow[] = (allocRes.data ?? []).map((row) => {
    const payRaw = (row as { payments?: { payment_date?: unknown } | { payment_date?: unknown }[] })
      .payments;
    const payObj = Array.isArray(payRaw) ? payRaw[0] : payRaw;
    return {
      invoice_id: String(row.invoice_id),
      amount_paise: Number(row.amount_paise),
      payment_date: String(payObj?.payment_date ?? ""),
    };
  });

  const bills: DbBillRow[] = (billsRes.data ?? []).map((row) => ({
    id: String(row.id),
    due_date: String(row.due_date),
    amount_paise: Number(row.amount_paise),
    status: String(row.status),
  }));

  const expectedFlows: DbExpectedFlowRow[] = (flowsRes.data ?? []).map((row) => ({
    id: String(row.id),
    direction: row.direction === "inflow" ? "inflow" : "outflow",
    expected_date: String(row.expected_date),
    amount_paise: Number(row.amount_paise),
    is_active: Boolean(row.is_active),
  }));

  return {
    dataVersion: versionAfter,
    latestCashBalance,
    invoiceBalances,
    paymentAllocations,
    bills,
    expectedFlows,
  };
}

export async function loadAndRunOrgForecastWithClient(params: {
  readonly supabase: ForecastSupabaseClient;
  readonly orgId: string;
  readonly userId: string;
  readonly role: OrgRole;
  readonly cashBufferPaise: number;
  readonly asOfDate?: string;
}): Promise<LoadForecastOutcome> {
  const asOfDate = params.asOfDate ?? getKolkataTodayIsoDate();
  let snapshot: OrgDataSnapshot | null = null;
  try {
    snapshot = await loadOrgFinancialSnapshot(params.supabase, params.orgId, asOfDate);
    if (snapshot === null) {
      // Retry once if organisation data_version changed mid-load (e.g. concurrent import commit).
      snapshot = await loadOrgFinancialSnapshot(params.supabase, params.orgId, asOfDate);
    }
  } catch {
    return {
      status: "error",
      message: "Unable to load financial data for cash-flow forecasting.",
    };
  }

  if (snapshot === null) {
    return {
      status: "stale_data",
      message:
        "Organisation financial data was updated while loading the forecast. Refresh to retry.",
    };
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

  // Check for an existing cached forecast_run matching input_hash and engine_version.
  const { data: cachedRun, error: cacheError } = await params.supabase
    .from("forecast_runs")
    .select(
      "id, as_of_date, horizon_days, simulations, seed, rho, opening_cash_paise, cash_buffer_paise, horizon_breach_probability, expected_shortfall_paise, summary_payload, data_version, created_at",
    )
    .eq("org_id", params.orgId)
    .eq("input_hash", built.inputHash)
    .eq("engine_version", ENGINE_VERSION)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (!cacheError && cachedRun) {
    const payload = (cachedRun.summary_payload ?? {}) as Record<string, unknown>;
    const weeklyForecast = Array.isArray(payload.weeklyForecast)
      ? (payload.weeklyForecast as WeeklyForecastPoint[])
      : [];
    return {
      status: "ready",
      forecast: {
        runId: String(cachedRun.id),
        orgId: params.orgId,
        asOfDate: String(cachedRun.as_of_date),
        horizonDays: Number(cachedRun.horizon_days),
        simulations: Number(cachedRun.simulations),
        rho: Number(cachedRun.rho),
        seed: Number(cachedRun.seed),
        engineVersion: ENGINE_VERSION,
        dataVersion: Number(cachedRun.data_version ?? snapshot.dataVersion),
        inputHash: built.inputHash,
        reusedFromCache: true,
        persisted: true,
        openingCashPaise: Number(cachedRun.opening_cash_paise),
        cashAsOfDate: built.cashAsOfDate,
        cashBufferPaise: Number(cachedRun.cash_buffer_paise),
        missingOpeningCash: built.missingOpeningCash,
        isCashBalanceStale: built.isCashBalanceStale,
        cashBalanceAgeDays: built.cashBalanceAgeDays,
        horizonBreachProbability: Number(cachedRun.horizon_breach_probability),
        expectedShortfallPaise: Number(cachedRun.expected_shortfall_paise),
        openInvoiceCount: built.openInvoiceCount,
        openReceivablesPaise: built.openReceivablesPaise,
        openPayablesPaise: built.openPayablesPaise,
        weeklyForecast,
        warnings: built.warnings,
        createdAt: String(cachedRun.created_at),
      },
    };
  }

  // Run pure engine simulation.
  const simResult = runCashFlowForecast(built.forecastInput);
  const summaryPayload = {
    weeklyForecast: simResult.weeklyForecast,
    warnings: built.warnings,
    openInvoiceCount: built.openInvoiceCount,
    openReceivablesPaise: built.openReceivablesPaise,
    openPayablesPaise: built.openPayablesPaise,
    cashAsOfDate: built.cashAsOfDate,
  };

  let runId: string | null = null;
  let persisted = false;
  let createdAt = new Date().toISOString();

  if (hasMinimumRole(params.role, "accounts")) {
    const { data: inserted, error: insertError } = await params.supabase
      .from("forecast_runs")
      .insert({
        org_id: params.orgId,
        as_of_date: simResult.asOfDate,
        horizon_days: simResult.horizonDays,
        simulations: simResult.simulations,
        seed: simResult.seed,
        rho: Number(simResult.rho.toFixed(4)),
        opening_cash_paise: simResult.openingCashPaise,
        cash_buffer_paise: simResult.cashBufferPaise,
        horizon_breach_probability: Number(simResult.horizonBreachProbability.toFixed(5)),
        expected_shortfall_paise: simResult.expectedShortfallPaise,
        summary_payload: summaryPayload,
        input_hash: built.inputHash,
        engine_version: ENGINE_VERSION,
        data_version: snapshot.dataVersion,
        created_by: params.userId,
      })
      .select("id, created_at")
      .single();

    if (!insertError && inserted) {
      runId = String(inserted.id);
      createdAt = String(inserted.created_at);
      persisted = true;
    }
  }

  return {
    status: "ready",
    forecast: {
      runId,
      orgId: params.orgId,
      asOfDate: simResult.asOfDate,
      horizonDays: simResult.horizonDays ?? DEFAULT_HORIZON_DAYS,
      simulations: simResult.simulations ?? DEFAULT_SIMULATIONS,
      rho: simResult.rho ?? DEFAULT_RHO,
      seed: simResult.seed,
      engineVersion: ENGINE_VERSION,
      dataVersion: snapshot.dataVersion,
      inputHash: built.inputHash,
      reusedFromCache: false,
      persisted,
      openingCashPaise: simResult.openingCashPaise,
      cashAsOfDate: built.cashAsOfDate,
      cashBufferPaise: simResult.cashBufferPaise,
      missingOpeningCash: built.missingOpeningCash,
      isCashBalanceStale: built.isCashBalanceStale,
      cashBalanceAgeDays: built.cashBalanceAgeDays,
      horizonBreachProbability: simResult.horizonBreachProbability,
      expectedShortfallPaise: simResult.expectedShortfallPaise,
      openInvoiceCount: built.openInvoiceCount,
      openReceivablesPaise: built.openReceivablesPaise,
      openPayablesPaise: built.openPayablesPaise,
      weeklyForecast: simResult.weeklyForecast,
      warnings: built.warnings,
      createdAt,
    },
  };
}
