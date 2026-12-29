import { DEFAULT_HORIZON_DAYS } from "@dueflow/engine";
import type { SupabaseClient } from "@supabase/supabase-js";
import { buildForecastInputs, getKolkataTodayIsoDate } from "@/lib/forecast/input-builder";
import { loadOrgFinancialSnapshot } from "@/lib/forecast/service";
import { evaluateCreditExposure, type CreditEvaluationResult } from "./engine";
import type { EvaluateCreditInput } from "./schemas";

export interface CreditCustomerOption {
  readonly customerId: string;
  readonly name: string;
  readonly externalRef: string | null;
  readonly creditTermsDays: number;
  readonly openInvoiceCount: number;
  readonly openOutstandingPaise: number;
}

export type EvaluateCreditOutcome =
  | {
      readonly status: "ready";
      readonly dataVersion: number;
      readonly evaluation: CreditEvaluationResult;
    }
  | { readonly status: "stale_data"; readonly message: string }
  | { readonly status: "error"; readonly message: string };

export async function loadCreditCustomers(
  supabase: SupabaseClient,
  orgId: string,
): Promise<CreditCustomerOption[]> {
  const [custRes, invRes] = await Promise.all([
    supabase
      .from("customers")
      .select("id, name, external_ref, credit_terms_days")
      .eq("org_id", orgId)
      .order("name", { ascending: true }),
    supabase
      .from("invoice_balances")
      .select("customer_id, outstanding_paise, voided_at")
      .eq("org_id", orgId),
  ]);

  if (custRes.error) {
    throw new Error(`Failed to load customers: ${custRes.error.message}`);
  }
  if (invRes.error) {
    throw new Error(`Failed to load open balances: ${invRes.error.message}`);
  }

  const openByCust = new Map<string, { count: number; outstanding: number }>();
  for (const inv of invRes.data ?? []) {
    if (inv.voided_at !== null || Number(inv.outstanding_paise) <= 0) continue;
    const cid = String(inv.customer_id);
    const prev = openByCust.get(cid) ?? { count: 0, outstanding: 0 };
    openByCust.set(cid, {
      count: prev.count + 1,
      outstanding: prev.outstanding + Number(inv.outstanding_paise),
    });
  }

  return (custRes.data ?? []).map((row) => {
    const customerId = String(row.id);
    const stats = openByCust.get(customerId);
    return {
      customerId,
      name: String(row.name),
      externalRef: typeof row.external_ref === "string" ? row.external_ref : null,
      creditTermsDays: Number(row.credit_terms_days ?? 30),
      openInvoiceCount: stats?.count ?? 0,
      openOutstandingPaise: stats?.outstanding ?? 0,
    };
  });
}

export async function evaluateOrgCreditDecision(params: {
  readonly supabase: SupabaseClient;
  readonly orgId: string;
  readonly cashBufferPaise: number;
  readonly input: EvaluateCreditInput;
  readonly asOfDate?: string;
}): Promise<EvaluateCreditOutcome> {
  const asOfDate = params.asOfDate ?? getKolkataTodayIsoDate();

  const { data: customerRow, error: custError } = await params.supabase
    .from("customers")
    .select("id, name")
    .eq("org_id", params.orgId)
    .eq("id", params.input.customerId)
    .maybeSingle();

  if (custError) {
    return {
      status: "error",
      message: "Unable to verify selected customer.",
    };
  }
  if (!customerRow) {
    return {
      status: "error",
      message: "Selected customer does not belong to the active organisation.",
    };
  }

  let snapshot = await loadOrgFinancialSnapshot(params.supabase, params.orgId, asOfDate);
  if (snapshot === null) {
    snapshot = await loadOrgFinancialSnapshot(params.supabase, params.orgId, asOfDate);
  }
  if (snapshot === null) {
    return {
      status: "stale_data",
      message: "Organisation financial data changed while loading. Please retry.",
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

  const evaluation = evaluateCreditExposure({
    baselineInput: built.forecastInput,
    observations: built.observations,
    customerId: String(customerRow.id),
    customerName: String(customerRow.name),
    proposedAmountPaise: params.input.proposedAmountPaise,
    proposedIssueDate: params.input.proposedIssueDate,
    proposedDueDate: params.input.proposedDueDate,
  });

  return {
    status: "ready",
    dataVersion: snapshot.dataVersion,
    evaluation,
  };
}
