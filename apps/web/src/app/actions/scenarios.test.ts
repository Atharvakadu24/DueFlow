import { beforeEach, describe, expect, it, vi } from "vitest";
import { OrgAuthorizationError } from "@/lib/auth/org-context";

const { mockRequireOrgContext, mockCreateSupabaseServerClient, mockEvaluateOrgScenario } =
  vi.hoisted(() => ({
    mockRequireOrgContext: vi.fn(),
    mockCreateSupabaseServerClient: vi.fn(),
    mockEvaluateOrgScenario: vi.fn(),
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

vi.mock("@/lib/scenarios/service", async () => {
  const actual =
    await vi.importActual<typeof import("@/lib/scenarios/service")>("@/lib/scenarios/service");
  return {
    ...actual,
    evaluateOrgScenario: mockEvaluateOrgScenario,
  };
});

import {
  createScenarioAction,
  deleteScenarioAction,
  runScenarioAction,
  updateScenarioAction,
} from "./scenarios";

const ORG_A = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const CUST_1 = "11111111-1111-4111-8111-111111111111";
const SCEN_1 = "99999999-9999-4999-8999-999999999999";

describe("scenario server actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("enforces role permissions for viewer on create, update, and delete", async () => {
    mockRequireOrgContext.mockRejectedValue(
      new OrgAuthorizationError("Insufficient organisation permissions"),
    );

    const createRes = await createScenarioAction({
      name: "Test",
      assumptions: [{ type: "customer_delay", customerId: CUST_1, delayDays: 10 }],
    });
    expect(createRes).toEqual({ ok: false, error: "Insufficient organisation permissions" });

    const updateRes = await updateScenarioAction({
      scenarioId: SCEN_1,
      name: "Test",
      assumptions: [{ type: "customer_delay", customerId: CUST_1, delayDays: 10 }],
    });
    expect(updateRes).toEqual({ ok: false, error: "Insufficient organisation permissions" });

    const deleteRes = await deleteScenarioAction({ scenarioId: SCEN_1 });
    expect(deleteRes).toEqual({ ok: false, error: "Insufficient organisation permissions" });
  });

  it("prevents creating a scenario referencing a customer from another organisation", async () => {
    mockRequireOrgContext.mockResolvedValue({
      user: { id: "user-1", email: "accounts@example.test" },
      activeOrg: { orgId: ORG_A, role: "accounts", cashBufferPaise: 100000 },
      memberships: [],
    });

    const mockFrom = vi.fn().mockReturnValue({
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      in: vi.fn().mockResolvedValue({ data: [], error: null }),
    });
    mockCreateSupabaseServerClient.mockResolvedValue({ from: mockFrom });

    const res = await createScenarioAction({
      name: "Cross org customer",
      assumptions: [{ type: "customer_delay", customerId: CUST_1, delayDays: 15 }],
    });

    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error).toContain("do not belong to this organisation");
    }
  });

  it("runs scenario against activeOrg without mutating ledger or data_version", async () => {
    mockRequireOrgContext.mockResolvedValue({
      user: { id: "user-1", email: "viewer@example.test" },
      activeOrg: { orgId: ORG_A, role: "viewer", cashBufferPaise: 100000 },
      memberships: [],
    });

    const fromSpy = vi.fn();
    mockCreateSupabaseServerClient.mockResolvedValue({ from: fromSpy });
    mockEvaluateOrgScenario.mockResolvedValue({
      status: "ready",
      dataVersion: 4,
      engineVersion: "1.0.0",
      ranAt: "2026-12-29T12:00:00Z",
      comparison: {
        asOfDate: "2026-12-29",
        horizonDays: 56,
        simulations: 5000,
        seed: 123,
        openingCashPaise: 1000000,
        cashBufferPaise: 100000,
        baseline: {
          expectedEndingCashPaise: 1200000,
          minProjectedP50Paise: 900000,
          minProjectedP10Paise: 700000,
          horizonBreachProbability: 0,
          expectedShortfallPaise: 0,
        },
        scenario: {
          expectedEndingCashPaise: 1000000,
          minProjectedP50Paise: 700000,
          minProjectedP10Paise: 500000,
          horizonBreachProbability: 0.05,
          expectedShortfallPaise: 25000,
        },
        deltas: {
          endingCashDeltaPaise: -200000,
          minP50DeltaPaise: -200000,
          minP10DeltaPaise: -200000,
          breachProbabilityDelta: 0.05,
          expectedShortfallDeltaPaise: 25000,
        },
        weeklyComparison: [],
        explanations: ["Added one-time expense"],
        warnings: [],
      },
    });

    const res = await runScenarioAction({
      scenarioId: SCEN_1,
      assumptions: [
        {
          type: "one_time_expense",
          label: "Supplies",
          date: "2026-12-30",
          amountPaise: 200000,
        },
      ],
    });

    expect(res.ok).toBe(true);
    expect(mockEvaluateOrgScenario).toHaveBeenCalledWith(
      expect.objectContaining({
        orgId: ORG_A,
        cashBufferPaise: 100000,
      }),
    );
    // Viewer role does not write last_result_json or any table at all.
    expect(fromSpy).not.toHaveBeenCalled();
  });
});
