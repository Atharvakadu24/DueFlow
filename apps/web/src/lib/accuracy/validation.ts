import type {
  InvoiceObservationInput,
  PaymentEventInput,
  WeeklyForecastPoint,
} from "@dueflow/engine";

export interface PersistedForecastRunInput {
  readonly id: string;
  readonly asOfDate: string;
  readonly horizonDays: number;
  readonly simulations: number;
  readonly horizonBreachProbability: number;
  readonly expectedShortfallPaise: number;
  readonly dataVersion: number | null;
  readonly createdAt: string;
  readonly weeklyForecast: readonly WeeklyForecastPoint[];
}

export interface CashBalanceObservationInput {
  readonly asOfDate: string;
  readonly balancePaise: number;
}

export interface CutOffInvoiceInput {
  readonly invoiceId: string;
  readonly customerId: string;
  readonly issueDate: string;
  readonly dueDate: string;
  readonly amountPaise: number;
  readonly voidedAt: string | null;
}

export interface CutOffAllocationInput {
  readonly invoiceId: string;
  readonly paymentDate: string;
  readonly amountPaise: number;
}

export interface ForecastVsActualComparison {
  readonly runId: string;
  readonly forecastAsOfDate: string;
  readonly week: number;
  readonly horizonDays: number;
  readonly targetDate: string;
  readonly predictedP50Paise: number;
  readonly p10Paise: number;
  readonly p90Paise: number;
  readonly actualBalancePaise: number;
  /** predictedP50Paise - actualBalancePaise (+ means overestimated cash, - means underestimated) */
  readonly errorPaise: number;
  readonly absErrorPaise: number;
  readonly withinBand: boolean;
}

export interface HorizonAccuracySummary {
  readonly week: number;
  readonly horizonDays: number;
  readonly observationCount: number;
  readonly maePaise: number;
  readonly biasPaise: number;
  readonly bandHitCount: number;
}

export interface ForecastAccuracySummary {
  readonly totalRuns: number;
  readonly evaluatedObservations: number;
  readonly missingActualsCount: number;
  readonly pendingHorizonsCount: number;
  readonly maePaise: number | null;
  readonly biasPaise: number | null;
  readonly bandHitCount: number;
  readonly horizonBreakdown: readonly HorizonAccuracySummary[];
  readonly comparisons: readonly ForecastVsActualComparison[];
}

/**
 * Reconstructs historical invoice observations strictly as of `cutoffDate`.
 * Never includes invoices issued after `cutoffDate` or payments dated after `cutoffDate`.
 */
export function buildCutOffInvoiceObservations(
  invoices: readonly CutOffInvoiceInput[],
  allocations: readonly CutOffAllocationInput[],
  cutoffDate: string,
): InvoiceObservationInput[] {
  const allocsByInvoice = new Map<string, PaymentEventInput[]>();
  for (const alloc of allocations) {
    if (alloc.paymentDate > cutoffDate || alloc.amountPaise <= 0) {
      continue;
    }
    const list = allocsByInvoice.get(alloc.invoiceId) ?? [];
    list.push({ paymentDate: alloc.paymentDate, amountPaise: alloc.amountPaise });
    allocsByInvoice.set(alloc.invoiceId, list);
  }

  const observations: InvoiceObservationInput[] = [];
  for (const inv of invoices) {
    if (inv.voidedAt !== null || inv.issueDate > cutoffDate) {
      continue;
    }
    const rawPayments = [...(allocsByInvoice.get(inv.invoiceId) ?? [])].sort(
      (a, b) => a.paymentDate.localeCompare(b.paymentDate) || a.amountPaise - b.amountPaise,
    );

    const clampedPayments: PaymentEventInput[] = [];
    let paidAsOfCutoff = 0;
    for (const p of rawPayments) {
      const remainingCap = Math.max(0, inv.amountPaise - paidAsOfCutoff);
      if (remainingCap <= 0) break;
      const amt = Math.min(p.amountPaise, remainingCap);
      if (amt > 0) {
        clampedPayments.push({ paymentDate: p.paymentDate, amountPaise: amt });
        paidAsOfCutoff += amt;
      }
    }

    observations.push({
      invoiceId: inv.invoiceId,
      customerId: inv.customerId,
      issueDate: inv.issueDate,
      dueDate: inv.dueDate,
      amountPaise: inv.amountPaise,
      payments: clampedPayments,
      outstandingPaise: Math.max(0, inv.amountPaise - paidAsOfCutoff),
    });
  }

  return observations;
}

