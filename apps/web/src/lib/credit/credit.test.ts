import { describe, expect, it } from "vitest";
import {
  estimateBusinessSurvivalCurve,
  type CashFlowForecastInput,
  type InvoiceObservationInput,
} from "@dueflow/engine";
import { evaluateCreditExposure } from "./engine";

const CUST_GOOD = "11111111-1111-4111-8111-111111111111";
const CUST_LATE = "22222222-2222-4222-8222-222222222222";
const CUST_NEW = "33333333-3333-4333-8333-333333333333";

function makeObservations(): InvoiceObservationInput[] {
  const obs: InvoiceObservationInput[] = [];
  // 5 on-time invoices for CUST_GOOD
  for (let i = 1; i <= 5; i += 1) {
    obs.push({
      customerId: CUST_GOOD,
      invoiceId: `good-${i}`,
      issueDate: `2026-09-0${i}`,
      dueDate: `2026-10-0${i}`,
      amountPaise: 10_000_000,
      payments: [{ paymentDate: `2026-10-0${i}`, amountPaise: 10_000_000 }],
      outstandingPaise: 0,
    });
  }
  // 3 consistently 40-day-late invoices for CUST_LATE
  for (let i = 1; i <= 3; i += 1) {
    obs.push({
      customerId: CUST_LATE,
      invoiceId: `late-${i}`,
      issueDate: `2026-08-0${i}`,
      dueDate: `2026-09-0${i}`,
      amountPaise: 10_000_000,
      payments: [{ paymentDate: `2026-10-1${i}`, amountPaise: 10_000_000 }],
      outstandingPaise: 0,
    });
  }
  return obs;
}

function makeBaseline(observations: InvoiceObservationInput[]): CashFlowForecastInput {
  const curve = estimateBusinessSurvivalCurve(observations, { observationDate: "2026-12-01" });
  return {
    asOfDate: "2026-12-01",
    openingCashPaise: 15_000_000,
    cashBufferPaise: 5_000_000,
    openInvoices: [
      {
        invoiceId: "open-overdue-late",
        customerId: CUST_LATE,
        dueDate: "2026-11-15", // overdue as of 2026-12-01
        outstandingPaise: 20_000_000,
        survivalCurve: curve,
      },
    ],
    expectedInflows: [],
    expectedOutflows: [
      {
        id: "bill-1",
        date: "2026-12-10",
        amountPaise: 8_000_000,
      },
    ],
    options: {
      seed: 99,
      horizonDays: 56,
      simulations: 400,
      rho: 0.5,
    },
  };
}

