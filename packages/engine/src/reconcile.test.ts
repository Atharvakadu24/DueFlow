import { describe, expect, it } from "vitest";
import {
  classifyBankTransaction,
  matchBankTransaction,
  type ReconcileCustomerInput,
  type ReconcileExistingPaymentInput,
  type ReconcileOpenInvoiceInput,
} from "./index";

describe("@dueflow/engine bank transaction classification", () => {
  it("classifies customer receipts, supplier debits, transfers, refunds/interest, and unclassified rows", () => {
    expect(
      classifyBankTransaction({
        direction: "credit",
        description: "NEFT-APEX INDUSTRIES-INV-1001",
        reference: "UTR100",
      }).classification,
    ).toBe("customer_receipt_candidate");

    expect(
      classifyBankTransaction({
        direction: "debit",
        description: "NEFT-STEEL SUPPLIERS BILL-42",
        reference: "UTR200",
      }).classification,
    ).toBe("supplier_payment_candidate");

    expect(
      classifyBankTransaction({
        direction: "credit",
        description: "NEFT SELF TRANSFER FROM HDFC",
      }).classification,
    ).toBe("transfer_or_internal");

    expect(
      classifyBankTransaction({
        direction: "credit",
        description: "GST REFUND CREDIT",
      }).classification,
    ).toBe("refund_or_other");

    expect(
      classifyBankTransaction({
        direction: "credit",
        description: "INTEREST CREDIT Q4",
      }).classification,
    ).toBe("refund_or_other");

    expect(
      classifyBankTransaction({
        direction: "credit",
        description: "CASHBACK REWARD",
      }).classification,
    ).toBe("refund_or_other");

    expect(
      classifyBankTransaction({
        direction: "credit",
        description: "MISC",
        reference: null,
      }).classification,
    ).toBe("unclassified");
  });
});

