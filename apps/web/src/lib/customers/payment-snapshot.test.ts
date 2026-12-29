import { describe, expect, it, vi } from "vitest";
import {
  computeCustomerPaymentSnapshot,
  type SnapshotAllocationRow,
  type SnapshotInvoiceRow,
} from "./payment-snapshot";
import { loadCustomersWithPaymentSnapshots } from "./service";

const CUST_A = "11111111-1111-4111-8111-111111111111";
const CUST_B = "22222222-2222-4222-8222-222222222222";
const ORG_A = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const AS_OF = "2026-12-30";

function makeAllocMap(rows: SnapshotAllocationRow[]): Map<string, SnapshotAllocationRow[]> {
  const map = new Map<string, SnapshotAllocationRow[]>();
  for (const r of rows) {
    const list = map.get(r.invoiceId) ?? [];
    list.push(r);
    map.set(r.invoiceId, list);
  }
  return map;
}

describe("Customer Payment Snapshot pure calculations", () => {
  it("computes outstanding, overdue, not-yet-due, and excludes partial/voided invoices from settled delay", () => {
    const invoices: SnapshotInvoiceRow[] = [
      // Partial payment: original 100k, remaining 40k, overdue
      {
        invoiceId: "inv-partial",
        customerId: CUST_A,
        invoiceNumber: "INV-1",
        issueDate: "2026-11-01",
        dueDate: "2026-12-10",
        amountPaise: 100000,
        outstandingPaise: 40000,
        voidedAt: null,
      },
      // Open not-yet-due: 60k
      {
        invoiceId: "inv-future",
        customerId: CUST_A,
        invoiceNumber: "INV-2",
        issueDate: "2026-12-20",
        dueDate: "2027-01-15",
        amountPaise: 60000,
        outstandingPaise: 60000,
        voidedAt: null,
      },
      // Voided: ignored completely
      {
        invoiceId: "inv-void",
        customerId: CUST_A,
        invoiceNumber: "INV-VOID",
        issueDate: "2026-11-01",
        dueDate: "2026-11-15",
        amountPaise: 999999,
        outstandingPaise: 999999,
        voidedAt: "2026-11-10T00:00:00Z",
      },
      // Fully settled by 2 payments (latest payment = 2026-12-15 -> +5 days late)
      {
        invoiceId: "inv-multi-pay",
        customerId: CUST_A,
        invoiceNumber: "INV-3",
        issueDate: "2026-11-01",
        dueDate: "2026-12-10",
        amountPaise: 50000,
        outstandingPaise: 0,
        voidedAt: null,
      },
      // Fully settled early (-3 days) by a single payment shared with INV-5
      {
        invoiceId: "inv-early",
        customerId: CUST_A,
        invoiceNumber: "INV-4",
        issueDate: "2026-11-01",
        dueDate: "2026-12-10",
        amountPaise: 30000,
        outstandingPaise: 0,
        voidedAt: null,
      },
      // Fully settled on time (0 days) by the same shared payment
      {
        invoiceId: "inv-ontime",
        customerId: CUST_A,
        invoiceNumber: "INV-5",
        issueDate: "2026-11-01",
        dueDate: "2026-12-07",
        amountPaise: 20000,
        outstandingPaise: 0,
        voidedAt: null,
      },
      // Another customer's invoice (ignored)
      {
        invoiceId: "inv-other-cust",
        customerId: CUST_B,
        invoiceNumber: "INV-B1",
        issueDate: "2026-11-01",
        dueDate: "2026-11-15",
        amountPaise: 80000,
        outstandingPaise: 80000,
        voidedAt: null,
      },
    ];

    const allocMap = makeAllocMap([
      { invoiceId: "inv-partial", amountPaise: 60000, paymentDate: "2026-12-15" },
      { invoiceId: "inv-multi-pay", amountPaise: 20000, paymentDate: "2026-12-08" },
      { invoiceId: "inv-multi-pay", amountPaise: 30000, paymentDate: "2026-12-15" },
      // One payment split across inv-early and inv-ontime on 2026-12-07
      { invoiceId: "inv-early", amountPaise: 30000, paymentDate: "2026-12-07" },
      { invoiceId: "inv-ontime", amountPaise: 20000, paymentDate: "2026-12-07" },
    ]);

    const snap = computeCustomerPaymentSnapshot({
      customerId: CUST_A,
      asOfDate: AS_OF,
      invoices,
      allocationsByInvoice: allocMap,
    });

    expect(snap.totalOutstandingPaise).toBe(100000);
    expect(snap.overduePaise).toBe(40000);
    expect(snap.notYetDuePaise).toBe(60000);
    expect(snap.openInvoiceCount).toBe(2);
    expect(snap.overdueInvoiceCount).toBe(1);
    // Settled delays: [-3, 0, +5] -> median = 0
    expect(snap.settledInvoiceCount).toBe(3);
    expect(snap.typicalDelayDays).toBe(0);
    // Only 3 settled in recent 90d and 0 in prior 90d -> insufficient_history
    expect(snap.trend).toBe("insufficient_history");
  });

  it("returns null typicalDelayDays and insufficient_history when 0 or 1 settled invoice exists", () => {
    const emptySnap = computeCustomerPaymentSnapshot({
      customerId: CUST_A,
      asOfDate: AS_OF,
      invoices: [],
      allocationsByInvoice: new Map(),
    });
    expect(emptySnap.settledInvoiceCount).toBe(0);
    expect(emptySnap.typicalDelayDays).toBeNull();
    expect(emptySnap.trend).toBe("insufficient_history");

    const oneSettled = computeCustomerPaymentSnapshot({
      customerId: CUST_A,
      asOfDate: AS_OF,
      invoices: [
        {
          invoiceId: "inv-1",
          customerId: CUST_A,
          invoiceNumber: "INV-1",
          issueDate: "2026-12-01",
          dueDate: "2026-12-10",
          amountPaise: 10000,
          outstandingPaise: 0,
          voidedAt: null,
        },
      ],
      allocationsByInvoice: makeAllocMap([
        { invoiceId: "inv-1", amountPaise: 10000, paymentDate: "2026-12-20" },
      ]),
    });
    expect(oneSettled.settledInvoiceCount).toBe(1);
    expect(oneSettled.typicalDelayDays).toBeNull();
    expect(oneSettled.trend).toBe("insufficient_history");
  });

  it("detects improving, stable, and slowing_down trends across two 90-day windows", () => {
    const makeWindowCase = (earlierDelays: [number, number], recentDelays: [number, number]) => {
      const invoices: SnapshotInvoiceRow[] = [
        // Earlier window (2026-07-04 .. 2026-10-01)
        {
          invoiceId: "e1",
          customerId: CUST_A,
          invoiceNumber: "E1",
          issueDate: "2026-08-01",
          dueDate: "2026-08-10",
          amountPaise: 10000,
          outstandingPaise: 0,
          voidedAt: null,
        },
        {
          invoiceId: "e2",
          customerId: CUST_A,
          invoiceNumber: "E2",
          issueDate: "2026-09-01",
          dueDate: "2026-09-10",
          amountPaise: 10000,
          outstandingPaise: 0,
          voidedAt: null,
        },
        // Recent window (2026-10-02 .. 2026-12-30)
        {
          invoiceId: "r1",
          customerId: CUST_A,
          invoiceNumber: "R1",
          issueDate: "2026-11-01",
          dueDate: "2026-11-10",
          amountPaise: 10000,
          outstandingPaise: 0,
          voidedAt: null,
        },
        {
          invoiceId: "r2",
          customerId: CUST_A,
          invoiceNumber: "R2",
          issueDate: "2026-12-01",
          dueDate: "2026-12-10",
          amountPaise: 10000,
          outstandingPaise: 0,
          voidedAt: null,
        },
      ];

      const shift = (iso: string, days: number) => {
        const dt = new Date(`${iso}T00:00:00Z`);
        dt.setUTCDate(dt.getUTCDate() + days);
        return dt.toISOString().slice(0, 10);
      };

      const allocs = makeAllocMap([
        { invoiceId: "e1", amountPaise: 10000, paymentDate: shift("2026-08-10", earlierDelays[0]) },
        { invoiceId: "e2", amountPaise: 10000, paymentDate: shift("2026-09-10", earlierDelays[1]) },
        { invoiceId: "r1", amountPaise: 10000, paymentDate: shift("2026-11-10", recentDelays[0]) },
        { invoiceId: "r2", amountPaise: 10000, paymentDate: shift("2026-12-10", recentDelays[1]) },
      ]);

      return computeCustomerPaymentSnapshot({
        customerId: CUST_A,
        asOfDate: AS_OF,
        invoices,
        allocationsByInvoice: allocs,
      });
    };

    expect(makeWindowCase([15, 15], [2, 2]).trend).toBe("improving");
    expect(makeWindowCase([5, 5], [6, 6]).trend).toBe("stable");
    expect(makeWindowCase([2, 2], [14, 14]).trend).toBe("slowing_down");
  });

  it("scopes all directory queries strictly to the server-provided organisation ID", async () => {
    const eqSpies: Array<{ table: string; col: string; val: string }> = [];
    const mockSupabase = {
      from: vi.fn((table: string) => ({
        select: vi.fn().mockReturnThis(),
        eq: vi.fn((col: string, val: string) => {
          eqSpies.push({ table, col, val });
          if (table === "customers") {
            return {
              order: vi.fn().mockResolvedValue({ data: [], error: null }),
            };
          }
          return Promise.resolve({ data: [], error: null });
        }),
      })),
    };

    const res = await loadCustomersWithPaymentSnapshots(
      mockSupabase as unknown as Parameters<typeof loadCustomersWithPaymentSnapshots>[0],
      ORG_A,
      AS_OF,
    );

    expect(res.error).toBeNull();
    expect(eqSpies).toEqual([
      { table: "customers", col: "org_id", val: ORG_A },
      { table: "invoice_balances", col: "org_id", val: ORG_A },
      { table: "payment_allocations", col: "org_id", val: ORG_A },
    ]);
  });
});
