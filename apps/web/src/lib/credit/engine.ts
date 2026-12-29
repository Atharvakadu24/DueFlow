import {
  DEFAULT_HORIZON_DAYS,
  addCalendarDays,
  blendSurvivalCurves,
  diffCalendarDays,
  estimateBusinessSurvivalCurve,
  estimateCustomerSurvivalCurve,
  evaluateSurvivalAtDelay,
  runCashFlowForecast,
  type CashFlowForecastInput,
  type CashFlowForecastResult,
  type InvoiceObservationInput,
  type OpenInvoiceInput,
  type SurvivalCurve,
} from "@dueflow/engine";
import { formatHumanDate, formatInrFromPaise } from "@/lib/format";
import type { ForecastHeadlineMetrics, WeeklyComparisonPoint } from "@/lib/scenarios/engine";

export type CreditEvidenceLevel = "strong" | "moderate" | "insufficient";

export type CreditAssessmentTier =
  "lower_risk" | "increased_risk" | "significant_pressure" | "insufficient_evidence";

export interface CustomerPaymentBehaviourSummary {
  readonly customerId: string;
  readonly customerName: string;
  readonly paidInvoiceCount: number;
  readonly openInvoiceCount: number;
  readonly overdueInvoiceCount: number;
  readonly existingExposurePaise: number;
  readonly overdueExposurePaise: number;
  readonly typicalDelayDays: number | null;
  readonly blendedMedianDelayDays: number | null;
  readonly within7DaysProbability: number | null;
  readonly evidenceLevel: CreditEvidenceLevel;
}

export interface CreditEvaluationResult {
  readonly asOfDate: string;
  readonly horizonDays: number;
  readonly simulations: number;
  readonly seed: number;
  readonly openingCashPaise: number;
  readonly cashBufferPaise: number;
  readonly customer: CustomerPaymentBehaviourSummary;
  readonly proposedAmountPaise: number;
  readonly totalExposureAfterPaise: number;
  readonly proposedIssueDate: string;
  readonly proposedDueDate: string;
  readonly expectedCollectionDate: string | null;
  readonly expectedCollectionDayOffset: number | null;
  readonly collectsWithinHorizon: boolean;
  readonly baseline: ForecastHeadlineMetrics;
  readonly proposed: ForecastHeadlineMetrics;
  readonly deltas: {
    readonly endingCashDeltaPaise: number;
    readonly minP50DeltaPaise: number;
    readonly minP10DeltaPaise: number;
    readonly breachProbabilityDelta: number;
    readonly expectedShortfallDeltaPaise: number;
  };
  readonly weeklyComparison: readonly WeeklyComparisonPoint[];
  readonly assessment: CreditAssessmentTier;
  readonly assessmentLabel: string;
  readonly factors: readonly string[];
  readonly limitations: readonly string[];
}

export function findMedianDelayDays(curve: SurvivalCurve): number | null {
  for (const pt of curve.points) {
    if (pt.survivalProbability <= 0.5) {
      return pt.delayDays;
    }
  }
  return null;
}

function summarizeResult(result: CashFlowForecastResult): ForecastHeadlineMetrics {
  const weeks = result.weeklyForecast;
  const lastWeek = weeks[weeks.length - 1];
  return {
    expectedEndingCashPaise: lastWeek ? lastWeek.p50BalancePaise : result.openingCashPaise,
    minProjectedP50Paise:
      weeks.length > 0 ? Math.min(...weeks.map((w) => w.p50BalancePaise)) : result.openingCashPaise,
    minProjectedP10Paise:
      weeks.length > 0 ? Math.min(...weeks.map((w) => w.p10BalancePaise)) : result.openingCashPaise,
    horizonBreachProbability: result.horizonBreachProbability,
    expectedShortfallPaise: result.expectedShortfallPaise,
  };
}

function cloneBaselineInput(baselineInput: CashFlowForecastInput): {
  asOfDate: string;
  openingCashPaise: number;
  cashBufferPaise: number;
  openInvoices: OpenInvoiceInput[];
  expectedInflows: NonNullable<CashFlowForecastInput["expectedInflows"]>[number][];
  expectedOutflows: NonNullable<CashFlowForecastInput["expectedOutflows"]>[number][];
  options: CashFlowForecastInput["options"];
} {
  return {
    asOfDate: baselineInput.asOfDate,
    openingCashPaise: baselineInput.openingCashPaise,
    cashBufferPaise: baselineInput.cashBufferPaise,
    openInvoices: baselineInput.openInvoices.map((inv) => ({ ...inv })),
    expectedInflows: (baselineInput.expectedInflows ?? []).map((f) => ({ ...f })),
    expectedOutflows: (baselineInput.expectedOutflows ?? []).map((f) => ({ ...f })),
    options: { ...baselineInput.options },
  };
}