describe("@dueflow/engine explainable deterministic bank matching", () => {
  const customers: ReconcileCustomerInput[] = [
    { customerId: "c-apex", name: "Apex Components Pvt Ltd", externalRef: "CUST-01" },
    { customerId: "c-zenith", name: "Zenith Fasteners", externalRef: "CUST-02" },
  ];

  const openInvoices: ReconcileOpenInvoiceInput[] = [
    {
      invoiceId: "inv-1",
      invoiceNumber: "INV-1001",
      customerId: "c-apex",
      issueDate: "2026-11-01",
      dueDate: "2026-12-01",
      outstandingPaise: 60_000,
    },
    {
      invoiceId: "inv-2",
      invoiceNumber: "INV-1002",
      customerId: "c-apex",
      issueDate: "2026-11-10",
      dueDate: "2026-12-10",
      outstandingPaise: 80_000,
    },
    {
      invoiceId: "inv-3",
      invoiceNumber: "INV-2001",
      customerId: "c-zenith",
      issueDate: "2026-12-25",
      dueDate: "2027-01-25",
      outstandingPaise: 80_000,
    },
  ];

  it("produces high-confidence exact invoice match with clear reasons", () => {
    const res = matchBankTransaction({
      transaction: {
        id: "t1",
        txnDate: "2026-12-15",
        description: "NEFT/APEX COMPONENTS INV-1002",
        reference: "UTR-99",
        direction: "credit",
        amountPaise: 80_000,
      },
      customers,
      openInvoices,
      existingPayments: [],
    });

    expect(res.candidates[0]).toMatchObject({
      kind: "exact_invoice",
      customerId: "c-apex",
      confidence: "high",
      allocations: [{ invoiceId: "inv-2", invoiceNumber: "INV-1002", amountPaise: 80_000 }],
      unallocatedPaise: 0,
    });
    expect(res.candidates[0]?.reasons.length).toBeGreaterThanOrEqual(2);
  });

  it("supports partial payments, combined multi-invoice payments, and over-allocation prevention", () => {
    const partial = matchBankTransaction({
      transaction: {
        id: "t2",
        txnDate: "2026-12-15",
        description: "IMPS/APEX INV-1002",
        reference: null,
        direction: "credit",
        amountPaise: 35_000,
      },
      customers,
      openInvoices,
      existingPayments: [],
    });
    expect(partial.candidates[0]).toMatchObject({
      kind: "partial_invoice",
      allocations: [{ invoiceId: "inv-2", amountPaise: 35_000 }],
      unallocatedPaise: 0,
    });

    // Receipt larger than single referenced invoice caps allocation at outstandingPaise
    const capped = matchBankTransaction({
      transaction: {
        id: "t2b",
        txnDate: "2026-12-15",
        description: "IMPS/APEX INV-1001",
        reference: null,
        direction: "credit",
        amountPaise: 75_000,
      },
      customers,
      openInvoices,
      existingPayments: [],
    });
    const inv1Match = capped.candidates.find((c) => c.allocations[0]?.invoiceId === "inv-1");
    expect(inv1Match?.allocations[0]?.amountPaise).toBe(60_000);
    expect(inv1Match?.unallocatedPaise).toBe(15_000);

    // Combined 60,000 + 80,000 = 140,000 for same customer
    const combined = matchBankTransaction({
      transaction: {
        id: "t3",
        txnDate: "2026-12-15",
        description: "RTGS/APEX COMPONENTS",
        reference: null,
        direction: "credit",
        amountPaise: 140_000,
      },
      customers,
      openInvoices,
      existingPayments: [],
    });
    expect(combined.candidates[0]).toMatchObject({
      kind: "combined_invoices",
      customerId: "c-apex",
      allocations: [
        { invoiceId: "inv-1", amountPaise: 60_000 },
        { invoiceId: "inv-2", amountPaise: 80_000 },
      ],
      unallocatedPaise: 0,
    });
  });

  it("prioritises linking existing payments without creating duplicates and supports on-account", () => {
    const existingPayments: ReconcileExistingPaymentInput[] = [
      {
        paymentId: "pay-1",
        customerId: "c-apex",
        paymentDate: "2026-12-15",
        amountPaise: 80_000,
        reference: "UTR-99",
      },
    ];

    const linked = matchBankTransaction({
      transaction: {
        id: "t4",
        txnDate: "2026-12-15",
        description: "NEFT/APEX",
        reference: "UTR-99",
        direction: "credit",
        amountPaise: 80_000,
      },
      customers,
      openInvoices,
      existingPayments,
    });
    expect(linked.candidates[0]).toMatchObject({
      kind: "link_existing_payment",
      existingPaymentId: "pay-1",
      confidence: "high",
      allocations: [],
    });

    // On-account when customer identified but no eligible open invoice exists on txnDate
    const onAccount = matchBankTransaction({
      transaction: {
        id: "t5",
        txnDate: "2026-12-15",
        description: "UPI/ZENITH FASTENERS",
        reference: null,
        direction: "credit",
        amountPaise: 25_000,
      },
      customers,
      openInvoices, // inv-3 issueDate is 2026-12-25 > txnDate 2026-12-15
      existingPayments: [],
    });
    expect(onAccount.candidates).toHaveLength(1);
    expect(onAccount.candidates[0]?.kind).toBe("on_account");
    expect(onAccount.candidates[0]?.customerId).toBe("c-zenith");
  });

  it("excludes invoices issued after txnDate, breaks ties deterministically, and explains unmatched rows", () => {
    const beforeIssue = matchBankTransaction({
      transaction: {
        id: "t6",
        txnDate: "2026-12-20",
        description: "NEFT INV-2001",
        reference: null,
        direction: "credit",
        amountPaise: 80_000,
      },
      customers,
      openInvoices,
      existingPayments: [],
    });
    // inv-3 (2026-12-25) must be excluded; inv-2 (c-apex, 80_000) may match on exact amount only
    expect(beforeIssue.candidates.every((c) => c.allocations[0]?.invoiceId !== "inv-3")).toBe(true);

    // Deterministic tie-breaking across two identical customers/invoices
    const tieRes = matchBankTransaction({
      transaction: {
        id: "t7",
        txnDate: "2026-12-20",
        description: "NEFT UNKNOWN PARTY",
        reference: null,
        direction: "credit",
        amountPaise: 50_000,
      },
      customers: [
        { customerId: "c-b", name: "Bravo", externalRef: null },
        { customerId: "c-a", name: "Alpha", externalRef: null },
      ],
      openInvoices: [
        {
          invoiceId: "inv-b",
          invoiceNumber: "INV-B",
          customerId: "c-b",
          issueDate: "2026-12-01",
          dueDate: "2026-12-10",
          outstandingPaise: 50_000,
        },
        {
          invoiceId: "inv-a",
          invoiceNumber: "INV-A",
          customerId: "c-a",
          issueDate: "2026-12-01",
          dueDate: "2026-12-10",
          outstandingPaise: 50_000,
        },
      ],
      existingPayments: [],
    });
    expect(tieRes.candidates.map((c) => c.customerId)).toEqual(["c-a", "c-b"]);

    // Unmatched transaction
    const unmatched = matchBankTransaction({
      transaction: {
        id: "t8",
        txnDate: "2026-12-20",
        description: "NEFT RANDOM REMITTER",
        reference: null,
        direction: "credit",
        amountPaise: 99_999,
      },
      customers,
      openInvoices,
      existingPayments: [],
    });
    expect(unmatched.candidates).toHaveLength(0);
    expect(unmatched.unmatchedReason).toBeTruthy();
  });

  it("blocks conflicting UTRs and alreadyLinked payments from linking, caps proximity-only linking at medium, and treats generic credits as unclassified", () => {
    expect(
      classifyBankTransaction({ direction: "credit", description: "NEFT CR", reference: null })
        .classification,
    ).toBe("unclassified");
    expect(
      classifyBankTransaction({ direction: "credit", description: "UPI CREDIT", reference: "UTR1" })
        .classification,
    ).toBe("unclassified");

    const conflictingUtr = matchBankTransaction({
      transaction: {
        id: "t9",
        txnDate: "2026-12-15",
        description: "NEFT/APEX COMPONENTS",
        reference: "UTR-222",
        direction: "credit",
        amountPaise: 80_000,
      },
      customers,
      openInvoices,
      existingPayments: [
        {
          paymentId: "pay-1",
          customerId: "c-apex",
          paymentDate: "2026-12-15",
          amountPaise: 80_000,
          reference: "UTR-111",
        },
        {
          paymentId: "pay-linked",
          customerId: "c-apex",
          paymentDate: "2026-12-15",
          amountPaise: 80_000,
          reference: "UTR-222",
          alreadyLinked: true,
        },
      ],
    });
    expect(conflictingUtr.candidates.some((c) => c.kind === "link_existing_payment")).toBe(false);

    const proximityOnly = matchBankTransaction({
      transaction: {
        id: "t10",
        txnDate: "2026-12-15",
        description: "NEFT/APEX COMPONENTS",
        reference: null,
        direction: "credit",
        amountPaise: 80_000,
      },
      customers,
      openInvoices,
      existingPayments: [
        {
          paymentId: "pay-no-ref",
          customerId: "c-apex",
          paymentDate: "2026-12-15",
          amountPaise: 80_000,
          reference: null,
        },
      ],
    });
    const linkCandidate = proximityOnly.candidates.find((c) => c.kind === "link_existing_payment");
    expect(linkCandidate?.confidence).toBe("medium");
  });
});
