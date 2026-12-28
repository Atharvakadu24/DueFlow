import { describe, expect, it, vi } from "vitest";
import { buildChaseQueueFromSnapshot, evaluateChaseWhatIfWithClient } from "@/lib/chase/service";
import type { ForecastSupabaseClient } from "@/lib/forecast/service";

describe("Chase Queue prioritisation service", () => {
  const orgId = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";

  it("excludes paid/voided invoices, uses partial outstanding amounts, and ranks deterministically", () => {
    const baseParams = {
      orgId,
      cashBufferPaise: 1_000_000, // ₹10,000 buffer
      latestCashBalance: { as_of_date: "2026-04-10", balance_paise: 1_200_000 }, // ₹12,000 opening cash
      invoiceBalances: [
        // Historical paid invoices so business history is sufficient (>= 3)
        {
          invoice_id: "hist-1",
          customer_id: "cust-a",
          issue_date: "2026-01-01",
          due_date: "2026-01-31",
          amount_paise: 200_000,
          outstanding_paise: 0,
          voided_at: null,
        },
        {
          invoice_id: "hist-2",
          customer_id: "cust-a",
          issue_date: "2026-02-01",
          due_date: "2026-03-02",
          amount_paise: 200_000,
          outstanding_paise: 0,
          voided_at: null,
        },
        {
          invoice_id: "hist-3",
          customer_id: "cust-b",
          issue_date: "2026-02-05",
          due_date: "2026-03-05",
          amount_paise: 200_000,
          outstanding_paise: 0,
          voided_at: null,
        },
        // Voided invoice (must be excluded)
        {
          invoice_id: "inv-void",
          customer_id: "cust-a",
          issue_date: "2026-03-10",
          due_date: "2026-03-20",
          amount_paise: 900_000,
          outstanding_paise: 0,
          voided_at: "2026-03-25T00:00:00Z",
        },
        // Partially paid open invoice (₹4,000 remaining)
        {
          invoice_id: "inv-partial",
          customer_id: "cust-a",
          issue_date: "2026-03-01",
          due_date: "2026-03-25",
          amount_paise: 600_000,
          outstanding_paise: 400_000,
          voided_at: null,
        },
        // Larger open invoice (₹8,000 remaining)
        {
          invoice_id: "inv-large",
          customer_id: "cust-b",
          issue_date: "2026-03-15",
          due_date: "2026-04-05",
          amount_paise: 800_000,
          outstanding_paise: 800_000,
          voided_at: null,
        },
      ],
      paymentAllocations: [
        { invoice_id: "hist-1", amount_paise: 200_000, payment_date: "2026-02-15" },
        { invoice_id: "hist-2", amount_paise: 200_000, payment_date: "2026-03-20" },
        { invoice_id: "hist-3", amount_paise: 200_000, payment_date: "2026-03-25" },
        { invoice_id: "inv-partial", amount_paise: 200_000, payment_date: "2026-03-26" },
      ],
      bills: [{ id: "bill-1", due_date: "2026-04-20", amount_paise: 1_200_000, status: "open" }],
      expectedFlows: [],
      invoiceNumbersById: new Map([
        ["inv-partial", "INV-PART"],
        ["inv-large", "INV-LARGE"],
        ["inv-void", "INV-VOID"],
      ]),
      customerNamesById: new Map([
        ["cust-a", "Alpha Forge"],
        ["cust-b", "Beta Steels"],
      ]),
      latestFollowUpsByInvoice: new Map(),
      latestPromisesByInvoice: new Map(),
      asOfDate: "2026-04-10",
    };

    const run1 = buildChaseQueueFromSnapshot(baseParams);
    const run2 = buildChaseQueueFromSnapshot(baseParams);

    expect(run1).toEqual(run2);
    expect(run1.totalEligibleOpenInvoices).toBe(2);
    expect(run1.hasSufficientBusinessHistory).toBe(true);
    expect(run1.items.map((i) => i.invoiceNumber)).not.toContain("INV-VOID");
    // Ranked by shortfall reduction (inv-large has higher shortfall impact than inv-partial)
    expect(run1.items[0]?.invoiceId).toBe("inv-large");
    expect(run1.items[1]?.invoiceId).toBe("inv-partial");
    expect(run1.items[1]?.outstandingPaise).toBe(400_000);
  });

  it("flags insufficient historical data honestly without fabricating collection estimates", () => {
    const queue = buildChaseQueueFromSnapshot({
      orgId,
      cashBufferPaise: 500_000,
      latestCashBalance: { as_of_date: "2026-04-10", balance_paise: 800_000 },
      invoiceBalances: [
        {
          invoice_id: "inv-only",
          customer_id: "cust-new",
          issue_date: "2026-03-01",
          due_date: "2026-04-01",
          amount_paise: 300_000,
          outstanding_paise: 300_000,
          voided_at: null,
        },
      ],
      paymentAllocations: [],
      bills: [{ id: "bill-1", due_date: "2026-04-20", amount_paise: 1_200_000, status: "open" }],
      expectedFlows: [],
      invoiceNumbersById: new Map([["inv-only", "INV-1"]]),
      customerNamesById: new Map([["cust-new", "New Buyer"]]),
      latestFollowUpsByInvoice: new Map(),
      latestPromisesByInvoice: new Map(),
      asOfDate: "2026-04-10",
    });

    expect(queue.hasSufficientBusinessHistory).toBe(false);
    expect(queue.items[0]?.hasSufficientHistory).toBe(false);
    expect(queue.items[0]?.estimatedMedianDaysFromAsOf).toBeNull();
    expect(queue.warnings.some((w) => /insufficient historical/i.test(w))).toBe(true);
  });

  it("evaluates what-if scenario without mutating DB and rejects cross-org invoice IDs", async () => {
    const writeSpy = vi.fn();
    const client = {
      from: vi.fn((table: string) => {
        if (table === "organisations") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                maybeSingle: vi.fn().mockResolvedValue({ data: { data_version: 1 }, error: null }),
              })),
            })),
          };
        }
        if (table === "cash_balances") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                lte: vi.fn(() => ({
                  order: vi.fn(() => ({
                    limit: vi.fn(() => ({
                      maybeSingle: vi.fn().mockResolvedValue({
                        data: { as_of_date: "2026-04-10", balance_paise: 600_000 },
                        error: null,
                      }),
                    })),
                  })),
                })),
              })),
            })),
          };
        }
        if (table === "invoice_balances") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn().mockResolvedValue({
                data: [
                  {
                    invoice_id: "inv-org-a",
                    customer_id: "cust-a",
                    invoice_number: "INV-A1",
                    issue_date: "2026-03-01",
                    due_date: "2026-04-01",
                    amount_paise: 400_000,
                    outstanding_paise: 400_000,
                    voided_at: null,
                  },
                ],
                error: null,
              }),
            })),
          };
        }
        if (table === "payment_allocations" || table === "customers") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn().mockResolvedValue({
                data: table === "customers" ? [{ id: "cust-a", name: "Alpha" }] : [],
                error: null,
              }),
            })),
          };
        }
        if (table === "bills" || table === "expected_flows") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                eq: vi.fn().mockResolvedValue({
                  data:
                    table === "bills"
                      ? [
                          {
                            id: "bill-1",
                            due_date: "2026-04-20",
                            amount_paise: 400_000,
                            status: "open",
                          },
                        ]
                      : [],
                  error: null,
                }),
              })),
            })),
          };
        }
        if (table === "follow_ups" || table === "promises") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                order: vi.fn().mockResolvedValue({ data: [], error: null }),
              })),
            })),
            insert: writeSpy,
            update: writeSpy,
          };
        }
        return { insert: writeSpy, update: writeSpy };
      }),
    } as unknown as ForecastSupabaseClient;

    const whatIf = await evaluateChaseWhatIfWithClient({
      supabase: client,
      orgId,
      cashBufferPaise: 500_000,
      invoiceId: "inv-org-a",
      chaseSuccessProbability: 0.5,
      chasePaymentDays: 7,
      asOfDate: "2026-04-10",
    });

    expect(whatIf.ok).toBe(true);
    expect(writeSpy).not.toHaveBeenCalled();

    const crossOrg = await evaluateChaseWhatIfWithClient({
      supabase: client,
      orgId,
      cashBufferPaise: 500_000,
      invoiceId: "inv-from-other-org",
      chaseSuccessProbability: 0.5,
      chasePaymentDays: 7,
      asOfDate: "2026-04-10",
    });

    expect(crossOrg.ok).toBe(false);
  });

  it("ranks no-shortfall candidates by extra expected cash in horizon, then amount, then days overdue", () => {
    const view = buildChaseQueueFromSnapshot({
      orgId,
      cashBufferPaise: 10_000,
      latestCashBalance: { as_of_date: "2026-04-10", balance_paise: 1_000_000 },
      invoiceBalances: [
        {
          invoice_id: "inv-newer",
          customer_id: "cust-a",
          issue_date: "2026-03-01",
          due_date: "2026-04-05",
          amount_paise: 200_000,
          outstanding_paise: 200_000,
          voided_at: null,
        },
        {
          invoice_id: "inv-older",
          customer_id: "cust-a",
          issue_date: "2026-02-01",
          due_date: "2026-03-01",
          amount_paise: 200_000,
          outstanding_paise: 200_000,
          voided_at: null,
        },
        {
          invoice_id: "inv-smaller",
          customer_id: "cust-a",
          issue_date: "2026-01-01",
          due_date: "2026-02-01",
          amount_paise: 100_000,
          outstanding_paise: 100_000,
          voided_at: null,
        },
      ],
      paymentAllocations: [],
      bills: [],
      expectedFlows: [],
      invoiceNumbersById: new Map([
        ["inv-newer", "INV-NEW"],
        ["inv-older", "INV-OLD"],
        ["inv-smaller", "INV-SMALL"],
      ]),
      customerNamesById: new Map([["cust-a", "Alpha"]]),
      latestFollowUpsByInvoice: new Map(),
      latestPromisesByInvoice: new Map(),
      asOfDate: "2026-04-10",
    });

    expect(view.baselineExpectedShortfallPaise).toBe(0);
    expect(view.items.map((i) => i.invoiceId)).toEqual(["inv-older", "inv-newer", "inv-smaller"]);
  });
});
