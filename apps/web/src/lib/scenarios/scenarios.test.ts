import { describe, expect, it } from "vitest";
import { estimateBusinessSurvivalCurve, type CashFlowForecastInput } from "@dueflow/engine";
import { runScenarioAgainstBaseline } from "./engine";
import { createScenarioSchema, type ScenarioAssumption } from "./schemas";

const CUST_1 = "11111111-1111-4111-8111-111111111111";
const INV_1 = "22222222-2222-4222-8222-222222222222";
const INV_2 = "33333333-3333-4333-8333-333333333333";

function buildTestBaselineInput(): CashFlowForecastInput {
  const curve = estimateBusinessSurvivalCurve(
    [
      {
        customerId: CUST_1,
        invoiceId: "hist-1",
        issueDate: "2026-10-01",
        dueDate: "2026-10-15",
        amountPaise: 10_000_000,
        payments: [{ paymentDate: "2026-10-20", amountPaise: 10_000_000 }],
        outstandingPaise: 0,
      },
    ],
    { observationDate: "2026-12-01" },
  );

  return {
    asOfDate: "2026-12-01",
    openingCashPaise: 15_000_000, // ₹1.5L
    cashBufferPaise: 10_000_000, // ₹1L
    openInvoices: [
      {
        invoiceId: INV_1,
        customerId: CUST_1,
        dueDate: "2026-12-10",
        outstandingPaise: 20_000_000, // ₹2L
        survivalCurve: curve,
      },
      {
        invoiceId: INV_2,
        customerId: CUST_1,
        dueDate: "2026-12-25",
        outstandingPaise: 15_000_000, // ₹1.5L
        survivalCurve: curve,
      },
    ],
    expectedInflows: [],
    expectedOutflows: [
      {
        id: "bill-1",
        date: "2026-12-12",
        amountPaise: 12_000_000, // ₹1.2L
      },
    ],
    options: {
      seed: 42,
      horizonDays: 56,
      simulations: 500,
      rho: 0.5,
    },
  };
}

const REFS = {
  customerNamesById: new Map([[CUST_1, "Apex Traders"]]),
  invoiceNumbersById: new Map([
    [INV_1, "INV-101"],
    [INV_2, "INV-102"],
  ]),
};

describe("Scenario Studio pure engine", () => {
  it("models customer payment delay without mutating baseline inputs", () => {
    const baseline = buildTestBaselineInput();
    const originalDue1 = baseline.openInvoices[0]?.dueDate;

    const comparison = runScenarioAgainstBaseline(
      baseline,
      [{ type: "customer_delay", customerId: CUST_1, delayDays: 30 }],
      REFS,
    );

    expect(baseline.openInvoices[0]?.dueDate).toBe(originalDue1);
    expect(comparison.scenario.minProjectedP50Paise).toBeLessThanOrEqual(
      comparison.baseline.minProjectedP50Paise,
    );
    expect(comparison.scenario.expectedShortfallPaise).toBeGreaterThanOrEqual(
      comparison.baseline.expectedShortfallPaise,
    );
    expect(comparison.explanations[0]).toContain("30 day(s) late");
  });

  it("models an additional one-time ₹2 lakh expense accurately", () => {
    const baseline = buildTestBaselineInput();

    const comparison = runScenarioAgainstBaseline(
      baseline,
      [
        {
          type: "one_time_expense",
          label: "Materials purchase",
          date: "2026-12-15",
          amountPaise: 20_000_000,
        },
      ],
      REFS,
    );

    expect(baseline.expectedOutflows).toHaveLength(1);
    expect(comparison.deltas.endingCashDeltaPaise).toBe(-20_000_000);
    expect(comparison.explanations[0]).toContain("Materials purchase");
  });

  it("models earlier incoming payment reducing shortfall / improving minimum cash", () => {
    const baseline = buildTestBaselineInput();

    const comparison = runScenarioAgainstBaseline(
      baseline,
      [{ type: "invoice_timing_shift", invoiceId: INV_2, shiftDays: -20 }],
      REFS,
    );

    expect(comparison.scenario.minProjectedP50Paise).toBeGreaterThanOrEqual(
      comparison.baseline.minProjectedP50Paise,
    );
    expect(comparison.explanations[0]).toContain("20 day(s) earlier");
  });

  it("clamps earlier payment shift to invoice issueDate instead of throwing", () => {
    const baseline = buildTestBaselineInput();
    const withIssueDate: CashFlowForecastInput = {
      ...baseline,
      openInvoices: baseline.openInvoices.map((inv) =>
        inv.invoiceId === INV_1 ? { ...inv, issueDate: "2026-12-01" } : inv,
      ),
    };

    const res = runScenarioAgainstBaseline(
      withIssueDate,
      [{ type: "invoice_timing_shift", invoiceId: INV_1, shiftDays: -30 }],
      REFS,
    );

    expect(res.warnings[0]).toContain("clamped to its issue date");
    expect(res.explanations[0]).toContain("30 day(s) earlier");
  });

  it("combines multiple assumptions deterministically and produces identical repeats", () => {
    const baseline = buildTestBaselineInput();
    const assumptions: ScenarioAssumption[] = [
      { type: "customer_delay", customerId: CUST_1, delayDays: 14 },
      {
        type: "one_time_expense",
        label: "Equipment repair",
        date: "2026-12-20",
        amountPaise: 5_000_000,
      },
    ];

    const run1 = runScenarioAgainstBaseline(baseline, assumptions, REFS);
    const run2 = runScenarioAgainstBaseline(baseline, assumptions, REFS);

    expect(run1).toEqual(run2);
    expect(run1.explanations).toHaveLength(2);
    expect(run1.weeklyComparison).toHaveLength(8);
  });

  it("warns when a one-time expense date falls outside the forecast horizon", () => {
    const baseline = buildTestBaselineInput();
    const res = runScenarioAgainstBaseline(
      baseline,
      [
        {
          type: "one_time_expense",
          label: "Future capex",
          date: "2027-04-01",
          amountPaise: 10_000_000,
        },
      ],
      REFS,
    );

    expect(res.warnings[0]).toContain("outside the 56-day forecast window");
    expect(res.deltas.endingCashDeltaPaise).toBe(0);
  });

  it("rejects invalid scenario inputs and boundaries via Zod", () => {
    expect(
      createScenarioSchema.safeParse({
        name: "",
        assumptions: [{ type: "customer_delay", customerId: CUST_1, delayDays: 10 }],
      }).success,
    ).toBe(false);

    expect(
      createScenarioSchema.safeParse({
        name: "Zero shift",
        assumptions: [{ type: "invoice_timing_shift", invoiceId: INV_1, shiftDays: 0 }],
      }).success,
    ).toBe(false);

    expect(
      createScenarioSchema.safeParse({
        name: "Negative expense",
        assumptions: [
          {
            type: "one_time_expense",
            label: "Bad",
            date: "2026-12-15",
            amountPaise: -500,
          },
        ],
      }).success,
    ).toBe(false);
  });
});
