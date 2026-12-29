import {
  matchBankTransaction,
  type BankTransactionClassification,
  type BankTransactionMatchResult,
  type ReconcileCustomerInput,
  type ReconcileExistingPaymentInput,
  type ReconcileOpenInvoiceInput,
} from "@dueflow/engine";
import type { BankStatementRow } from "@dueflow/importer";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  computeBankTransactionFingerprint,
  type BankReconciliationAction,
  type BankTransactionStatus,
} from "./schemas";

export interface BankStatementSummary {
  readonly id: string;
  readonly orgId: string;
  readonly fileName: string;
  readonly fileHashSha256: string;
  readonly storagePath: string;
  readonly sourceType: "csv" | "xlsx";
  readonly status: "staged" | "reconciling" | "completed" | "failed";
  readonly rowCount: number;
  readonly uploadedBy: string;
  readonly createdAt: string;
  readonly minTxnDate: string | null;
  readonly maxTxnDate: string | null;
}

export interface ReconciliationOverview {
  readonly statementsUploaded: number;
  readonly totalTransactions: number;
  readonly matchedTransactions: number;
  readonly unmatchedTransactions: number;
  readonly potentialDuplicates: number;
  readonly requiringReview: number;
}

export interface BankTransactionRecord {
  readonly id: string;
  readonly orgId: string;
  readonly statementId: string;
  readonly rowNumber: number;
  readonly txnDate: string;
  readonly description: string;
  readonly reference: string | null;
  readonly direction: "credit" | "debit";
  readonly amountPaise: number;
  readonly balancePaise: number | null;
  readonly classification: BankTransactionClassification;
  readonly txnFingerprint: string;
  readonly reconciliationStatus: BankTransactionStatus;
  readonly actionTaken: BankReconciliationAction | null;
  readonly matchedCustomerId: string | null;
  readonly matchedPaymentId: string | null;
  readonly matchedBillId: string | null;
  readonly matchedInvoiceIds: readonly string[];
  readonly matchConfidence: "high" | "medium" | "low" | null;
  readonly matchReasons: readonly string[];
  readonly confirmedAt: string | null;
  readonly possibleDuplicate: boolean;
  readonly otherStatementIds: readonly string[];
}

export interface ReconciliationMatchingContext {
  readonly customers: readonly ReconcileCustomerInput[];
  readonly openInvoices: readonly ReconcileOpenInvoiceInput[];
  readonly existingPayments: readonly ReconcileExistingPaymentInput[];
}

export interface StagedBankTransactionPayload {
  readonly row_number: number;
  readonly txn_date: string;
  readonly description: string;
  readonly reference: string | null;
  readonly direction: "credit" | "debit";
  readonly amount_paise: number;
  readonly balance_paise: number | null;
  readonly classification: BankTransactionClassification;
  readonly txn_fingerprint: string;
  readonly reconciliation_status: "unmatched" | "suggested";
  readonly matched_customer_id: string | null;
  readonly matched_payment_id: string | null;
  readonly matched_bill_id: string | null;
  readonly matched_invoice_ids: readonly string[];
  readonly match_confidence: "high" | "medium" | "low" | null;
  readonly match_reasons: readonly string[];
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter((item): item is string => typeof item === "string");
}

function asNullableNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === "string" && value.trim().length > 0) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

