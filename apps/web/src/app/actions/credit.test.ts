import { beforeEach, describe, expect, it, vi } from "vitest";
import { OrgAuthorizationError } from "@/lib/auth/org-context";

const { mockRequireOrgContext, mockCreateSupabaseServerClient, mockLoadOrgFinancialSnapshot } =
  vi.hoisted(() => ({
    mockRequireOrgContext: vi.fn(),
    mockCreateSupabaseServerClient: vi.fn(),
    mockLoadOrgFinancialSnapshot: vi.fn(),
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

vi.mock("@/lib/forecast/service", async () => {
  const actual =
    await vi.importActual<typeof import("@/lib/forecast/service")>("@/lib/forecast/service");
  return {
    ...actual,
    loadOrgFinancialSnapshot: mockLoadOrgFinancialSnapshot,
  };
});

import { evaluateCreditAction } from "./credit";

const ORG_A = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const CUST_1 = "11111111-1111-4111-8111-111111111111";

describe("credit decision server action", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("rejects unauthenticated callers and invalid inputs", async () => {
    mockRequireOrgContext.mockRejectedValue(new OrgAuthorizationError("Authentication required"));

    const unauth = await evaluateCreditAction({
      customerId: CUST_1,
      proposedAmountPaise: 100000,
      proposedIssueDate: "2026-12-29",
      proposedDueDate: "2027-01-28",
    });
    expect(unauth).toEqual({ ok: false, error: "Authentication required" });

    mockRequireOrgContext.mockResolvedValue({
      user: { id: "user-1", email: "viewer@example.test" },
      activeOrg: { orgId: ORG_A, role: "viewer", cashBufferPaise: 100000 },
      memberships: [],
    });

    const badDate = await evaluateCreditAction({
      customerId: CUST_1,
      proposedAmountPaise: 100000,
      proposedIssueDate: "2026-12-29",
      proposedDueDate: "2026-12-01",
    });
    expect(badDate.ok).toBe(false);
    if (!badDate.ok) {
      expect(badDate.error).toContain("cannot precede invoice date");
    }
  });

  it("rejects customers belonging to another organisation", async () => {
    mockRequireOrgContext.mockResolvedValue({
      user: { id: "user-1", email: "owner@example.test" },
      activeOrg: { orgId: ORG_A, role: "owner", cashBufferPaise: 100000 },
      memberships: [],
    });

    const maybeSingle = vi.fn().mockResolvedValue({ data: null, error: null });
    const eq2 = vi.fn().mockReturnValue({ maybeSingle });
    const eq1 = vi.fn().mockReturnValue({ eq: eq2 });
    const select = vi.fn().mockReturnValue({ eq: eq1 });

    mockCreateSupabaseServerClient.mockResolvedValue({
      from: vi.fn().mockReturnValue({ select }),
    });

    const res = await evaluateCreditAction({
      customerId: CUST_1,
      proposedAmountPaise: 30000000,
      proposedIssueDate: "2026-12-29",
      proposedDueDate: "2027-01-28",
    });

    expect(res).toEqual({
      ok: false,
      error: "Selected customer does not belong to the active organisation.",
    });
  });

  it("evaluates credit for viewer/owner/accounts without mutating any ledger table", async () => {
    mockRequireOrgContext.mockResolvedValue({
      user: { id: "user-1", email: "viewer@example.test" },
      activeOrg: { orgId: ORG_A, role: "viewer", cashBufferPaise: 100000 },
      memberships: [],
    });

    const maybeSingle = vi.fn().mockResolvedValue({
      data: { id: CUST_1, name: "Apex Traders" },
      error: null,
    });
    const eq2 = vi.fn().mockReturnValue({ maybeSingle });
    const eq1 = vi.fn().mockReturnValue({ eq: eq2 });
    const select = vi.fn().mockReturnValue({ eq: eq1 });

    const fromMock = vi.fn().mockReturnValue({ select });
    mockCreateSupabaseServerClient.mockResolvedValue({ from: fromMock });

    mockLoadOrgFinancialSnapshot.mockResolvedValue({
      dataVersion: 7,
      latestCashBalance: { as_of_date: "2026-12-29", balance_paise: 25_000_000 },
      invoiceBalances: [],
      paymentAllocations: [],
      bills: [],
      expectedFlows: [],
    });

    const res = await evaluateCreditAction({
      customerId: CUST_1,
      proposedAmountPaise: 30_000_000,
      proposedIssueDate: "2026-12-29",
      proposedDueDate: "2027-01-28",
    });

    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.data.dataVersion).toBe(7);
      expect(res.data.evaluation.customer.customerName).toBe("Apex Traders");
      expect(res.data.evaluation.openingCashPaise).toBe(25_000_000);
    }
  });
});
