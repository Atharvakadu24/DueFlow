import { diffCalendarDays } from "@dueflow/engine";
import { getKolkataTodayIsoDate } from "@/lib/forecast/input-builder";
import type { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  DUE_SOON_DAYS,
  filterAndSortMoneyOutBills,
  type BillStatus,
  type LoadMoneyOutOutcome,
  type MoneyOutBillItem,
  type MoneyOutExpectedFlowItem,
  type MoneyOutFilter,
  type MoneyOutSortDir,
  type MoneyOutSortField,
  type MoneyOutViewModel,
} from "./types";

export {
  DUE_SOON_DAYS,
  filterAndSortMoneyOutBills,
  type BillStatus,
  type LoadMoneyOutOutcome,
  type MoneyOutBillItem,
  type MoneyOutExpectedFlowItem,
  type MoneyOutFilter,
  type MoneyOutSortDir,
  type MoneyOutSortField,
  type MoneyOutViewModel,
};

export interface RawBillRecord {
  readonly id: string;
  readonly external_ref: string | null;
  readonly vendor_name: string;
  readonly due_date: string;
  readonly amount_paise: number;
  readonly status: string;
  readonly paid_date: string | null;
}

export interface RawExpectedOutflowRecord {
  readonly id: string;
  readonly label: string;
  readonly expected_date: string;
  readonly amount_paise: number;
  readonly direction: string;
  readonly is_active: boolean;
}

function normalizeBillStatus(raw: string): BillStatus {
  if (raw === "open" || raw === "paid" || raw === "cancelled") {
    return raw;
  }
  throw new Error(`Unexpected bill status "${raw}".`);
}

export function buildMoneyOutViewModel(params: {
  readonly orgId: string;
  readonly asOfDate?: string;
  readonly bills: readonly RawBillRecord[];
  readonly expectedFlows: readonly RawExpectedOutflowRecord[];
}): MoneyOutViewModel {
  const asOfDate = params.asOfDate ?? getKolkataTodayIsoDate();

  let totalOutstandingPaise = 0;
  let openBillCount = 0;
  let dueSoonPaise = 0;
  let dueSoonCount = 0;
  let overduePaise = 0;
  let overdueCount = 0;

  const bills: MoneyOutBillItem[] = params.bills.map((row) => {
    const status = normalizeBillStatus(row.status);
    const amountPaise = Number(row.amount_paise);
    const daysDelta = diffCalendarDays(row.due_date, asOfDate);
    const isOverdue = status === "open" && daysDelta < 0;
    const isDueSoon = status === "open" && daysDelta >= 0 && daysDelta <= DUE_SOON_DAYS;

    if (status === "open") {
      totalOutstandingPaise += amountPaise;
      openBillCount += 1;
      if (isOverdue) {
        overduePaise += amountPaise;
        overdueCount += 1;
      } else if (isDueSoon) {
        dueSoonPaise += amountPaise;
        dueSoonCount += 1;
      }
    }

    return {
      id: row.id,
      externalRef: row.external_ref,
      vendorName: row.vendor_name,
      dueDate: row.due_date,
      amountPaise,
      status,
      paidDate: row.paid_date,
      daysDelta,
      isOverdue,
      isDueSoon,
    };
  });

  let upcomingExpectedOutflowsPaise = 0;
  const upcomingOutflows: MoneyOutExpectedFlowItem[] = [];

  for (const flow of params.expectedFlows) {
    if (!flow.is_active || flow.direction !== "outflow") {
      continue;
    }
    const daysDelta = diffCalendarDays(flow.expected_date, asOfDate);
    if (daysDelta < 0) {
      continue;
    }
    const amountPaise = Number(flow.amount_paise);
    upcomingExpectedOutflowsPaise += amountPaise;
    upcomingOutflows.push({
      id: flow.id,
      label: flow.label,
      expectedDate: flow.expected_date,
      amountPaise,
      daysDelta,
    });
  }

  upcomingOutflows.sort(
    (a, b) => a.expectedDate.localeCompare(b.expectedDate) || a.id.localeCompare(b.id),
  );

  return {
    orgId: params.orgId,
    asOfDate,
    totalOutstandingPaise,
    openBillCount,
    dueSoonPaise,
    dueSoonCount,
    overduePaise,
    overdueCount,
    upcomingExpectedOutflowsPaise,
    upcomingExpectedOutflowsCount: upcomingOutflows.length,
    bills,
    upcomingOutflows,
  };
}

type SupabaseClientLike = Awaited<ReturnType<typeof createSupabaseServerClient>>;

export async function loadMoneyOutWithClient(params: {
  readonly supabase: Pick<SupabaseClientLike, "from">;
  readonly orgId: string;
  readonly asOfDate?: string;
}): Promise<LoadMoneyOutOutcome> {
  const [billsRes, flowsRes] = await Promise.all([
    params.supabase
      .from("bills")
      .select("id, external_ref, vendor_name, due_date, amount_paise, status, paid_date")
      .eq("org_id", params.orgId)
      .order("due_date", { ascending: true }),
    params.supabase
      .from("expected_flows")
      .select("id, label, expected_date, amount_paise, direction, is_active")
      .eq("org_id", params.orgId)
      .eq("direction", "outflow")
      .eq("is_active", true)
      .order("expected_date", { ascending: true }),
  ]);

  if (billsRes.error || flowsRes.error) {
    return {
      status: "error",
      message: "Unable to load bills and expected outflows for this organisation.",
    };
  }

  const bills: RawBillRecord[] = (billsRes.data ?? []).map((row) => ({
    id: String(row.id),
    external_ref: row.external_ref ? String(row.external_ref) : null,
    vendor_name: String(row.vendor_name),
    due_date: String(row.due_date),
    amount_paise: Number(row.amount_paise),
    status: String(row.status),
    paid_date: row.paid_date ? String(row.paid_date) : null,
  }));

  const expectedFlows: RawExpectedOutflowRecord[] = (flowsRes.data ?? []).map((row) => ({
    id: String(row.id),
    label: String(row.label),
    expected_date: String(row.expected_date),
    amount_paise: Number(row.amount_paise),
    direction: String(row.direction),
    is_active: Boolean(row.is_active),
  }));

  try {
    return {
      status: "ready",
      data: buildMoneyOutViewModel({
        orgId: params.orgId,
        asOfDate: params.asOfDate,
        bills,
        expectedFlows,
      }),
    };
  } catch {
    return {
      status: "error",
      message: "Unable to load bills and expected outflows for this organisation.",
    };
  }
}