export async function loadReconciliationMatchingContext(
  supabase: SupabaseClient,
  orgId: string,
): Promise<ReconciliationMatchingContext> {
  const [customersRes, invoicesRes, paymentsRes, linkedRes] = await Promise.all([
    supabase.from("customers").select("id, name, external_ref").eq("org_id", orgId),
    supabase
      .from("invoice_balances")
      .select(
        "invoice_id, invoice_number, customer_id, issue_date, due_date, outstanding_paise, status",
      )
      .eq("org_id", orgId)
      .not("status", "in", '("void","paid")'),
    supabase
      .from("payments")
      .select("id, customer_id, payment_date, amount_paise, reference")
      .eq("org_id", orgId),
    supabase
      .from("bank_transactions")
      .select("matched_payment_id")
      .eq("org_id", orgId)
      .not("matched_payment_id", "is", null),
  ]);

  if (customersRes.error) {
    throw new Error(`Failed to load customers: ${customersRes.error.message}`);
  }
  if (invoicesRes.error) {
    throw new Error(`Failed to load open invoices: ${invoicesRes.error.message}`);
  }
  if (paymentsRes.error) {
    throw new Error(`Failed to load payments: ${paymentsRes.error.message}`);
  }
  if (linkedRes.error) {
    throw new Error(`Failed to load linked payments: ${linkedRes.error.message}`);
  }

  const linkedPaymentIds = new Set<string>();
  for (const row of linkedRes.data ?? []) {
    if (typeof row.matched_payment_id === "string") {
      linkedPaymentIds.add(row.matched_payment_id);
    }
  }

  const customers: ReconcileCustomerInput[] = (customersRes.data ?? []).map((row) => ({
    customerId: String(row.id),
    name: String(row.name),
    externalRef: typeof row.external_ref === "string" ? row.external_ref : null,
  }));

  const openInvoices: ReconcileOpenInvoiceInput[] = (invoicesRes.data ?? [])
    .map((row) => ({
      invoiceId: String(row.invoice_id),
      invoiceNumber: String(row.invoice_number),
      customerId: String(row.customer_id),
      issueDate: String(row.issue_date),
      dueDate: String(row.due_date),
      outstandingPaise: asNullableNumber(row.outstanding_paise) ?? 0,
    }))
    .filter((inv) => inv.outstandingPaise > 0);

  const existingPayments: ReconcileExistingPaymentInput[] = (paymentsRes.data ?? []).map((row) => {
    const paymentId = String(row.id);
    return {
      paymentId,
      customerId: String(row.customer_id),
      paymentDate: String(row.payment_date),
      amountPaise: asNullableNumber(row.amount_paise) ?? 0,
      reference: typeof row.reference === "string" ? row.reference : null,
      alreadyLinked: linkedPaymentIds.has(paymentId),
    };
  });

  return { customers, openInvoices, existingPayments };
}

export function buildStagedBankTransactions(
  rows: readonly BankStatementRow[],
  context: ReconciliationMatchingContext,
): StagedBankTransactionPayload[] {
  const usedPaymentIds = new Set<string>();
  const availablePayments = context.existingPayments.map((p) => ({
    ...p,
    alreadyLinked: Boolean(p.alreadyLinked),
  }));

  return rows.map((row) => {
    const dynamicPayments = availablePayments.map((p) => ({
      ...p,
      alreadyLinked: p.alreadyLinked || usedPaymentIds.has(p.paymentId),
    }));

    const matchResult = matchBankTransaction({
      transaction: {
        id: `row-${row.rowNumber}`,
        txnDate: row.txnDate,
        description: row.description,
        reference: row.reference,
        direction: row.direction,
        amountPaise: row.amountPaise,
      },
      customers: context.customers,
      openInvoices: context.openInvoices,
      existingPayments: dynamicPayments,
    });

    const top = matchResult.candidates[0] ?? null;
    if (top?.kind === "link_existing_payment" && top.existingPaymentId) {
      usedPaymentIds.add(top.existingPaymentId);
    }

    const fingerprint = computeBankTransactionFingerprint({
      txnDate: row.txnDate,
      direction: row.direction,
      amountPaise: row.amountPaise,
      reference: row.reference,
      description: row.description,
    });

    return {
      row_number: row.rowNumber,
      txn_date: row.txnDate,
      description: row.description,
      reference: row.reference,
      direction: row.direction,
      amount_paise: row.amountPaise,
      balance_paise: row.balancePaise,
      classification: matchResult.classification,
      txn_fingerprint: fingerprint,
      reconciliation_status: top ? "suggested" : "unmatched",
      matched_customer_id: top ? top.customerId : null,
      matched_payment_id: top?.existingPaymentId ?? null,
      matched_bill_id: null,
      matched_invoice_ids: top ? top.allocations.map((a) => a.invoiceId) : [],
      match_confidence: top ? top.confidence : null,
      match_reasons: top ? [...top.reasons] : [...matchResult.classificationReasons],
    };
  });
}

