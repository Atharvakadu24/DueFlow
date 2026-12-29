import { describe, expect, it } from "vitest";
import type { ReconcileOpenInvoiceInput } from "@dueflow/engine";
import {
  computeReconciliationOverview,
  computeTransactionMatchCandidates,
  type BankStatementSummary,
  type BankTransactionRecord,
} from "./service";
import {
  filterAndSortBankTransactions,
  formatConfidenceLabel,
  validateAllocationDrafts,
} from "./workspace";

const ORG_A = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const STMT_1 = "11111111-1111-4111-8111-111111111111";
const STMT_2 = "22222222-2222-4222-8222-222222222222";
const CUST_1 = "33333333-3333-4333-8333-333333333333";
const INV_1 = "44444444-4444-4444-8444-444444444444";
const INV_2 = "55555555-5555-4555-8555-555555555555";

const SAMPLE_STATEMENTS: BankStatementSummary[] = [
  {
    id: STMT_1,
    orgId: ORG_A,
    fileName: "dec-part1.csv",
    fileHashSha256: "a".repeat(64),
    storagePath: `${ORG_A}/${STMT_1}/dec-part1.csv`,
    sourceType: "csv",
    status: "staged",
    rowCount: 4,
    uploadedBy: "user-1",
    createdAt: "2026-12-22T10:00:00Z",
    minTxnDate: "2026-12-18",
    maxTxnDate: "2026-12-21",
  },
];

const SAMPLE_TRANSACTIONS: BankTransactionRecord[] = [
  {
    id: "t1",
    orgId: ORG_A,
    statementId: STMT_1,
    rowNumber: 1,
    txnDate: "2026-12-21",
    description: "NEFT APEX TRADERS INV-101",
    reference: "UTR101",
    direction: "credit",
    amountPaise: 100000,
    balancePaise: 500000,
    classification: "customer_receipt_candidate",
    txnFingerprint: "1".repeat(64),
    reconciliationStatus: "suggested",
    actionTaken: null,
    matchedCustomerId: CUST_1,
    matchedPaymentId: null,
    matchedBillId: null,
    matchedInvoiceIds: [INV_1],
    matchConfidence: "high",
    matchReasons: ["Matched invoice INV-101"],
    confirmedAt: null,
    possibleDuplicate: false,
    otherStatementIds: [],
  },
  {
    id: "t2",
    orgId: ORG_A,
    statementId: STMT_1,
    rowNumber: 2,
    txnDate: "2026-12-20",
    description: "IMPS UNKNOWN RECEIPT",
    reference: "UTR202",
    direction: "credit",
    amountPaise: 50000,
    balancePaise: 400000,
    classification: "customer_receipt_candidate",
    txnFingerprint: "2".repeat(64),
    reconciliationStatus: "unmatched",
    actionTaken: null,
    matchedCustomerId: null,
    matchedPaymentId: null,
    matchedBillId: null,
    matchedInvoiceIds: [],
    matchConfidence: null,
    matchReasons: [],
    confirmedAt: null,
    possibleDuplicate: true,
    otherStatementIds: [STMT_2],
  },
  {
    id: "t3",
    orgId: ORG_A,
    statementId: STMT_1,
    rowNumber: 3,
    txnDate: "2026-12-19",
    description: "RENT OUTFLOW",
    reference: "UTR303",
    direction: "debit",
    amountPaise: 30000,
    balancePaise: 350000,
    classification: "supplier_payment_candidate",
    txnFingerprint: "3".repeat(64),
    reconciliationStatus: "ignored",
    actionTaken: "mark_ignored",
    matchedCustomerId: null,
    matchedPaymentId: null,
    matchedBillId: null,
    matchedInvoiceIds: [],
    matchConfidence: null,
    matchReasons: [],
    confirmedAt: "2026-12-22T11:00:00Z",
    possibleDuplicate: false,
    otherStatementIds: [],
  },
  {
    id: "t4",
    orgId: ORG_A,
    statementId: STMT_1,
    rowNumber: 4,
    txnDate: "2026-12-18",
    description: "NEFT BETA",
    reference: "UTR404",
    direction: "credit",
    amountPaise: 75000,
    balancePaise: 380000,
    classification: "customer_receipt_candidate",
    txnFingerprint: "4".repeat(64),
    reconciliationStatus: "confirmed",
    actionTaken: "record_payment_allocate",
    matchedCustomerId: CUST_1,
    matchedPaymentId: "pay-1",
    matchedBillId: null,
    matchedInvoiceIds: [INV_2],
    matchConfidence: "high",
    matchReasons: [],
    confirmedAt: "2026-12-22T12:00:00Z",
    possibleDuplicate: false,
    otherStatementIds: [],
  },
];