export function evaluateForecastAccuracy(params: {
  readonly forecastRuns: readonly PersistedForecastRunInput[];
  readonly cashBalances: readonly CashBalanceObservationInput[];
  readonly todayIso: string;
}): ForecastAccuracySummary {
  const { forecastRuns, cashBalances, todayIso } = params;
  const cashByDate = new Map<string, number>();
  for (const cb of cashBalances) {
    cashByDate.set(cb.asOfDate, cb.balancePaise);
  }

  const comparisons: ForecastVsActualComparison[] = [];
  let missingActualsCount = 0;
  let pendingHorizonsCount = 0;

  // Keep only the latest persisted run per as_of_date so multiple refreshes on the
  // same day do not double-weight identical target dates in MAE and bias.
  const latestRunByAsOfDate = new Map<string, PersistedForecastRunInput>();
  for (const run of forecastRuns) {
    const existing = latestRunByAsOfDate.get(run.asOfDate);
    if (!existing || run.createdAt > existing.createdAt) {
      latestRunByAsOfDate.set(run.asOfDate, run);
    }
  }

  for (const run of latestRunByAsOfDate.values()) {
    for (const pt of run.weeklyForecast) {
      if (pt.date > todayIso) {
        pendingHorizonsCount += 1;
        continue;
      }

      const actual = cashByDate.get(pt.date);
      if (actual === undefined) {
        missingActualsCount += 1;
        continue;
      }

      const errorPaise = pt.p50BalancePaise - actual;
      const absErrorPaise = Math.abs(errorPaise);
      const withinBand = actual >= pt.p10BalancePaise && actual <= pt.p90BalancePaise;

      comparisons.push({
        runId: run.id,
        forecastAsOfDate: run.asOfDate,
        week: pt.week,
        horizonDays: pt.dayIndex,
        targetDate: pt.date,
        predictedP50Paise: pt.p50BalancePaise,
        p10Paise: pt.p10BalancePaise,
        p90Paise: pt.p90BalancePaise,
        actualBalancePaise: actual,
        errorPaise,
        absErrorPaise,
        withinBand,
      });
    }
  }

  const evaluatedObservations = comparisons.length;
  if (evaluatedObservations === 0) {
    return {
      totalRuns: forecastRuns.length,
      evaluatedObservations: 0,
      missingActualsCount,
      pendingHorizonsCount,
      maePaise: null,
      biasPaise: null,
      bandHitCount: 0,
      horizonBreakdown: [],
      comparisons: [],
    };
  }

  let totalAbsError = 0;
  let totalError = 0;
  let bandHitCount = 0;
  const byWeek = new Map<
    number,
    { horizonDays: number; absSum: number; errSum: number; count: number; hits: number }
  >();

  for (const c of comparisons) {
    totalAbsError += c.absErrorPaise;
    totalError += c.errorPaise;
    if (c.withinBand) bandHitCount += 1;

    const bucket = byWeek.get(c.week) ?? {
      horizonDays: c.horizonDays,
      absSum: 0,
      errSum: 0,
      count: 0,
      hits: 0,
    };
    bucket.absSum += c.absErrorPaise;
    bucket.errSum += c.errorPaise;
    bucket.count += 1;
    if (c.withinBand) bucket.hits += 1;
    byWeek.set(c.week, bucket);
  }

  const horizonBreakdown: HorizonAccuracySummary[] = Array.from(byWeek.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([week, b]) => ({
      week,
      horizonDays: b.horizonDays,
      observationCount: b.count,
      maePaise: Math.round(b.absSum / b.count),
      biasPaise: Math.round(b.errSum / b.count),
      bandHitCount: b.hits,
    }));

  return {
    totalRuns: forecastRuns.length,
    evaluatedObservations,
    missingActualsCount,
    pendingHorizonsCount,
    maePaise: Math.round(totalAbsError / evaluatedObservations),
    biasPaise: Math.round(totalError / evaluatedObservations),
    bandHitCount,
    horizonBreakdown,
    comparisons,
  };
}