export async function listBankStatements(
  supabase: SupabaseClient,
  orgId: string,
): Promise<BankStatementSummary[]> {
  const { data, error } = await supabase
    .from("bank_statements")
    .select(
      "id, org_id, file_name, file_hash_sha256, storage_path, source_type, status, row_count, uploaded_by, created_at",
    )
    .eq("org_id", orgId)
    .order("created_at", { ascending: false })
    .limit(50);

  if (error) {
    throw new Error(`Failed to list bank statements: ${error.message}`);
  }

  const statementRows = data ?? [];
  const statementIds = statementRows.map((row) => String(row.id));
  const dateRanges = new Map<string, { min: string; max: string }>();

  if (statementIds.length > 0) {
    const { data: txnDates, error: dateError } = await supabase
      .from("bank_transactions")
      .select("statement_id, txn_date")
      .eq("org_id", orgId)
      .in("statement_id", statementIds);

    if (dateError) {
      throw new Error(`Failed to load statement date ranges: ${dateError.message}`);
    }

    for (const row of txnDates ?? []) {
      const stmtId = String(row.statement_id);
      const txnDate = String(row.txn_date);
      const existing = dateRanges.get(stmtId);
      if (!existing) {
        dateRanges.set(stmtId, { min: txnDate, max: txnDate });
      } else {
        if (txnDate < existing.min) existing.min = txnDate;
        if (txnDate > existing.max) existing.max = txnDate;
      }
    }
  }

  return statementRows.map((row) => {
    const id = String(row.id);
    const range = dateRanges.get(id);
    return {
      id,
      orgId: String(row.org_id),
      fileName: String(row.file_name),
      fileHashSha256: String(row.file_hash_sha256),
      storagePath: String(row.storage_path),
      sourceType: row.source_type === "xlsx" ? "xlsx" : "csv",
      status: row.status as BankStatementSummary["status"],
      rowCount: Number(row.row_count),
      uploadedBy: String(row.uploaded_by),
      createdAt: String(row.created_at),
      minTxnDate: range?.min ?? null,
      maxTxnDate: range?.max ?? null,
    };
  });
}

export function computeReconciliationOverview(
  statements: readonly BankStatementSummary[],
  transactions: readonly BankTransactionRecord[],
): ReconciliationOverview {
  let matchedTransactions = 0;
  let unmatchedTransactions = 0;
  let potentialDuplicates = 0;
  let requiringReview = 0;

  for (const txn of transactions) {
    if (txn.reconciliationStatus === "confirmed") {
      matchedTransactions += 1;
    } else if (txn.reconciliationStatus === "unmatched") {
      unmatchedTransactions += 1;
      requiringReview += 1;
    } else if (txn.reconciliationStatus === "suggested") {
      requiringReview += 1;
    }

    if (txn.possibleDuplicate) {
      potentialDuplicates += 1;
    }
  }

  return {
    statementsUploaded: statements.length,
    totalTransactions: transactions.length,
    matchedTransactions,
    unmatchedTransactions,
    potentialDuplicates,
    requiringReview,
  };
}

export function computeTransactionMatchCandidates(
  transactions: readonly BankTransactionRecord[],
  context: ReconciliationMatchingContext,
): Record<string, BankTransactionMatchResult> {
  const results: Record<string, BankTransactionMatchResult> = {};

  for (const txn of transactions) {
    if (txn.reconciliationStatus === "confirmed" || txn.reconciliationStatus === "ignored") {
      continue;
    }

    results[txn.id] = matchBankTransaction({
      transaction: {
        id: txn.id,
        txnDate: txn.txnDate,
        description: txn.description,
        reference: txn.reference,
        direction: txn.direction,
        amountPaise: txn.amountPaise,
        classification: txn.classification,
      },
      customers: context.customers,
      openInvoices: context.openInvoices,
      existingPayments: context.existingPayments,
    });
  }

  return results;
}