export function evaluateCreditExposure(params: {
  readonly baselineInput: CashFlowForecastInput;
  readonly observations: readonly InvoiceObservationInput[];
  readonly customerId: string;
  readonly customerName: string;
  readonly proposedAmountPaise: number;
  readonly proposedIssueDate: string;
  readonly proposedDueDate: string;
}): CreditEvaluationResult {
  const {
    baselineInput,
    observations,
    customerId,
    customerName,
    proposedAmountPaise,
    proposedIssueDate,
    proposedDueDate,
  } = params;
  const asOfDate = baselineInput.asOfDate;
  const horizonDays = baselineInput.options.horizonDays ?? DEFAULT_HORIZON_DAYS;

  const custObservations = observations.filter((obs) => obs.customerId === customerId);
  const businessCurve = estimateBusinessSurvivalCurve(observations, { observationDate: asOfDate });
  const customerCurve = estimateCustomerSurvivalCurve(custObservations, customerId, {
    observationDate: asOfDate,
  });
  const blended = blendSurvivalCurves(customerCurve, businessCurve);

  let openInvoiceCount = 0;
  let overdueInvoiceCount = 0;
  let existingExposurePaise = 0;
  let overdueExposurePaise = 0;

  for (const inv of baselineInput.openInvoices) {
    if (inv.customerId !== customerId) continue;
    openInvoiceCount += 1;
    existingExposurePaise += inv.outstandingPaise;
    if (inv.dueDate < asOfDate) {
      overdueInvoiceCount += 1;
      overdueExposurePaise += inv.outstandingPaise;
    }
  }

  const paidInvoiceCount = customerCurve.paidInvoiceCount;
  const evidenceLevel: CreditEvidenceLevel =
    paidInvoiceCount >= 5 ? "strong" : paidInvoiceCount >= 2 ? "moderate" : "insufficient";

  const typicalDelayDays = paidInvoiceCount >= 2 ? findMedianDelayDays(customerCurve) : null;
  const blendedMedianDelayDays = findMedianDelayDays(blended.curve);
  const within7DaysProbability =
    paidInvoiceCount >= 1
      ? Math.max(0, Math.min(1, 1 - evaluateSurvivalAtDelay(blended.curve, 7)))
      : null;

  const expectedCollectionDate =
    blendedMedianDelayDays !== null
      ? addCalendarDays(proposedDueDate, blendedMedianDelayDays)
      : null;
  const expectedCollectionDayOffset =
    expectedCollectionDate !== null ? diffCalendarDays(expectedCollectionDate, asOfDate) : null;
  const collectsWithinHorizon =
    expectedCollectionDayOffset !== null &&
    expectedCollectionDayOffset >= 1 &&
    expectedCollectionDayOffset <= horizonDays;

  // Extending credit NEVER increases openingCashPaise or immediate inflows;
  // it adds a single hypothetical open receivable collected per the customer's blended curve.
  const proposedInput = cloneBaselineInput(baselineInput);
  proposedInput.openInvoices.push({
    invoiceId: "proposed-credit-exposure",
    customerId,
    dueDate: proposedDueDate,
    outstandingPaise: proposedAmountPaise,
    survivalCurve: blended.curve,
  });

  const baselineResult = runCashFlowForecast(baselineInput);
  const proposedResult = runCashFlowForecast(proposedInput);

  const baseline = summarizeResult(baselineResult);
  const proposed = summarizeResult(proposedResult);

  const weeklyComparison: WeeklyComparisonPoint[] = baselineResult.weeklyForecast.map((bw, idx) => {
    const pw = proposedResult.weeklyForecast[idx] ?? bw;
    return {
      week: bw.week,
      date: bw.date,
      baselineP50Paise: bw.p50BalancePaise,
      scenarioP50Paise: pw.p50BalancePaise,
      deltaP50Paise: pw.p50BalancePaise - bw.p50BalancePaise,
      baselineP10Paise: bw.p10BalancePaise,
      scenarioP10Paise: pw.p10BalancePaise,
      baselineBreachProbability: bw.breachProbability,
      scenarioBreachProbability: pw.breachProbability,
    };
  });

  const breachDelta = proposed.horizonBreachProbability - baseline.horizonBreachProbability;
  const shortfallDelta = proposed.expectedShortfallPaise - baseline.expectedShortfallPaise;

  let assessment: CreditAssessmentTier;
  let assessmentLabel: string;

  if (evidenceLevel === "insufficient") {
    assessment = "insufficient_evidence";
    assessmentLabel = "Insufficient payment-history evidence";
  } else if (
    proposed.horizonBreachProbability >= 0.25 ||
    breachDelta >= 0.1 ||
    shortfallDelta >= 500_000 ||
    proposed.minProjectedP50Paise < baselineInput.cashBufferPaise
  ) {
    assessment = "significant_pressure";
    assessmentLabel = "Significant liquidity pressure";
  } else if (
    breachDelta > 0 ||
    shortfallDelta > 0 ||
    proposed.horizonBreachProbability >= 0.1 ||
    overdueExposurePaise > 0 ||
    !collectsWithinHorizon
  ) {
    assessment = "increased_risk";
    assessmentLabel = "Increased liquidity risk";
  } else {
    assessment = "lower_risk";
    assessmentLabel = "Lower projected liquidity risk";
  }

  const totalExposureAfterPaise = existingExposurePaise + proposedAmountPaise;
  const factors: string[] = [
    `${customerName} currently has ${formatInrFromPaise(existingExposurePaise)} open across ${openInvoiceCount} invoice(s)${overdueInvoiceCount > 0 ? ` (${overdueInvoiceCount} overdue totalling ${formatInrFromPaise(overdueExposurePaise)})` : ""}.`,
    `Proposed credit of ${formatInrFromPaise(proposedAmountPaise)} brings total exposure to ${formatInrFromPaise(totalExposureAfterPaise)}.`,
    paidInvoiceCount > 0
      ? `Observed history: ${paidInvoiceCount} settled/partially-paid invoice(s)${typicalDelayDays !== null ? `, customer median delay ${typicalDelayDays} day(s) past due` : ""}; blended median delay ${blendedMedianDelayDays ?? "uncertain"} day(s).`
      : "No settled invoice history for this customer; simulation falls back to business-wide payment behaviour.",
    expectedCollectionDate !== null
      ? collectsWithinHorizon
        ? `Expected collection around ${formatHumanDate(expectedCollectionDate)} (day +${expectedCollectionDayOffset}, inside the ${horizonDays}-day horizon).`
        : `Expected collection around ${formatHumanDate(expectedCollectionDate)} falls outside the ${horizonDays}-day forecast window, so it does not relieve near-term cash.`
      : `Collection timing could not be pinned within the ${horizonDays}-day window from available history.`,
    `Buffer breach probability: ${(baseline.horizonBreachProbability * 100).toFixed(1)}% baseline vs ${(proposed.horizonBreachProbability * 100).toFixed(1)}% with proposed credit; expected shortfall ${formatInrFromPaise(baseline.expectedShortfallPaise)} vs ${formatInrFromPaise(proposed.expectedShortfallPaise)}.`,
  ];

  const limitations: string[] = [
    "This evaluation is decision support only — not a credit score or a guarantee that the customer will pay.",
    "Extending credit does not add immediate cash; collections are simulated from historical payment delays.",
  ];
  if (evidenceLevel === "insufficient") {
    limitations.push(
      `Customer has fewer than 2 settled invoices (${paidInvoiceCount} observed); estimates rely heavily on business-wide payment patterns.`,
    );
  }

  return {
    asOfDate,
    horizonDays,
    simulations: baselineResult.simulations,
    seed: baselineResult.seed,
    openingCashPaise: baselineResult.openingCashPaise,
    cashBufferPaise: baselineResult.cashBufferPaise,
    customer: {
      customerId,
      customerName,
      paidInvoiceCount,
      openInvoiceCount,
      overdueInvoiceCount,
      existingExposurePaise,
      overdueExposurePaise,
      typicalDelayDays,
      blendedMedianDelayDays,
      within7DaysProbability,
      evidenceLevel,
    },
    proposedAmountPaise,
    totalExposureAfterPaise,
    proposedIssueDate,
    proposedDueDate,
    expectedCollectionDate,
    expectedCollectionDayOffset,
    collectsWithinHorizon,
    baseline,
    proposed,
    deltas: {
      endingCashDeltaPaise: proposed.expectedEndingCashPaise - baseline.expectedEndingCashPaise,
      minP50DeltaPaise: proposed.minProjectedP50Paise - baseline.minProjectedP50Paise,
      minP10DeltaPaise: proposed.minProjectedP10Paise - baseline.minProjectedP10Paise,
      breachProbabilityDelta: breachDelta,
      expectedShortfallDeltaPaise: shortfallDelta,
    },
    weeklyComparison,
    assessment,
    assessmentLabel,
    factors,
    limitations,
  };
}