describe("Credit Decision Intelligence pure engine", () => {
  it("evaluates a customer with strong payment history without adding immediate day-0 cash", () => {
    const obs = makeObservations();
    const baseline = makeBaseline(obs);
    const originalOpenCount = baseline.openInvoices.length;

    const res = evaluateCreditExposure({
      baselineInput: baseline,
      observations: obs,
      customerId: CUST_GOOD,
      customerName: "Apex Reliable",
      proposedAmountPaise: 30_000_000,
      proposedIssueDate: "2026-12-01",
      proposedDueDate: "2026-12-20",
    });

    // Baseline input is untouched and Week 1 before dueDate does not get immediate cash.
    expect(baseline.openInvoices).toHaveLength(originalOpenCount);
    expect(res.openingCashPaise).toBe(15_000_000);
    expect(res.weeklyComparison[0]?.deltaP50Paise).toBe(0);
    expect(res.customer.evidenceLevel).toBe("strong");
    expect(res.customer.paidInvoiceCount).toBe(5);
    expect(res.collectsWithinHorizon).toBe(true);
    expect(res.assessment).toBe("lower_risk");
  });

  it("flags consistently delayed and overdue customer as increased/significant risk", () => {
    const obs = makeObservations();
    const baseline = makeBaseline(obs);

    const res = evaluateCreditExposure({
      baselineInput: baseline,
      observations: obs,
      customerId: CUST_LATE,
      customerName: "Slow Payer Ltd",
      proposedAmountPaise: 50_000_000,
      proposedIssueDate: "2026-12-01",
      proposedDueDate: "2026-12-31",
    });

    expect(res.customer.overdueInvoiceCount).toBe(1);
    expect(res.customer.overdueExposurePaise).toBe(20_000_000);
    expect(res.customer.typicalDelayDays).toBeGreaterThanOrEqual(30);
    expect(res.totalExposureAfterPaise).toBe(70_000_000);
    expect(["increased_risk", "significant_pressure"]).toContain(res.assessment);
  });

  it("flags customer with insufficient payment history transparently", () => {
    const obs = makeObservations();
    const baseline = makeBaseline(obs);

    const res = evaluateCreditExposure({
      baselineInput: baseline,
      observations: obs,
      customerId: CUST_NEW,
      customerName: "Brand New Buyer",
      proposedAmountPaise: 15_000_000,
      proposedIssueDate: "2026-12-01",
      proposedDueDate: "2026-12-31",
    });

    expect(res.customer.evidenceLevel).toBe("insufficient");
    expect(res.customer.paidInvoiceCount).toBe(0);
    expect(res.assessment).toBe("insufficient_evidence");
    expect(res.limitations.some((l) => l.includes("fewer than 2 settled invoices"))).toBe(true);
  });

  it("distinguishes payment terms collecting outside the 56-day horizon and repeats deterministically", () => {
    const obs = makeObservations();
    const baseline = makeBaseline(obs);

    const run1 = evaluateCreditExposure({
      baselineInput: baseline,
      observations: obs,
      customerId: CUST_GOOD,
      customerName: "Apex Reliable",
      proposedAmountPaise: 30_000_000,
      proposedIssueDate: "2026-12-01",
      proposedDueDate: "2027-02-15", // 76 days out -> outside 56-day horizon
    });

    const run2 = evaluateCreditExposure({
      baselineInput: baseline,
      observations: obs,
      customerId: CUST_GOOD,
      customerName: "Apex Reliable",
      proposedAmountPaise: 30_000_000,
      proposedIssueDate: "2026-12-01",
      proposedDueDate: "2027-02-15",
    });

    expect(run1).toEqual(run2);
    expect(run1.collectsWithinHorizon).toBe(false);
    expect(run1.deltas.endingCashDeltaPaise).toBe(0);
  });

  it("never classifies a large exposure with insufficient history as lower_risk", () => {
    const obs = makeObservations();
    const baseline = makeBaseline(obs);

    const res = evaluateCreditExposure({
      baselineInput: baseline,
      observations: obs,
      customerId: CUST_NEW,
      customerName: "New Large Buyer",
      proposedAmountPaise: 1_000_000_000, // ₹1 Crore
      proposedIssueDate: "2026-12-01",
      proposedDueDate: "2026-12-20",
    });

    expect(res.assessment).toBe("insufficient_evidence");
    expect(res.assessment).not.toBe("lower_risk");
  });

  it("never classifies an already-stressed baseline (>=10% breach risk) as lower_risk", () => {
    const obs = makeObservations();
    const baseline = makeBaseline(obs);
    // Lower opening cash so baseline breach risk is elevated (>10%)
    const stressedBaseline: CashFlowForecastInput = {
      ...baseline,
      openingCashPaise: 12_000_000,
      cashBufferPaise: 5_000_000,
    };

    const res = evaluateCreditExposure({
      baselineInput: stressedBaseline,
      observations: obs,
      customerId: CUST_GOOD,
      customerName: "Apex Reliable",
      proposedAmountPaise: 10_000_000,
      proposedIssueDate: "2026-12-01",
      proposedDueDate: "2026-12-20",
    });

    expect(res.assessment).not.toBe("lower_risk");
  });
});
