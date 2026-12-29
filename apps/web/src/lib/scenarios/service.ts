import { DEFAULT_HORIZON_DAYS, ENGINE_VERSION } from "@dueflow/engine";
import type { SupabaseClient } from "@supabase/supabase-js";
import { buildForecastInputs, getKolkataTodayIsoDate } from "@/lib/forecast/input-builder";
import { loadOrgFinancialSnapshot } from "@/lib/forecast/service";
import { runScenarioAgainstBaseline, type ScenarioComparisonResult } from "./engine";
import { scenarioAssumptionSchema, type ScenarioAssumption } from "./schemas";

export interface StoredScenarioResult {
  readonly dataVersion: number;
  readonly engineVersion: string;
  readonly ranAt: string;
  readonly comparison: ScenarioComparisonResult;
}

export interface ScenarioRecord {
  readonly id: string;
  readonly orgId: string;
  readonly name: string;
  readonly description: string;
  readonly assumptions: readonly ScenarioAssumption[];
  readonly lastResult: StoredScenarioResult | null;
  readonly createdBy: string;
  readonly version: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface ScenarioStudioCustomer {
  readonly customerId: string;
  readonly name: string;
  readonly externalRef: string | null;
  readonly openInvoiceCount: number;
  readonly openOutstandingPaise: number;
}

export interface ScenarioStudioOpenInvoice {
  readonly invoiceId: string;
  readonly invoiceNumber: string;
  readonly customerId: string;
  readonly customerName: string;
  readonly dueDate: string;
  readonly outstandingPaise: number;
}

export interface ScenarioStudioData {
  readonly scenarios: readonly ScenarioRecord[];
  readonly customers: readonly ScenarioStudioCustomer[];
  readonly openInvoices: readonly ScenarioStudioOpenInvoice[];
  readonly currentDataVersion: number;
}

export type EvaluateScenarioOutcome =
  | {
      readonly status: "ready";
      readonly dataVersion: number;
      readonly engineVersion: string;
      readonly ranAt: string;
      readonly comparison: ScenarioComparisonResult;
    }
  | { readonly status: "stale_data"; readonly message: string }
  | { readonly status: "error"; readonly message: string };

function parseAssumptions(raw: unknown): ScenarioAssumption[] {
  if (!Array.isArray(raw)) return [];
  const parsed: ScenarioAssumption[] = [];
  for (const item of raw) {
    const res = scenarioAssumptionSchema.safeParse(item);
    if (res.success) {
      parsed.push(res.data);
    }
  }
  return parsed;
}

function parseLastResult(raw: unknown): StoredScenarioResult | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  if (
    typeof obj.dataVersion !== "number" ||
    typeof obj.engineVersion !== "string" ||
    typeof obj.ranAt !== "string" ||
    !obj.comparison ||
    typeof obj.comparison !== "object"
  ) {
    return null;
  }
  return obj as unknown as StoredScenarioResult;
}

