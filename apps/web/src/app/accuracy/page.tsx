import { AppShell } from "@/components/shell/app-shell";
import { requireOrgContext } from "@/lib/auth/org-context";
import { loadForecastValidationSummary } from "@/lib/accuracy/service";
import { formatHumanDate, formatInrFromPaise } from "@/lib/format";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

function formatSignedInr(paise: number): string {
  if (paise === 0) return formatInrFromPaise(0);
  return paise > 0 ? `+${formatInrFromPaise(paise)}` : formatInrFromPaise(paise);
}

export default async function AccuracyPage() {
  const { user, activeOrg, memberships } = await requireOrgContext();
  const supabase = await createSupabaseServerClient();
  const { runs, summary, error } = await loadForecastValidationSummary(supabase, activeOrg.orgId);

  const biasLabel =
    summary.biasPaise === null
      ? "Insufficient data"
      : summary.biasPaise > 0
        ? "Overestimating cash"
        : summary.biasPaise < 0
          ? "Underestimating cash"
          : "Unbiased";

  return (
    <AppShell
      activeOrg={activeOrg}
      memberships={memberships}
      userEmail={user.email}
      freshnessLabel={`${summary.evaluatedObservations} matched`}
    >
      <div className="space-y-6 pb-20 lg:pb-6">
        <div className="border-b border-[#DBD8D0] pb-4 dark:border-[#2E2C29]">
          <p className="font-mono text-[11px] font-medium uppercase tracking-wider text-[#8A5A00] dark:text-[#E8A317]">
            Model Auditability &amp; Validation
          </p>
          <h1 className="mt-1 font-display text-2xl font-semibold tracking-tight text-[#171614] dark:text-[#EDEBE6]">
            Forecast Accuracy &amp; History
          </h1>
          <p className="mt-1 text-xs text-[#66625B] dark:text-[#9C9890]">
            Compares persisted forecast snapshots (frozen at their historical as-of dates) against
            subsequently recorded closing cash balances.
          </p>
        </div>

        {error ? (
          <div className="rounded-[4px] border border-[#B3261E]/40 bg-[#B3261E]/10 p-4 text-sm text-[#B3261E] dark:border-[#EF6A54]/40 dark:bg-[#EF6A54]/10 dark:text-[#EF6A54]">
            {error}
          </div>
        ) : (
          <>
            {/* Overall Validation Summary */}
            <section
              aria-label="Forecast validation summary"
              className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
            >
              <div className="rounded-[4px] border border-[#DBD8D0] bg-[#FCFBF8] p-4 dark:border-[#2E2C29] dark:bg-[#1A1918]">
                <p className="font-mono text-[10px] uppercase tracking-wider text-[#66625B] dark:text-[#9C9890]">
                  Mean Absolute Error (MAE)
                </p>
                <p className="mt-1 font-mono text-xl font-semibold tabular-nums">
                  {summary.maePaise !== null ? formatInrFromPaise(summary.maePaise) : "—"}
                </p>
                <p className="mt-0.5 text-[11px] text-[#66625B] dark:text-[#9C9890]">
                  Average absolute gap between P50 forecast and actual cash.
                </p>
              </div>

              <div className="rounded-[4px] border border-[#DBD8D0] bg-[#FCFBF8] p-4 dark:border-[#2E2C29] dark:bg-[#1A1918]">
                <p className="font-mono text-[10px] uppercase tracking-wider text-[#66625B] dark:text-[#9C9890]">
                  Forecast Bias
                </p>
                <p className="mt-1 font-mono text-xl font-semibold tabular-nums">
                  {summary.biasPaise !== null ? formatSignedInr(summary.biasPaise) : "—"}
                </p>
                <p className="mt-0.5 text-[11px] text-[#66625B] dark:text-[#9C9890]">{biasLabel}</p>
              </div>

              <div className="rounded-[4px] border border-[#DBD8D0] bg-[#FCFBF8] p-4 dark:border-[#2E2C29] dark:bg-[#1A1918]">
                <p className="font-mono text-[10px] uppercase tracking-wider text-[#66625B] dark:text-[#9C9890]">
                  P10–P90 Band Coverage
                </p>
                <p className="mt-1 font-mono text-xl font-semibold tabular-nums">
                  {summary.evaluatedObservations > 0
                    ? `${summary.bandHitCount} / ${summary.evaluatedObservations}`
                    : "—"}
                </p>
                <p className="mt-0.5 text-[11px] text-[#66625B] dark:text-[#9C9890]">
                  Actuals inside projected P10–P90 range (not formal calibration).
                </p>
              </div>

              <div className="rounded-[4px] border border-[#DBD8D0] bg-[#FCFBF8] p-4 dark:border-[#2E2C29] dark:bg-[#1A1918]">
                <p className="font-mono text-[10px] uppercase tracking-wider text-[#66625B] dark:text-[#9C9890]">
                  Observation Coverage
                </p>
                <p className="mt-1 font-mono text-xl font-semibold tabular-nums">
                  {summary.evaluatedObservations} matched
                </p>
                <p className="mt-0.5 font-mono text-[11px] text-[#66625B] dark:text-[#9C9890]">
                  {summary.missingActualsCount} missing actual · {summary.pendingHorizonsCount}{" "}
                  pending
                </p>
              </div>
            </section>

            {summary.evaluatedObservations === 0 ? (
              <div className="rounded-[4px] border border-[#8A5A00]/40 bg-[#8A5A00]/10 p-4 text-xs leading-relaxed text-[#171614] dark:border-[#E8A317]/40 dark:bg-[#E8A317]/10 dark:text-[#EDEBE6]">
                <p className="font-semibold">Not enough matched actual observations yet</p>
                <p className="mt-1 text-[#66625B] dark:text-[#9C9890]">
                  Accuracy metrics require persisted forecast runs whose past weekly target dates
                  align with recorded closing cash balances in{" "}
                  <span className="font-mono">cash_balances</span>. Future target dates (
                  {summary.pendingHorizonsCount} pending) are excluded until those dates pass.
                </p>
              </div>
            ) : (
              <>
                {/* Horizon-wise Breakdown */}
                <section className="rounded-[4px] border border-[#DBD8D0] bg-[#FCFBF8] p-4 dark:border-[#2E2C29] dark:bg-[#1A1918]">
                  <h2 className="font-display text-base font-semibold text-[#171614] dark:text-[#EDEBE6]">
                    Accuracy by forecast horizon
                  </h2>
                  <p className="mt-0.5 text-xs text-[#66625B] dark:text-[#9C9890]">
                    Error and bias grouped by how many days ahead the forecast was looking.
                  </p>
                  <div className="mt-3 overflow-x-auto">
                    <table className="min-w-full divide-y divide-[#DBD8D0] text-left text-xs dark:divide-[#2E2C29]">
                      <thead className="bg-[#F4F3EF] font-mono text-[10px] uppercase tracking-wider text-[#66625B] dark:bg-[#121110] dark:text-[#9C9890]">
                        <tr>
                          <th className="px-3 py-2 font-medium">Horizon</th>
                          <th className="px-3 py-2 text-right font-medium">Matched</th>
                          <th className="px-3 py-2 text-right font-medium">MAE</th>
                          <th className="px-3 py-2 text-right font-medium">Bias (Pred − Actual)</th>
                          <th className="px-3 py-2 text-right font-medium">In P10–P90</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#DBD8D0] dark:divide-[#2E2C29]">
                        {summary.horizonBreakdown.map((h) => (
                          <tr key={h.week}>
                            <td className="px-3 py-2 font-mono">
                              Week {h.week} ({h.horizonDays}d)
                            </td>
                            <td className="px-3 py-2 text-right font-mono tabular-nums">
                              {h.observationCount}
                            </td>
                            <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums">
                              {formatInrFromPaise(h.maePaise)}
                            </td>
                            <td className="px-3 py-2 text-right font-mono tabular-nums">
                              {formatSignedInr(h.biasPaise)}
                            </td>
                            <td className="px-3 py-2 text-right font-mono tabular-nums">
                              {h.bandHitCount} / {h.observationCount}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>

                {/* Forecast vs Actual Comparison */}
                <section className="rounded-[4px] border border-[#DBD8D0] bg-[#FCFBF8] p-4 dark:border-[#2E2C29] dark:bg-[#1A1918]">
                  <h2 className="font-display text-base font-semibold text-[#171614] dark:text-[#EDEBE6]">
                    Forecast vs actual cash comparisons
                  </h2>
                  <div className="mt-3 overflow-x-auto">
                    <table className="min-w-full divide-y divide-[#DBD8D0] text-left text-xs dark:divide-[#2E2C29]">
                      <thead className="bg-[#F4F3EF] font-mono text-[10px] uppercase tracking-wider text-[#66625B] dark:bg-[#121110] dark:text-[#9C9890]">
                        <tr>
                          <th className="px-3 py-2 font-medium">Forecast As-Of</th>
                          <th className="px-3 py-2 font-medium">Target Date</th>
                          <th className="px-3 py-2 text-right font-medium">Horizon</th>
                          <th className="px-3 py-2 text-right font-medium">Predicted P50</th>
                          <th className="px-3 py-2 text-right font-medium">Actual Cash</th>
                          <th className="px-3 py-2 text-right font-medium">Error</th>
                          <th className="px-3 py-2 text-right font-medium">P10–P90</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#DBD8D0] dark:divide-[#2E2C29]">
                        {summary.comparisons.slice(0, 30).map((c) => (
                          <tr key={`${c.runId}-${c.week}`}>
                            <td className="px-3 py-2 font-mono text-[#66625B] dark:text-[#9C9890]">
                              {formatHumanDate(c.forecastAsOfDate)}
                            </td>
                            <td className="px-3 py-2 font-mono">{formatHumanDate(c.targetDate)}</td>
                            <td className="px-3 py-2 text-right font-mono">W{c.week}</td>
                            <td className="px-3 py-2 text-right font-mono tabular-nums">
                              {formatInrFromPaise(c.predictedP50Paise)}
                            </td>
                            <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums">
                              {formatInrFromPaise(c.actualBalancePaise)}
                            </td>
                            <td className="px-3 py-2 text-right font-mono tabular-nums">
                              {formatSignedInr(c.errorPaise)}
                            </td>
                            <td className="px-3 py-2 text-right font-mono">
                              {c.withinBand ? "Inside" : "Outside"}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              </>
            )}

            {/* Metric Definitions */}
            <section className="rounded-[4px] border border-[#DBD8D0] bg-[#FCFBF8] p-4 text-xs text-[#66625B] dark:border-[#2E2C29] dark:bg-[#1A1918] dark:text-[#9C9890]">
              <p className="font-mono text-[10px] uppercase tracking-wider text-[#171614] dark:text-[#EDEBE6]">
                How these metrics are calculated
              </p>
              <ul className="mt-1.5 space-y-1">
                <li>
                  • <strong>No future leakage</strong>: Each forecast is evaluated using the
                  prediction frozen at its historical as-of date, compared only against closing
                  balances recorded on or before today.
                </li>
                <li>
                  • <strong>MAE</strong>: Mean of |Predicted P50 − Actual Cash| in INR across
                  matched past target dates.
                </li>
                <li>
                  • <strong>Forecast Bias</strong>: Mean of (Predicted P50 − Actual Cash). Positive
                  values indicate overestimation; negative values indicate underestimation.
                </li>
              </ul>
            </section>

            {/* Persisted Forecast Runs */}
            {runs.length === 0 ? (
              <div className="rounded-[4px] border border-[#DBD8D0] bg-[#FCFBF8] p-8 text-center dark:border-[#2E2C29] dark:bg-[#1A1918]">
                <h2 className="font-display text-base font-semibold text-[#171614] dark:text-[#EDEBE6]">
                  No persisted forecast runs yet
                </h2>
                <p className="mt-1 text-sm text-[#66625B] dark:text-[#9C9890]">
                  Visit Runway as an owner or accounts user to record your first forecast snapshot.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto rounded-[4px] border border-[#DBD8D0] bg-[#FCFBF8] dark:border-[#2E2C29] dark:bg-[#1A1918]">
                <table className="min-w-full divide-y divide-[#DBD8D0] text-left text-xs dark:divide-[#2E2C29]">
                  <thead className="bg-[#F4F3EF] font-mono text-[11px] uppercase tracking-wider text-[#66625B] dark:bg-[#121110] dark:text-[#9C9890]">
                    <tr>
                      <th className="px-4 py-3 font-medium">As-of Date</th>
                      <th className="px-4 py-3 text-right font-medium">Horizon</th>
                      <th className="px-4 py-3 text-right font-medium">Simulations</th>
                      <th className="px-4 py-3 text-right font-medium">Breach Prob.</th>
                      <th className="px-4 py-3 text-right font-medium">Expected Shortfall</th>
                      <th className="px-4 py-3 text-right font-medium">Data Rev.</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#DBD8D0] dark:divide-[#2E2C29]">
                    {runs.map((r) => (
                      <tr
                        key={r.id}
                        className="transition-colors hover:bg-[#F4F3EF]/60 dark:hover:bg-[#121110]/50"
                      >
                        <td className="px-4 py-3 font-mono text-[#171614] dark:text-[#EDEBE6]">
                          {formatHumanDate(r.asOfDate)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-[#66625B] dark:text-[#9C9890]">
                          {r.horizonDays}d
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-[#66625B] dark:text-[#9C9890]">
                          {r.simulations.toLocaleString("en-IN")}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-[#171614] dark:text-[#EDEBE6]">
                          {(r.horizonBreachProbability * 100).toFixed(1)}%
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums text-[#171614] dark:text-[#EDEBE6]">
                          {formatInrFromPaise(r.expectedShortfallPaise)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-[#66625B] dark:text-[#9C9890]">
                          d{r.dataVersion ?? "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </div>
    </AppShell>
  );
}
