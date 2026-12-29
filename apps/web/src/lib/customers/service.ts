import type { SupabaseClient } from "@supabase/supabase-js";
import { getKolkataTodayIsoDate } from "@/lib/forecast/input-builder";
import {
  computeCustomerPaymentSnapshot,
  type CustomerPaymentSnapshot,
  type SnapshotAllocationRow,
  type SnapshotInvoiceRow,
} from "./payment-snapshot";

export interface CustomerDirectoryItem {
  readonly id: string;
  readonly externalRef: string | null;
  readonly name: string;
  readonly creditTermsDays: number;
  readonly snapshot: CustomerPaymentSnapshot;
}

export interface CustomersDirectoryData {
  readonly customers: readonly CustomerDirectoryItem[];
  readonly error: string | null;
}

export async function loadCustomersWithPaymentSnapshots(
  supabase: SupabaseClient,
  orgId: string,
  asOfDate: string = getKolkataTodayIsoDate(),
): Promise<CustomersDirectoryData> {
  const [custRes, invRes, allocRes] = await Promise.all([
    supabase
      .from("customers")
      .select("id, external_ref, name, credit_terms_days")
      .eq("org_id", orgId)
      .order("name", { ascending: true }),
    supabase
      .from("invoice_balances")
      .select(
        "invoice_id, customer_id, invoice_number, issue_date, due_date, amount_paise, outstanding_paise, voided_at",
      )
      .eq("org_id", orgId),
    supabase
      .from("payment_allocations")
      .select("invoice_id, amount_paise, payments!inner(payment_date)")
      .eq("org_id", orgId),
  ]);

  if (custRes.error || invRes.error || allocRes.error) {
    return {
      customers: [],
      error: "Unable to load customers for this organisation.",
    };
  }

  const invoicesByCustomer = new Map<string, SnapshotInvoiceRow[]>();
  for (const row of invRes.data ?? []) {
    const customerId = String(row.customer_id);
    const item: SnapshotInvoiceRow = {
      invoiceId: String(row.invoice_id),
      customerId,
      invoiceNumber: String(row.invoice_number),
      issueDate: String(row.issue_date),
      dueDate: String(row.due_date),
      amountPaise: Number(row.amount_paise),
      outstandingPaise: Number(row.outstanding_paise),
      voidedAt: typeof row.voided_at === "string" ? row.voided_at : null,
    };
    const list = invoicesByCustomer.get(customerId);
    if (list) {
      list.push(item);
    } else {
      invoicesByCustomer.set(customerId, [item]);
    }
  }

  const allocationsByInvoice = new Map<string, SnapshotAllocationRow[]>();
  for (const row of allocRes.data ?? []) {
    const paymentObj = Array.isArray(row.payments) ? row.payments[0] : row.payments;
    const paymentDate =
      paymentObj && typeof paymentObj === "object" && "payment_date" in paymentObj
        ? String((paymentObj as { payment_date: unknown }).payment_date)
        : "";
    if (!paymentDate) continue;
    const invoiceId = String(row.invoice_id);
    const item: SnapshotAllocationRow = {
      invoiceId,
      amountPaise: Number(row.amount_paise),
      paymentDate,
    };
    const list = allocationsByInvoice.get(invoiceId);
    if (list) {
      list.push(item);
    } else {
      allocationsByInvoice.set(invoiceId, [item]);
    }
  }

  const customers: CustomerDirectoryItem[] = (custRes.data ?? []).map((c) => {
    const id = String(c.id);
    const snapshot = computeCustomerPaymentSnapshot({
      customerId: id,
      asOfDate,
      invoices: invoicesByCustomer.get(id) ?? [],
      allocationsByInvoice,
    });
    return {
      id,
      externalRef: typeof c.external_ref === "string" ? c.external_ref : null,
      name: String(c.name),
      creditTermsDays: Number(c.credit_terms_days ?? 30),
      snapshot,
    };
  });

  return { customers, error: null };
}
