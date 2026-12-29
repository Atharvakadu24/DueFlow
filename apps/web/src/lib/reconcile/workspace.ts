import type { BankTransactionClassification, ReconcileOpenInvoiceInput } from "@dueflow/engine";
import type { BankTransactionRecord } from "./service";

export type ReconcileFilterTab =
  "all" | "unmatched" | "suggested" | "confirmed" | "ignored" | "duplicates" | "credits" | "debits";

export type ReconcileSortField = "txnDate" | "amountPaise" | "status";
export type ReconcileSortDir = "asc" | "desc";

export interface EditableAllocationDraft {
  readonly invoiceId: string;
  readonly amountRupees: string;
}

export interface ValidatedAllocationEntry {
  readonly invoiceId: string;
  readonly amountPaise: number;
}

export interface AllocationValidationResult {
  readonly valid: boolean;
  readonly error: string | null;
  readonly entries: readonly ValidatedAllocationEntry[];
  readonly totalAllocatedPaise: number;
  readonly unallocatedPaise: number;
}

export function filterAndSortBankTransactions(
  transactions: readonly BankTransactionRecord[],
  options: {
    readonly filter: ReconcileFilterTab;
    readonly searchQuery: string;
    readonly statementId?: string | "all";
    readonly sortBy?: ReconcileSortField;
    readonly sortDir?: ReconcileSortDir;
  },
): BankTransactionRecord[] {
  const query = options.searchQuery.trim().toLowerCase();
  const statementFilter =
    options.statementId && options.statementId !== "all" ? options.statementId : null;

  const filtered = transactions.filter((txn) => {
    if (statementFilter && txn.statementId !== statementFilter) {
      return false;
    }

    switch (options.filter) {
      case "unmatched":
        if (txn.reconciliationStatus !== "unmatched") return false;
        break;
      case "suggested":
        if (txn.reconciliationStatus !== "suggested") return false;
        break;
      case "confirmed":
        if (txn.reconciliationStatus !== "confirmed") return false;
        break;
      case "ignored":
        if (txn.reconciliationStatus !== "ignored") return false;
        break;
      case "duplicates":
        if (!txn.possibleDuplicate) return false;
        break;
      case "credits":
        if (txn.direction !== "credit") return false;
        break;
      case "debits":
        if (txn.direction !== "debit") return false;
        break;
      case "all":
      default:
        break;
    }

    if (!query) {
      return true;
    }

    const rupees = (txn.amountPaise / 100).toFixed(2);
    const haystack = [
      txn.txnDate,
      txn.description,
      txn.reference ?? "",
      txn.direction,
      rupees,
      txn.classification,
      txn.reconciliationStatus,
    ]
      .join(" ")
      .toLowerCase();

    return haystack.includes(query);
  });

  const sortBy = options.sortBy ?? "txnDate";
  const sortDir = options.sortDir ?? "desc";
  const dirMultiplier = sortDir === "asc" ? 1 : -1;

  return [...filtered].sort((a, b) => {
    let cmp = 0;
    if (sortBy === "txnDate") {
      cmp = a.txnDate.localeCompare(b.txnDate);
    } else if (sortBy === "amountPaise") {
      cmp = a.amountPaise - b.amountPaise;
    } else if (sortBy === "status") {
      cmp = a.reconciliationStatus.localeCompare(b.reconciliationStatus);
    }

    if (cmp !== 0) {
      return cmp * dirMultiplier;
    }
    return a.rowNumber - b.rowNumber;
  });
}

export function parseRupeesToPaise(raw: string): number | null {
  const cleaned = raw.replace(/[₹,\s]/g, "").trim();
  if (!cleaned || !/^\d+(\.\d{1,2})?$/.test(cleaned)) {
    return null;
  }
  const parsed = Number(cleaned);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return null;
  }
  return Math.round(parsed * 100);
}

export function validateAllocationDrafts(
  drafts: readonly EditableAllocationDraft[],
  transactionAmountPaise: number,
  openInvoicesById: ReadonlyMap<string, ReconcileOpenInvoiceInput>,
): AllocationValidationResult {
  if (drafts.length === 0) {
    return {
      valid: false,
      error: "Select at least one invoice to allocate.",
      entries: [],
      totalAllocatedPaise: 0,
      unallocatedPaise: transactionAmountPaise,
    };
  }

  const seen = new Set<string>();
  const entries: ValidatedAllocationEntry[] = [];
  let totalAllocatedPaise = 0;

  for (const draft of drafts) {
    if (seen.has(draft.invoiceId)) {
      return {
        valid: false,
        error: "Each invoice can only appear once in allocations.",
        entries: [],
        totalAllocatedPaise: 0,
        unallocatedPaise: transactionAmountPaise,
      };
    }
    seen.add(draft.invoiceId);

    const invoice = openInvoicesById.get(draft.invoiceId);
    if (!invoice) {
      return {
        valid: false,
        error: "Selected invoice is no longer open for allocation.",
        entries: [],
        totalAllocatedPaise: 0,
        unallocatedPaise: transactionAmountPaise,
      };
    }

    const amountPaise = parseRupeesToPaise(draft.amountRupees);
    if (amountPaise === null) {
      return {
        valid: false,
        error: `Enter a valid positive amount for ${invoice.invoiceNumber}.`,
        entries: [],
        totalAllocatedPaise: 0,
        unallocatedPaise: transactionAmountPaise,
      };
    }

    if (amountPaise > invoice.outstandingPaise) {
      return {
        valid: false,
        error: `Amount for ${invoice.invoiceNumber} exceeds its outstanding balance.`,
        entries: [],
        totalAllocatedPaise: 0,
        unallocatedPaise: transactionAmountPaise,
      };
    }

    totalAllocatedPaise += amountPaise;
    entries.push({ invoiceId: draft.invoiceId, amountPaise });
  }

  if (totalAllocatedPaise > transactionAmountPaise) {
    return {
      valid: false,
      error: "Total allocated amount cannot exceed the bank credit amount.",
      entries: [],
      totalAllocatedPaise,
      unallocatedPaise: transactionAmountPaise - totalAllocatedPaise,
    };
  }

  return {
    valid: true,
    error: null,
    entries,
    totalAllocatedPaise,
    unallocatedPaise: transactionAmountPaise - totalAllocatedPaise,
  };
}

export function formatClassificationLabel(classification: BankTransactionClassification): string {
  switch (classification) {
    case "customer_receipt_candidate":
      return "Customer receipt";
    case "supplier_payment_candidate":
      return "Outgoing payment";
    case "transfer_or_internal":
      return "Internal transfer";
    case "refund_or_other":
      return "Refund / other";
    case "unclassified":
    default:
      return "Unclassified";
  }
}

export function formatConfidenceLabel(confidence: "high" | "medium" | "low" | null): string {
  switch (confidence) {
    case "high":
      return "High match strength";
    case "medium":
      return "Medium match strength";
    case "low":
      return "Low match strength";
    default:
      return "No suggestion";
  }
}
