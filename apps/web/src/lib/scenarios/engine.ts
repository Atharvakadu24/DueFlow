import {
  DEFAULT_HORIZON_DAYS,
  addCalendarDays,
  diffCalendarDays,
  runCashFlowForecast,
  type CashFlowForecastInput,
  type CashFlowForecastResult,
  type OpenInvoiceInput,
  type ScheduledCashFlowInput,
} from "@dueflow/engine";
import { formatHumanDate, formatInrFromPaise } from "@/lib/format";
import type { ScenarioAssumption } from "./schemas";

export interface ScenarioReferenceMaps {
  readonly customerNamesById: ReadonlyMap<string, string>;
  readonly invoiceNumbersById: ReadonlyMap<string, string>;
}

export interface ForecastHeadlineMetrics {
  readonly expectedEndingCashPaise: number;
  readonly minProjectedP50Paise: number;
  readonly minProjectedP10Paise: number;
  readonly horizonBreachProbability: number;
  readonly expectedShortfallPaise: number;
}

export interface WeeklyComparisonPoint {
  readonly week: number;
  readonly date: string;
  readonly baselineP50Paise: number;
  readonly scenarioP50Paise: number;
  readonly deltaP50Paise: number;
  readonly baselineP10Paise: number;
  readonly scenarioP10Paise: number;
  readonly baselineBreachProbability: number;
  readonly scenarioBreachProbability: number;
}

export interface ScenarioComparisonResult {
  readonly asOfDate: string;
  readonly horizonDays: number;
  readonly simulations: number;
  readonly seed: number;
  readonly openingCashPaise: number;
  readonly cashBufferPaise: number;
  readonly baseline: ForecastHeadlineMetrics;
  readonly scenario: ForecastHeadlineMetrics;
  readonly deltas: {
    readonly endingCashDeltaPaise: number;
    readonly minP50DeltaPaise: number;
    readonly minP10DeltaPaise: number;
    readonly breachProbabilityDelta: number;
    readonly expectedShortfallDeltaPaise: number;
  };
  readonly weeklyComparison: readonly WeeklyComparisonPoint[];
  readonly explanations: readonly string[];
  readonly warnings: readonly string[];
}

function cloneForecastInput(input: CashFlowForecastInput): {
  asOfDate: string;
  openingCashPaise: number;
  cashBufferPaise: number;
  openInvoices: OpenInvoiceInput[];
  expectedInflows: ScheduledCashFlowInput[];
  expectedOutflows: ScheduledCashFlowInput[];
  options: CashFlowForecastInput["options"];
} {
  return {
    asOfDate: input.asOfDate,
    openingCashPaise: input.openingCashPaise,
    cashBufferPaise: input.cashBufferPaise,
    openInvoices: input.openInvoices.map((inv) => ({ ...inv })),
    expectedInflows: (input.expectedInflows ?? []).map((flow) => ({ ...flow })),
    expectedOutflows: (input.expectedOutflows ?? []).map((flow) => ({ ...flow })),
    options: { ...input.options },
  };
}

export function applyScenarioAssumptionsToForecastInput(
  baselineInput: CashFlowForecastInput,
  assumptions: readonly ScenarioAssumption[],
  refs: ScenarioReferenceMaps,
): {
  readonly scenarioInput: CashFlowForecastInput;
  readonly explanations: readonly string[];
  readonly warnings: readonly string[];
} {
  const cloned = cloneForecastInput(baselineInput);
  const horizonDays = baselineInput.options.horizonDays ?? DEFAULT_HORIZON_DAYS;
  const explanations: string[] = [];
  const warnings: string[] = [];

  for (let i = 0; i < assumptions.length; i += 1) {
    const assumption = assumptions[i];
    if (!assumption) continue;

    if (assumption.type === "customer_delay") {
      const custName = refs.customerNamesById.get(assumption.customerId) ?? "Selected customer";
      let affectedCount = 0;
      let affectedPaise = 0;

      cloned.openInvoices = cloned.openInvoices.map((inv) => {
        if (inv.customerId !== assumption.customerId) {
          return inv;
        }
        affectedCount += 1;
        affectedPaise += inv.outstandingPaise;
        return {
          ...inv,
          dueDate: addCalendarDays(inv.dueDate, assumption.delayDays),
        };
      });

      if (affectedCount === 0) {
        warnings.push(
          `Customer "${custName}" currently has no open invoices; a ${assumption.delayDays}-day delay had no effect.`,
        );
      } else {
        explanations.push(
          `${custName} pays ${assumption.delayDays} day(s) late across ${affectedCount} open invoice(s) (${formatInrFromPaise(affectedPaise)}).`,
        );
      }
    } else if (assumption.type === "one_time_expense") {
      const offset = diffCalendarDays(assumption.date, baselineInput.asOfDate);

      if (offset < 1 || offset > horizonDays) {
        warnings.push(
          `Expense "${assumption.label}" (${formatHumanDate(assumption.date)}) falls outside the ${horizonDays}-day forecast window (${formatHumanDate(addCalendarDays(baselineInput.asOfDate, 1))} – ${formatHumanDate(addCalendarDays(baselineInput.asOfDate, horizonDays))}).`,
        );
      } else {
        cloned.expectedOutflows.push({
          id: `scenario-expense-${i + 1}`,
          date: assumption.date,
          amountPaise: assumption.amountPaise,
        });
        explanations.push(
          `Added one-time expense "${assumption.label}" of ${formatInrFromPaise(assumption.amountPaise)} on ${formatHumanDate(assumption.date)} (day +${offset}).`,
        );
      }
    } else if (assumption.type === "invoice_timing_shift") {
      const invNumber = refs.invoiceNumbersById.get(assumption.invoiceId) ?? "Selected invoice";
      let found = false;
      let amountPaise = 0;
      let clampedToIssueDate = false;

      cloned.openInvoices = cloned.openInvoices.map((inv) => {
        if (inv.invoiceId !== assumption.invoiceId) {
          return inv;
        }
        found = true;
        amountPaise = inv.outstandingPaise;
        let nextDueDate = addCalendarDays(inv.dueDate, assumption.shiftDays);
        if (inv.issueDate && nextDueDate < inv.issueDate) {
          nextDueDate = inv.issueDate;
          clampedToIssueDate = true;
        }
        return {
          ...inv,
          dueDate: nextDueDate,
        };
      });

      if (!found) {
        warnings.push(
          `Invoice ${invNumber} is no longer open; its ${Math.abs(assumption.shiftDays)}-day timing shift had no effect.`,
        );
      } else if (assumption.shiftDays < 0) {
        explanations.push(
          `Expected payment for ${invNumber} (${formatInrFromPaise(amountPaise)}) moved ${Math.abs(assumption.shiftDays)} day(s) earlier.`,
        );
        if (clampedToIssueDate) {
          warnings.push(
            `Shifted due date for ${invNumber} was clamped to its issue date so it never precedes invoicing.`,
          );
        }
      } else {
        explanations.push(
          `Expected payment for ${invNumber} (${formatInrFromPaise(amountPaise)}) delayed by ${assumption.shiftDays} day(s).`,
        );
      }
    }
  }

  return {
    scenarioInput: cloned,
    explanations,
    warnings,
  };
}

