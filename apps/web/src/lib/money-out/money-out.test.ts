import { describe, expect, it, vi } from "vitest";
import { hasMinimumRole } from "@/lib/auth/org-context";
import {
  buildMoneyOutViewModel,
  filterAndSortMoneyOutBills,
  loadMoneyOutWithClient,
} from "@/lib/money-out/service";

describe("Money Out view model, filtering, and scoping", () => {
  const orgId = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
  const asOfDate = "2026-04-10";

  it("aggregates outstanding, due-soon (0..7d), overdue, and upcoming expected outflows", () => {
    const model = buildMoneyOutViewModel({
      orgId,
      asOfDate,
      bills: [
        {
          id: "b1",
          external_ref: "BILL-01",
          vendor_name: "Steel Suppliers",
          due_date: "2026-04-05",
          amount_paise: 120_000,
          status: "open",
          paid_date: null,
        },
        {
          id: "b2",
          external_ref: "BILL-02",
          vendor_name: "Power Utility",
          due_date: "2026-04-15",
          amount_paise: 80_000,
          status: "open",
          paid_date: null,
        },
        {
          id: "b3",
          external_ref: "BILL-03",
          vendor_name: "Logistics Co",
          due_date: "2026-04-28",
          amount_paise: 200_000,
          status: "open",
          paid_date: null,
        },
        {
          id: "b4",
          external_ref: "BILL-04",
          vendor_name: "Settled Vendor",
          due_date: "2026-04-01",
          amount_paise: 50_000,
          status: "paid",
          paid_date: "2026-04-01",
        },
        {
          id: "b5",
          external_ref: null,
          vendor_name: "Cancelled Vendor",
          due_date: "2026-04-12",
          amount_paise: 30_000,
          status: "cancelled",
          paid_date: null,
        },
      ],
      expectedFlows: [
        {
          id: "f1",
          label: "Payroll",
          expected_date: "2026-04-30",
          amount_paise: 300_000,
          direction: "outflow",
          is_active: true,
        },
        {
          id: "f2",
          label: "Past Outflow",
          expected_date: "2026-04-02",
          amount_paise: 100_000,
          direction: "outflow",
          is_active: true,
        },
        {
          id: "f3",
          label: "Inactive Outflow",
          expected_date: "2026-04-20",
          amount_paise: 90_000,
          direction: "outflow",
          is_active: false,
        },
        {
          id: "f4",
          label: "Customer Advance",
          expected_date: "2026-04-20",
          amount_paise: 75_000,
          direction: "inflow",
          is_active: true,
        },
      ],
    });

    expect(model.totalOutstandingPaise).toBe(400_000);
    expect(model.openBillCount).toBe(3);
    expect(model.overduePaise).toBe(120_000);
    expect(model.overdueCount).toBe(1);
    expect(model.dueSoonPaise).toBe(80_000);
    expect(model.dueSoonCount).toBe(1);
    expect(model.upcomingExpectedOutflowsPaise).toBe(300_000);
    expect(model.upcomingExpectedOutflowsCount).toBe(1);
  });

  it("filters by status, searches vendor/reference, and sorts by dueDate and amount", () => {
    const model = buildMoneyOutViewModel({
      orgId,
      asOfDate,
      bills: [
        {
          id: "b1",
          external_ref: "BILL-01",
          vendor_name: "Alpha Steel",
          due_date: "2026-04-05",
          amount_paise: 120_000,
          status: "open",
          paid_date: null,
        },
        {
          id: "b2",
          external_ref: "BILL-02",
          vendor_name: "Beta Power",
          due_date: "2026-04-15",
          amount_paise: 300_000,
          status: "open",
          paid_date: null,
        },
        {
          id: "b3",
          external_ref: "BILL-03",
          vendor_name: "Gamma Paid",
          due_date: "2026-04-01",
          amount_paise: 50_000,
          status: "paid",
          paid_date: "2026-04-01",
        },
      ],
      expectedFlows: [],
    });

    expect(
      filterAndSortMoneyOutBills(model.bills, {
        filter: "overdue",
        search: "",
        sortBy: "dueDate",
        sortDir: "asc",
      }).map((b) => b.id),
    ).toEqual(["b1"]);

    expect(
      filterAndSortMoneyOutBills(model.bills, {
        filter: "upcoming",
        search: "",
        sortBy: "dueDate",
        sortDir: "asc",
      }).map((b) => b.id),
    ).toEqual(["b2"]);

    expect(
      filterAndSortMoneyOutBills(model.bills, {
        filter: "paid",
        search: "",
        sortBy: "dueDate",
        sortDir: "asc",
      }).map((b) => b.id),
    ).toEqual(["b3"]);

    expect(
      filterAndSortMoneyOutBills(model.bills, {
        filter: "all",
        search: "BILL-02",
        sortBy: "amount",
        sortDir: "desc",
      }).map((b) => b.id),
    ).toEqual(["b2"]);

    expect(
      filterAndSortMoneyOutBills(model.bills, {
        filter: "all",
        search: "",
        sortBy: "amount",
        sortDir: "desc",
      }).map((b) => b.id),
    ).toEqual(["b2", "b1", "b3"]);
  });

  it("handles empty datasets and enforces org scoping and error handling in loader", async () => {
    const emptyModel = buildMoneyOutViewModel({
      orgId,
      asOfDate,
      bills: [],
      expectedFlows: [],
    });
    expect(emptyModel.totalOutstandingPaise).toBe(0);
    expect(emptyModel.bills).toEqual([]);
    expect(emptyModel.upcomingOutflows).toEqual([]);

    const eqBillsSpy = vi.fn(() => ({
      order: vi.fn().mockResolvedValue({ data: [], error: null }),
    }));
    const eqFlowsSpy = vi.fn(() => ({
      eq: vi.fn(() => ({
        eq: vi.fn(() => ({
          order: vi.fn().mockResolvedValue({ data: [], error: null }),
        })),
      })),
    }));

    const okClient = {
      from: vi.fn((table: string) => {
        if (table === "bills") {
          return { select: vi.fn(() => ({ eq: eqBillsSpy })) };
        }
        return { select: vi.fn(() => ({ eq: eqFlowsSpy })) };
      }),
    };

    const okOutcome = await loadMoneyOutWithClient({
      supabase: okClient as never,
      orgId,
      asOfDate,
    });
    expect(okOutcome.status).toBe("ready");
    expect(eqBillsSpy).toHaveBeenCalledWith("org_id", orgId);
    expect(eqFlowsSpy).toHaveBeenCalledWith("org_id", orgId);

    const errClient = {
      from: vi.fn(() => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            order: vi.fn().mockResolvedValue({ data: null, error: { message: "db error" } }),
            eq: vi.fn(() => ({
              eq: vi.fn(() => ({
                order: vi.fn().mockResolvedValue({ data: [], error: null }),
              })),
            })),
          })),
        })),
      })),
    };

    const errOutcome = await loadMoneyOutWithClient({
      supabase: errClient as never,
      orgId,
      asOfDate,
    });
    expect(errOutcome.status).toBe("error");
  });

  it("enforces import write role permissions cleanly", () => {
    expect(hasMinimumRole("viewer", "accounts")).toBe(false);
    expect(hasMinimumRole("accounts", "accounts")).toBe(true);
    expect(hasMinimumRole("owner", "accounts")).toBe(true);
  });

  it("rejects unexpected bill statuses explicitly in builder and returns error outcome in loader", async () => {
    expect(() =>
      buildMoneyOutViewModel({
        orgId,
        asOfDate,
        bills: [
          {
            id: "b-bad",
            external_ref: null,
            vendor_name: "Unknown Status Vendor",
            due_date: "2026-04-12",
            amount_paise: 10_000,
            status: "draft",
            paid_date: null,
          },
        ],
        expectedFlows: [],
      }),
    ).toThrow(/Unexpected bill status/);

    const badClient = {
      from: vi.fn((table: string) => {
        if (table === "bills") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                order: vi.fn().mockResolvedValue({
                  data: [
                    {
                      id: "b-bad",
                      external_ref: null,
                      vendor_name: "Unknown Status Vendor",
                      due_date: "2026-04-12",
                      amount_paise: 10_000,
                      status: "draft",
                      paid_date: null,
                    },
                  ],
                  error: null,
                }),
              })),
            })),
          };
        }
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              eq: vi.fn(() => ({
                eq: vi.fn(() => ({
                  order: vi.fn().mockResolvedValue({ data: [], error: null }),
                })),
              })),
            })),
          })),
        };
      }),
    };

    const outcome = await loadMoneyOutWithClient({
      supabase: badClient as never,
      orgId,
      asOfDate,
    });
    expect(outcome.status).toBe("error");
  });
});