export async function listBankTransactionsWithDuplicateFlags(
  supabase: SupabaseClient,
  orgId: string,
  options: {
    readonly statementId?: string;
    readonly status?: BankTransactionStatus;
    readonly limit?: number;
  } = {},
): Promise<BankTransactionRecord[]> {
  let query = supabase
    .from("bank_transactions")
    .select(
      "id, org_id, statement_id, row_number, txn_date, description, reference, direction, amount_paise, balance_paise, classification, txn_fingerprint, reconciliation_status, action_taken, matched_customer_id, matched_payment_id, matched_bill_id, matched_invoice_ids, match_confidence, match_reasons, confirmed_at",
    )
    .eq("org_id", orgId)
    .order("txn_date", { ascending: false })
    .order("row_number", { ascending: true })
    .limit(options.limit ?? 100);

  if (options.statementId) {
    query = query.eq("statement_id", options.statementId);
  }
  if (options.status) {
    query = query.eq("reconciliation_status", options.status);
  }

  const { data, error } = await query;
  if (error) {
    throw new Error(`Failed to list bank transactions: ${error.message}`);
  }

  const rows = data ?? [];
  const fingerprints = Array.from(
    new Set(
      rows
        .map((r) => (typeof r.txn_fingerprint === "string" ? r.txn_fingerprint : ""))
        .filter((fp) => fp.length === 64),
    ),
  );

  const statementMapByFingerprint = new Map<string, Set<string>>();
  if (fingerprints.length > 0) {
    const { data: fpRows, error: fpError } = await supabase
      .from("bank_transactions")
      .select("txn_fingerprint, statement_id")
      .eq("org_id", orgId)
      .in("txn_fingerprint", fingerprints);

    if (fpError) {
      throw new Error(`Failed to check transaction fingerprints: ${fpError.message}`);
    }

    for (const fpRow of fpRows ?? []) {
      const fp = String(fpRow.txn_fingerprint);
      const stmtId = String(fpRow.statement_id);
      let set = statementMapByFingerprint.get(fp);
      if (!set) {
        set = new Set<string>();
        statementMapByFingerprint.set(fp, set);
      }
      set.add(stmtId);
    }
  }

  return rows.map((row) => {
    const statementId = String(row.statement_id);
    const fp = String(row.txn_fingerprint);
    const allStatements = statementMapByFingerprint.get(fp) ?? new Set<string>();
    const otherStatementIds = Array.from(allStatements).filter((id) => id !== statementId);

    return {
      id: String(row.id),
      orgId: String(row.org_id),
      statementId,
      rowNumber: Number(row.row_number),
      txnDate: String(row.txn_date),
      description: String(row.description),
      reference: typeof row.reference === "string" ? row.reference : null,
      direction: row.direction === "debit" ? "debit" : "credit",
      amountPaise: Number(row.amount_paise),
      balancePaise: asNullableNumber(row.balance_paise),
      classification: row.classification as BankTransactionClassification,
      txnFingerprint: fp,
      reconciliationStatus: row.reconciliation_status as BankTransactionStatus,
      actionTaken: (typeof row.action_taken === "string"
        ? row.action_taken
        : null) as BankReconciliationAction | null,
      matchedCustomerId:
        typeof row.matched_customer_id === "string" ? row.matched_customer_id : null,
      matchedPaymentId: typeof row.matched_payment_id === "string" ? row.matched_payment_id : null,
      matchedBillId: typeof row.matched_bill_id === "string" ? row.matched_bill_id : null,
      matchedInvoiceIds: asStringArray(row.matched_invoice_ids),
      matchConfidence: (typeof row.match_confidence === "string"
        ? row.match_confidence
        : null) as BankTransactionRecord["matchConfidence"],
      matchReasons: asStringArray(row.match_reasons),
      confirmedAt: typeof row.confirmed_at === "string" ? row.confirmed_at : null,
      possibleDuplicate: otherStatementIds.length > 0,
      otherStatementIds,
    };
  });
}