describe("reconcile workspace helpers", () => {
  it("computes real overview metrics from statements and transactions", () => {
    const overview = computeReconciliationOverview(SAMPLE_STATEMENTS, SAMPLE_TRANSACTIONS);
    expect(overview).toEqual({
      statementsUploaded: 1,
      totalTransactions: 4,
      matchedTransactions: 1,
      unmatchedTransactions: 1,
      potentialDuplicates: 1,
      requiringReview: 2,
    });
  });

  it("filters by status, duplicates, direction, and search query, and sorts deterministically", () => {
    expect(
      filterAndSortBankTransactions(SAMPLE_TRANSACTIONS, {
        filter: "duplicates",
        searchQuery: "",
      }).map((t) => t.id),
    ).toEqual(["t2"]);

    expect(
      filterAndSortBankTransactions(SAMPLE_TRANSACTIONS, {
        filter: "debits",
        searchQuery: "",
      }).map((t) => t.id),
    ).toEqual(["t3"]);

    expect(
      filterAndSortBankTransactions(SAMPLE_TRANSACTIONS, {
        filter: "all",
        searchQuery: "UTR404",
      }).map((t) => t.id),
    ).toEqual(["t4"]);

    expect(
      filterAndSortBankTransactions(SAMPLE_TRANSACTIONS, {
        filter: "all",
        searchQuery: "",
        sortBy: "amountPaise",
        sortDir: "asc",
      }).map((t) => t.id),
    ).toEqual(["t3", "t2", "t4", "t1"]);
  });

  it("validates edited allocations against invoice balances and transaction amount", () => {
    const invoices = new Map<string, ReconcileOpenInvoiceInput>([
      [
        INV_1,
        {
          invoiceId: INV_1,
          invoiceNumber: "INV-101",
          customerId: CUST_1,
          issueDate: "2026-12-01",
          dueDate: "2026-12-10",
          outstandingPaise: 60000,
        },
      ],
      [
        INV_2,
        {
          invoiceId: INV_2,
          invoiceNumber: "INV-102",
          customerId: CUST_1,
          issueDate: "2026-12-05",
          dueDate: "2026-12-15",
          outstandingPaise: 50000,
        },
      ],
    ]);

    const ok = validateAllocationDrafts(
      [
        { invoiceId: INV_1, amountRupees: "600" },
        { invoiceId: INV_2, amountRupees: "400" },
      ],
      100000,
      invoices,
    );
    expect(ok.valid).toBe(true);
    expect(ok.totalAllocatedPaise).toBe(100000);
    expect(ok.unallocatedPaise).toBe(0);

    const overInvoice = validateAllocationDrafts(
      [{ invoiceId: INV_1, amountRupees: "700" }],
      100000,
      invoices,
    );
    expect(overInvoice.valid).toBe(false);
    expect(overInvoice.error).toContain("exceeds its outstanding balance");

    const overTxn = validateAllocationDrafts(
      [
        { invoiceId: INV_1, amountRupees: "600" },
        { invoiceId: INV_2, amountRupees: "500" },
      ],
      100000,
      invoices,
    );
    expect(overTxn.valid).toBe(false);
    expect(overTxn.error).toContain("exceed the bank credit amount");
  });

  it("computes match candidates for open transactions and labels confidence without probabilities", () => {
    const candidates = computeTransactionMatchCandidates(SAMPLE_TRANSACTIONS, {
      customers: [{ customerId: CUST_1, name: "Apex Traders", externalRef: "APEX" }],
      openInvoices: [
        {
          invoiceId: INV_1,
          invoiceNumber: "INV-101",
          customerId: CUST_1,
          issueDate: "2026-12-01",
          dueDate: "2026-12-10",
          outstandingPaise: 100000,
        },
      ],
      existingPayments: [],
    });

    expect(candidates.t1?.candidates[0]?.kind).toBe("exact_invoice");
    expect(candidates.t3).toBeUndefined();
    expect(candidates.t4).toBeUndefined();
    expect(formatConfidenceLabel("high")).toBe("High match strength");
    expect(formatConfidenceLabel("high")).not.toContain("%");
  });
});
