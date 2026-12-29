import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { OrgAuthorizationError } from "@/lib/auth/org-context";
import { listBankTransactionsWithDuplicateFlags } from "@/lib/reconcile/service";

const { mockRequireOrgContext, mockCreateSupabaseServerClient } = vi.hoisted(() => ({
  mockRequireOrgContext: vi.fn(),
  mockCreateSupabaseServerClient: vi.fn(),
}));

vi.mock("@/lib/auth/org-context", async () => {
  const actual =
    await vi.importActual<typeof import("@/lib/auth/org-context")>("@/lib/auth/org-context");
  return {
    ...actual,
    requireOrgContext: mockRequireOrgContext,
  };
});

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: mockCreateSupabaseServerClient,
}));

import {
  confirmBankReconciliationAction,
  createBankStatementUploadAction,
  stageBankStatementAction,
} from "./reconcile";

const ORG_A = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const ORG_B = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
const STMT_1 = "11111111-1111-4111-8111-111111111111";
const STMT_2 = "22222222-2222-4222-8222-222222222222";
const TXN_1 = "33333333-3333-4333-8333-333333333333";
const CUST_1 = "44444444-4444-4444-8444-444444444444";
const INV_1 = "55555555-5555-4555-8555-555555555555";
const PAY_1 = "66666666-6666-4666-8666-666666666666";