export function mapScenarioRow(row: Record<string, unknown>): ScenarioRecord {
  return {
    id: String(row.id),
    orgId: String(row.org_id),
    name: String(row.name),
    description: typeof row.description === "string" ? row.description : "",
    assumptions: parseAssumptions(row.assumptions_json),
    lastResult: parseLastResult(row.last_result_json),
    createdBy: String(row.created_by),
    version: Number(row.version ?? 1),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export async function loadScenarioStudioData(
  supabase: SupabaseClient,
  orgId: string,
): Promise<ScenarioStudioData> {
  const [scenariosRes, customersRes, invoicesRes, orgRes] = await Promise.all([
    supabase
      .from("scenarios")
      .select(
        "id, org_id, name, description, assumptions_json, last_result_json, created_by, version, created_at, updated_at",
      )
      .eq("org_id", orgId)
      .order("updated_at", { ascending: false })
      .limit(50),
    supabase.from("customers").select("id, name, external_ref").eq("org_id", orgId).order("name"),
    supabase
      .from("invoice_balances")
      .select("invoice_id, invoice_number, customer_id, due_date, outstanding_paise, status")
      .eq("org_id", orgId)
      .not("status", "in", '("void","paid")')
      .order("due_date", { ascending: true }),
    supabase.from("organisations").select("data_version").eq("id", orgId).maybeSingle(),
  ]);

  if (scenariosRes.error) {
    throw new Error(`Failed to load scenarios: ${scenariosRes.error.message}`);
  }
  if (customersRes.error) {
    throw new Error(`Failed to load customers: ${customersRes.error.message}`);
  }
  if (invoicesRes.error) {
    throw new Error(`Failed to load open invoices: ${invoicesRes.error.message}`);
  }
  if (orgRes.error) {
    throw new Error(`Failed to load organisation version: ${orgRes.error.message}`);
  }

  const customerNameMap = new Map<string, string>();
  for (const c of customersRes.data ?? []) {
    customerNameMap.set(String(c.id), String(c.name));
  }

  const openStatsByCustomer = new Map<string, { count: number; totalPaise: number }>();
  const openInvoices: ScenarioStudioOpenInvoice[] = [];

  for (const inv of invoicesRes.data ?? []) {
    const outstandingPaise = Number(inv.outstanding_paise ?? 0);
    if (outstandingPaise <= 0) continue;
    const customerId = String(inv.customer_id);
    const customerName = customerNameMap.get(customerId) ?? "Customer";
    openInvoices.push({
      invoiceId: String(inv.invoice_id),
      invoiceNumber: String(inv.invoice_number),
      customerId,
      customerName,
      dueDate: String(inv.due_date),
      outstandingPaise,
    });

    const stats = openStatsByCustomer.get(customerId) ?? { count: 0, totalPaise: 0 };
    stats.count += 1;
    stats.totalPaise += outstandingPaise;
    openStatsByCustomer.set(customerId, stats);
  }

  const customers: ScenarioStudioCustomer[] = (customersRes.data ?? []).map((c) => {
    const customerId = String(c.id);
    const stats = openStatsByCustomer.get(customerId);
    return {
      customerId,
      name: String(c.name),
      externalRef: typeof c.external_ref === "string" ? c.external_ref : null,
      openInvoiceCount: stats?.count ?? 0,
      openOutstandingPaise: stats?.totalPaise ?? 0,
    };
  });

  const scenarios = (scenariosRes.data ?? []).map((row) =>
    mapScenarioRow(row as Record<string, unknown>),
  );

  return {
    scenarios,
    customers,
    openInvoices,
    currentDataVersion: Number(orgRes.data?.data_version ?? 1),
  };
}

export async function evaluateOrgScenario(params: {
  readonly supabase: SupabaseClient;
  readonly orgId: string;
  readonly cashBufferPaise: number;
  readonly assumptions: readonly ScenarioAssumption[];
  readonly asOfDate?: string;
}): Promise<EvaluateScenarioOutcome> {
  const asOfDate = params.asOfDate ?? getKolkataTodayIsoDate();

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

  const [customersRes, invoicesRes] = await Promise.all([
    params.supabase.from("customers").select("id, name").eq("org_id", params.orgId),
    params.supabase
      .from("invoice_balances")
      .select("invoice_id, invoice_number")
      .eq("org_id", params.orgId),
  ]);

  if (customersRes.error || invoicesRes.error) {
    return {
      status: "error",
      message: "Unable to load customer and invoice references for scenario evaluation.",
    };
  }

  const customerNamesById = new Map<string, string>(
    (customersRes.data ?? []).map((c) => [String(c.id), String(c.name)]),
  );
  const invoiceNumbersById = new Map<string, string>(
    (invoicesRes.data ?? []).map((i) => [String(i.invoice_id), String(i.invoice_number)]),
  );

  // Validate that referenced customers and invoices belong to this organisation.
  for (const assumption of params.assumptions) {
    if (assumption.type === "customer_delay" && !customerNamesById.has(assumption.customerId)) {
      return {
        status: "error",
        message: "Referenced customer does not belong to the active organisation.",
      };
    }
    if (
      assumption.type === "invoice_timing_shift" &&
      !invoiceNumbersById.has(assumption.invoiceId)
    ) {
      return {
        status: "error",
        message: "Referenced invoice does not belong to the active organisation.",
      };
    }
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

  const comparison = runScenarioAgainstBaseline(built.forecastInput, params.assumptions, {
    customerNamesById,
    invoiceNumbersById,
  });

  return {
    status: "ready",
    dataVersion: snapshot.dataVersion,
    engineVersion: ENGINE_VERSION,
    ranAt: new Date().toISOString(),
    comparison,
  };
}
