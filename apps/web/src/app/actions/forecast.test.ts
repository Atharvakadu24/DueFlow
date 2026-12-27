import { beforeEach, describe, expect, it, vi } from "vitest";
import { OrgAuthorizationError } from "@/lib/auth/org-context";

const mockRequireOrgContext = vi.fn();
const mockCreateSupabaseServerClient = vi.fn();

vi.mock("@/lib/auth/org-context", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/auth/org-context")>();
  return {
    ...actual,
    requireOrgContext: (...args: unknown[]) => mockRequireOrgContext(...args),
  };
});

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: (...args: unknown[]) => mockCreateSupabaseServerClient(...args),
}));

import { recordCashBalanceAction } from "@/app/actions/forecast";

describe("recordCashBalanceAction", () => {
  const orgId = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
  const userId = "11111111-1111-1111-1111-111111111111";

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("rejects invalid INR amounts and dates via Zod before touching DB", async () => {
    const neg = await recordCashBalanceAction({ asOfDate: "2026-04-10", balanceInr: "-500" });
    expect(neg.ok).toBe(false);

    const badDecimals = await recordCashBalanceAction({
      asOfDate: "2026-04-10",
      balanceInr: "100.123",
    });
    expect(badDecimals.ok).toBe(false);

    const badDate = await recordCashBalanceAction({
      asOfDate: "10/04/2026",
      balanceInr: "1000",
    });
    expect(badDate.ok).toBe(false);

    expect(mockCreateSupabaseServerClient).not.toHaveBeenCalled();
  });

  it("rejects viewer role for cash balance updates", async () => {
    mockRequireOrgContext.mockRejectedValue(
      new OrgAuthorizationError("Insufficient organisation permissions for this action."),
    );

    const res = await recordCashBalanceAction({
      asOfDate: "2026-04-10",
      balanceInr: "250000.50",
    });

    expect(res.ok).toBe(false);
    expect(mockCreateSupabaseServerClient).not.toHaveBeenCalled();
  });

  it("upserts integer paise balance for accounts/owner roles", async () => {
    mockRequireOrgContext.mockResolvedValue({
      user: { id: userId, email: "accounts@example.test" },
      activeOrg: {
        orgId,
        name: "Acme",
        slug: "acme",
        role: "accounts",
        currencyCode: "INR",
        cashBufferPaise: 0,
      },
      memberships: [],
    });

    const upsertMock = vi.fn().mockResolvedValue({ error: null });
    mockCreateSupabaseServerClient.mockResolvedValue({
      from: vi.fn(() => ({ upsert: upsertMock })),
    });

    const res = await recordCashBalanceAction({
      asOfDate: "2026-04-10",
      balanceInr: "250000.50",
    });

    expect(res).toEqual({
      ok: true,
      asOfDate: "2026-04-10",
      balancePaise: 25_000_050,
    });
    expect(upsertMock).toHaveBeenCalledWith(
      {
        org_id: orgId,
        as_of_date: "2026-04-10",
        balance_paise: 25_000_050,
        recorded_by: userId,
      },
      { onConflict: "org_id,as_of_date" },
    );
  });
});