function summarizeForecastResult(result: CashFlowForecastResult): ForecastHeadlineMetrics {
  const weeks = result.weeklyForecast;
  const lastWeek = weeks[weeks.length - 1];
  const expectedEndingCashPaise = lastWeek ? lastWeek.p50BalancePaise : result.openingCashPaise;
  const minProjectedP50Paise =
    weeks.length > 0 ? Math.min(...weeks.map((w) => w.p50BalancePaise)) : result.openingCashPaise;
  const minProjectedP10Paise =
    weeks.length > 0 ? Math.min(...weeks.map((w) => w.p10BalancePaise)) : result.openingCashPaise;

  return {
    expectedEndingCashPaise,
    minProjectedP50Paise,
    minProjectedP10Paise,
    horizonBreachProbability: result.horizonBreachProbability,
    expectedShortfallPaise: result.expectedShortfallPaise,
  };
}

export function runScenarioAgainstBaseline(
  baselineInput: CashFlowForecastInput,
  assumptions: readonly ScenarioAssumption[],
  refs: ScenarioReferenceMaps,
): ScenarioComparisonResult {
  const { scenarioInput, explanations, warnings } = applyScenarioAssumptionsToForecastInput(
    baselineInput,
    assumptions,
    refs,
  );

  const baselineResult = runCashFlowForecast(baselineInput);
  const scenarioResult = runCashFlowForecast(scenarioInput);

  const baseline = summarizeForecastResult(baselineResult);
  const scenario = summarizeForecastResult(scenarioResult);

  const weeklyComparison: WeeklyComparisonPoint[] = baselineResult.weeklyForecast.map((bw, idx) => {
    const sw = scenarioResult.weeklyForecast[idx] ?? bw;
    return {
      week: bw.week,
      date: bw.date,
      baselineP50Paise: bw.p50BalancePaise,
      scenarioP50Paise: sw.p50BalancePaise,
      deltaP50Paise: sw.p50BalancePaise - bw.p50BalancePaise,
      baselineP10Paise: bw.p10BalancePaise,
      scenarioP10Paise: sw.p10BalancePaise,
      baselineBreachProbability: bw.breachProbability,
      scenarioBreachProbability: sw.breachProbability,
    };
  });

  return {
    asOfDate: baselineResult.asOfDate,
    horizonDays: baselineResult.horizonDays,
    simulations: baselineResult.simulations,
    seed: baselineResult.seed,
    openingCashPaise: baselineResult.openingCashPaise,
    cashBufferPaise: baselineResult.cashBufferPaise,
    baseline,
    scenario,
    deltas: {
      endingCashDeltaPaise: scenario.expectedEndingCashPaise - baseline.expectedEndingCashPaise,
      minP50DeltaPaise: scenario.minProjectedP50Paise - baseline.minProjectedP50Paise,
      minP10DeltaPaise: scenario.minProjectedP10Paise - baseline.minProjectedP10Paise,
      breachProbabilityDelta: scenario.horizonBreachProbability - baseline.horizonBreachProbability,
      expectedShortfallDeltaPaise:
        scenario.expectedShortfallPaise - baseline.expectedShortfallPaise,
    },
    weeklyComparison,
    explanations,
    warnings,
  };
}