describe("reconcile server actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("rejects viewer role on createBankStatementUploadAction and confirmBankReconciliationAction", async () => {
    mockRequireOrgContext.mockRejectedValue(
      new OrgAuthorizationError("Insufficient organisation permissions"),
    );

    const uploadRes = await createBankStatementUploadAction({
      fileName: "dec.csv",
      fileSizeBytes: 128,
      contentType: "text/csv",
      fileHashSha256: "a".repeat(64),
    });
    expect(uploadRes).toEqual({ ok: false, error: "Insufficient organisation permissions" });

    const confirmRes = await confirmBankReconciliationAction({
      transactionId: TXN_1,
      action: "mark_ignored",
    });
    expect(confirmRes).toEqual({ ok: false, error: "Insufficient organisation permissions" });
  });

  it("rejects duplicate statement file_hash_sha256 in the same organisation", async () => {
    mockRequireOrgContext.mockResolvedValue({
      user: { id: "user-1", email: "user@example.test" },
      activeOrg: { orgId: ORG_A, orgName: "Org A", orgSlug: "org-a", role: "accounts" },
      memberships: [],
    });

    const maybeSingle = vi.fn().mockResolvedValue({
      data: { id: STMT_1, file_name: "dec-2026.csv" },
      error: null,
    });
    const eq2 = vi.fn().mockReturnValue({ maybeSingle });
    const eq1 = vi.fn().mockReturnValue({ eq: eq2 });
    const select = vi.fn().mockReturnValue({ eq: eq1 });

    mockCreateSupabaseServerClient.mockResolvedValue({
      from: vi.fn().mockReturnValue({ select }),
    });

    const res = await createBankStatementUploadAction({
      fileName: "dec-2026-copy.csv",
      fileSizeBytes: 256,
      contentType: "text/csv",
      fileHashSha256: "b".repeat(64),
    });

    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error).toContain("already uploaded");
    }
  });

  it("rejects cross-organisation storage paths in stageBankStatementAction", async () => {
    mockRequireOrgContext.mockResolvedValue({
      user: { id: "user-1", email: "user@example.test" },
      activeOrg: { orgId: ORG_A, orgName: "Org A", orgSlug: "org-a", role: "owner" },
      memberships: [],
    });

    const res = await stageBankStatementAction({
      statementId: STMT_1,
      storagePath: `${ORG_B}/${STMT_1}/dec.csv`,
      fileName: "dec.csv",
      fileHashSha256: "c".repeat(64),
      sourceType: "csv",
    });

    expect(res).toEqual({ ok: false, error: "Invalid organisation storage path" });
  });

  it("stages validated bank statement rows and matching suggestions via stage_bank_statement RPC", async () => {
    mockRequireOrgContext.mockResolvedValue({
      user: { id: "user-1", email: "user@example.test" },
      activeOrg: { orgId: ORG_A, orgName: "Org A", orgSlug: "org-a", role: "accounts" },
      memberships: [],
    });

    const csvText = [
      "txn_date,description,reference,debit,credit,balance",
      "21/12/2026,NEFT APEX TRADERS INV-101,UTR101,,1000.00,5000.00",
    ].join("\n");
    const csvBuffer = Buffer.from(csvText, "utf8");
    const sha256 = createHash("sha256").update(csvBuffer).digest("hex");

    const download = vi.fn().mockResolvedValue({
      data: {
        arrayBuffer: async () =>
          csvBuffer.buffer.slice(csvBuffer.byteOffset, csvBuffer.byteOffset + csvBuffer.byteLength),
      },
      error: null,
    });

    const rpc = vi.fn().mockResolvedValue({
      data: {
        statement_id: STMT_1,
        row_count: 1,
        duplicate_fingerprint_count: 0,
      },
      error: null,
    });

    const customersQuery = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockResolvedValue({
        data: [{ id: CUST_1, name: "Apex Traders", external_ref: "APEX-1" }],
        error: null,
      }),
    };
    const invoicesQuery = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      not: vi.fn().mockResolvedValue({
        data: [
          {
            invoice_id: INV_1,
            invoice_number: "INV-101",
            customer_id: CUST_1,
            issue_date: "2026-12-01",
            due_date: "2026-12-15",
            outstanding_paise: 100000,
            status: "open",
          },
        ],
        error: null,
      }),
    };
    const paymentsQuery = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockResolvedValue({ data: [], error: null }),
    };
    const linkedQuery = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      not: vi.fn().mockResolvedValue({ data: [], error: null }),
    };

    mockCreateSupabaseServerClient.mockResolvedValue({
      storage: { from: vi.fn().mockReturnValue({ download }) },
      from: vi.fn((table: string) => {
        if (table === "customers") return customersQuery;
        if (table === "invoice_balances") return invoicesQuery;
        if (table === "payments") return paymentsQuery;
        return linkedQuery;
      }),
      rpc,
    });

    const res = await stageBankStatementAction({
      statementId: STMT_1,
      storagePath: `${ORG_A}/${STMT_1}/dec.csv`,
      fileName: "dec.csv",
      fileHashSha256: sha256,
      sourceType: "csv",
    });

    expect(res).toEqual({
      ok: true,
      data: {
        statementId: STMT_1,
        rowCount: 1,
        duplicateFingerprintCount: 0,
        invalidRowCount: 0,
        warningCount: 0,
      },
    });
    expect(rpc).toHaveBeenCalledWith(
      "stage_bank_statement",
      expect.objectContaining({
        p_org_id: ORG_A,
        p_statement_id: STMT_1,
        p_file_hash_sha256: sha256,
      }),
    );
  });

  it("validates confirmBankReconciliationAction inputs and maps RPC result", async () => {
    mockRequireOrgContext.mockResolvedValue({
      user: { id: "user-1", email: "user@example.test" },
      activeOrg: { orgId: ORG_A, orgName: "Org A", orgSlug: "org-a", role: "owner" },
      memberships: [],
    });

    const invalidRes = await confirmBankReconciliationAction({
      transactionId: TXN_1,
      action: "record_payment_allocate",
      customerId: CUST_1,
      allocations: [],
    });
    expect(invalidRes.ok).toBe(false);

    const rpc = vi.fn().mockResolvedValue({
      data: {
        status: "confirmed",
        replayed: false,
        transaction_id: TXN_1,
        payment_id: PAY_1,
        action_taken: "record_payment_allocate",
        allocated_paise: 100000,
        unallocated_paise: 0,
        matched_invoice_ids: [INV_1],
      },
      error: null,
    });

    mockCreateSupabaseServerClient.mockResolvedValue({ rpc });

    const okRes = await confirmBankReconciliationAction({
      transactionId: TXN_1,
      action: "record_payment_allocate",
      customerId: CUST_1,
      allocations: [{ invoiceId: INV_1, amountPaise: 100000 }],
      idempotencyKey: "confirm-1",
    });

    expect(okRes).toEqual({
      ok: true,
      data: {
        status: "confirmed",
        replayed: false,
        transactionId: TXN_1,
        paymentId: PAY_1,
        actionTaken: "record_payment_allocate",
        allocatedPaise: 100000,
        unallocatedPaise: 0,
        matchedInvoiceIds: [INV_1],
      },
    });
  });

  it("flags cross-statement duplicate fingerprints without flagging same-statement legitimate rows", async () => {
    const fpShared = "d".repeat(64);
    const fpUnique = "e".repeat(64);

    const mainRows = [
      {
        id: TXN_1,
        org_id: ORG_A,
        statement_id: STMT_1,
        row_number: 1,
        txn_date: "2026-12-21",
        description: "NEFT SAME",
        reference: "UTR1",
        direction: "credit",
        amount_paise: 50000,
        balance_paise: null,
        classification: "customer_receipt_candidate",
        txn_fingerprint: fpShared,
        reconciliation_status: "unmatched",
        action_taken: null,
        matched_customer_id: null,
        matched_payment_id: null,
        matched_bill_id: null,
        matched_invoice_ids: [],
        match_confidence: null,
        match_reasons: [],
        confirmed_at: null,
      },
      {
        id: "77777777-7777-4777-8777-777777777777",
        org_id: ORG_A,
        statement_id: STMT_1,
        row_number: 2,
        txn_date: "2026-12-21",
        description: "NEFT UNIQUE",
        reference: "UTR2",
        direction: "credit",
        amount_paise: 25000,
        balance_paise: null,
        classification: "customer_receipt_candidate",
        txn_fingerprint: fpUnique,
        reconciliation_status: "unmatched",
        action_taken: null,
        matched_customer_id: null,
        matched_payment_id: null,
        matched_bill_id: null,
        matched_invoice_ids: [],
        match_confidence: null,
        match_reasons: [],
        confirmed_at: null,
      },
    ];

    const fpLookupRows = [
      { txn_fingerprint: fpShared, statement_id: STMT_1 },
      { txn_fingerprint: fpShared, statement_id: STMT_2 },
      { txn_fingerprint: fpUnique, statement_id: STMT_1 },
      { txn_fingerprint: fpUnique, statement_id: STMT_1 },
    ];

    let callCount = 0;
    const mockSupabase = {
      from: vi.fn(() => {
        callCount += 1;
        if (callCount === 1) {
          return {
            select: vi.fn().mockReturnThis(),
            eq: vi.fn().mockReturnThis(),
            order: vi.fn().mockReturnThis(),
            limit: vi.fn().mockResolvedValue({ data: mainRows, error: null }),
          };
        }
        return {
          select: vi.fn().mockReturnThis(),
          eq: vi.fn().mockReturnThis(),
          in: vi.fn().mockResolvedValue({ data: fpLookupRows, error: null }),
        };
      }),
    };

    const result = await listBankTransactionsWithDuplicateFlags(
      mockSupabase as unknown as Parameters<typeof listBankTransactionsWithDuplicateFlags>[0],
      ORG_A,
    );

    expect(result[0]?.possibleDuplicate).toBe(true);
    expect(result[0]?.otherStatementIds).toEqual([STMT_2]);
    expect(result[1]?.possibleDuplicate).toBe(false);
    expect(result[1]?.otherStatementIds).toEqual([]);
  });
});
