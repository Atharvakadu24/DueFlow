"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { addCalendarDays } from "@dueflow/engine";
import { AlertTriangle, Loader2, ShieldAlert, ShieldCheck } from "lucide-react";
import { evaluateCreditAction, type EvaluateCreditResponse } from "@/app/actions/credit";
import { formatHumanDate, formatInrFromPaise } from "@/lib/format";
import { parseRupeesToPaise } from "@/lib/reconcile/workspace";
import type { CreditCustomerOption } from "@/lib/credit/service";

interface CreditWorkbenchProps {
  readonly customers: readonly CreditCustomerOption[];
  readonly initialCustomerId?: string;
  readonly todayIso: string;
}

function formatPct(value: number): string {
  return `${(value * 100).toFixed(1)}%`;
}

function formatSignedInr(paise: number): string {
  if (paise === 0) return formatInrFromPaise(0);
  return paise > 0 ? `+${formatInrFromPaise(paise)}` : formatInrFromPaise(paise);
}

export function CreditWorkbench({ customers, initialCustomerId, todayIso }: CreditWorkbenchProps) {
  const defaultCustomer =
    customers.find((c) => c.customerId === initialCustomerId) ?? customers[0] ?? null;

  const [customerId, setCustomerId] = useState<string>(defaultCustomer?.customerId ?? "");
  const [amountRupees, setAmountRupees] = useState<string>("300000");
  const [issueDate, setIssueDate] = useState<string>(todayIso);
  const [termsDays, setTermsDays] = useState<string>(
    String(defaultCustomer?.creditTermsDays ?? 30),
  );
  const [dueDate, setDueDate] = useState<string>(
    addCalendarDays(todayIso, defaultCustomer?.creditTermsDays ?? 30),
  );

  const [isEvaluating, setIsEvaluating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<EvaluateCreditResponse | null>(null);

  const selectedCustomer = useMemo(
    () => customers.find((c) => c.customerId === customerId) ?? null,
    [customers, customerId],
  );

  function handleCustomerChange(nextCustomerId: string) {
    setCustomerId(nextCustomerId);
    setError(null);
    const found = customers.find((c) => c.customerId === nextCustomerId);
    if (found) {
      setTermsDays(String(found.creditTermsDays));
      if (/^\d{4}-\d{2}-\d{2}$/.test(issueDate)) {
        setDueDate(addCalendarDays(issueDate, found.creditTermsDays));
      }
    }
  }

  function handleTermsChange(nextTermsRaw: string) {
    setTermsDays(nextTermsRaw);
    const parsed = Number(nextTermsRaw);
    if (
      Number.isInteger(parsed) &&
      parsed >= 0 &&
      parsed <= 180 &&
      /^\d{4}-\d{2}-\d{2}$/.test(issueDate)
    ) {
      setDueDate(addCalendarDays(issueDate, parsed));
    }
  }

  async function handleEvaluate() {
    if (isEvaluating) return;
    setError(null);

    if (!customerId) {
      setError("Select a customer first.");
      return;
    }
    const proposedAmountPaise = parseRupeesToPaise(amountRupees);
    if (proposedAmountPaise === null) {
      setError("Enter a valid positive INR credit amount.");
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(issueDate) || !/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) {
      setError("Enter valid invoice and due dates (YYYY-MM-DD).");
      return;
    }
    if (dueDate < issueDate) {
      setError("Due date cannot precede invoice date.");
      return;
    }

    setIsEvaluating(true);
    const res = await evaluateCreditAction({
      customerId,
      proposedAmountPaise,
      proposedIssueDate: issueDate,
      proposedDueDate: dueDate,
    });
    setIsEvaluating(false);

    if (!res.ok) {
      setError(res.error);
      return;
    }
    setResult(res.data);
  }

  if (customers.length === 0) {
    return (
      <div className="space-y-4 pb-20 lg:pb-6">
        <header className="border-b border-[#DBD8D0] pb-4 dark:border-[#2E2C29]">
          <p className="font-mono text-[11px] uppercase tracking-wider text-[#66625B] dark:text-[#9C9890]">
            Credit decision intelligence
          </p>
          <h1 className="mt-1 font-display text-2xl font-semibold tracking-tight text-[#171614] dark:text-[#EDEBE6]">
            Should I give more credit?
          </h1>
        </header>
        <div className="rounded-[4px] border border-[#DBD8D0] bg-[#FCFBF8] p-8 text-center text-sm dark:border-[#2E2C29] dark:bg-[#1A1918]">
          <p className="font-medium text-[#171614] dark:text-[#EDEBE6]">No customers available</p>
          <p className="mt-1 text-xs text-[#66625B] dark:text-[#9C9890]">
            Import your customers and historical invoices first to evaluate proposed credit
            exposure.
          </p>
          <Link
            href="/imports"
            className="mt-4 inline-block rounded-[4px] bg-[#171614] px-3.5 py-2 text-xs font-medium text-[#FCFBF8] dark:bg-[#EDEBE6] dark:text-[#121110]"
          >
            Go to Imports
          </Link>
        </div>
      </div>
    );
  }

  const evalData = result?.evaluation ?? null;

  return (
    <div className="space-y-6 pb-20 lg:pb-6">
      <header className="border-b border-[#DBD8D0] pb-4 dark:border-[#2E2C29]">
        <p className="font-mono text-[11px] uppercase tracking-wider text-[#66625B] dark:text-[#9C9890]">
          Credit decision intelligence
        </p>
        <h1 className="mt-1 font-display text-2xl font-semibold tracking-tight text-[#171614] dark:text-[#EDEBE6]">
          Should I give more credit?
        </h1>
        <p className="mt-1 text-xs text-[#66625B] dark:text-[#9C9890]">
          Evaluate how a new credit order affects your cash runway using observed customer payment
          behaviour. Decision support only — never modifies your ledger.
        </p>
      </header>

      <div className="grid gap-5 lg:grid-cols-[360px_1fr] lg:items-start">
        {/* Left: Proposed Credit Form */}
        <section className="space-y-4 rounded-[4px] border border-[#DBD8D0] bg-[#FCFBF8] p-4 sm:p-5 dark:border-[#2E2C29] dark:bg-[#1A1918]">
          <h2 className="font-display text-base font-semibold text-[#171614] dark:text-[#EDEBE6]">
            Proposed credit order
          </h2>

          <label className="block space-y-1 text-xs">
            <span className="text-[#66625B] dark:text-[#9C9890]">Customer</span>
            <select
              value={customerId}
              disabled={isEvaluating}
              onChange={(e) => handleCustomerChange(e.target.value)}
              className="w-full rounded-[4px] border border-[#DBD8D0] bg-[#F4F3EF] px-2.5 py-2 text-xs text-[#171614] dark:border-[#2E2C29] dark:bg-[#121110] dark:text-[#EDEBE6]"
            >
              {customers.map((c) => (
                <option key={c.customerId} value={c.customerId}>
                  {c.name}
                  {c.externalRef ? ` (${c.externalRef})` : ""}
                </option>
              ))}
            </select>
          </label>

          {selectedCustomer ? (
            <div className="rounded-[4px] border border-[#DBD8D0] bg-[#F4F3EF] p-3 text-xs dark:border-[#2E2C29] dark:bg-[#121110]">
              <div className="flex items-center justify-between">
                <span className="text-[#66625B] dark:text-[#9C9890]">Current open exposure</span>
                <span className="font-mono font-semibold tabular-nums">
                  {formatInrFromPaise(selectedCustomer.openOutstandingPaise)}
                </span>
              </div>
              <div className="mt-1 flex items-center justify-between">
                <span className="text-[#66625B] dark:text-[#9C9890]">Open invoices / terms</span>
                <span className="font-mono">
                  {selectedCustomer.openInvoiceCount} open · {selectedCustomer.creditTermsDays}d
                </span>
              </div>
            </div>
          ) : null}

          <label className="block space-y-1 text-xs">
            <span className="text-[#66625B] dark:text-[#9C9890]">Proposed credit amount (INR)</span>
            <input
              type="text"
              inputMode="decimal"
              value={amountRupees}
              disabled={isEvaluating}
              onChange={(e) => setAmountRupees(e.target.value)}
              placeholder="e.g. 300000"
              className="w-full rounded-[4px] border border-[#DBD8D0] bg-[#F4F3EF] px-2.5 py-2 text-right font-mono text-xs tabular-nums text-[#171614] dark:border-[#2E2C29] dark:bg-[#121110] dark:text-[#EDEBE6]"
            />
          </label>

          <div className="grid grid-cols-2 gap-2.5">
            <label className="block space-y-1 text-xs">
              <span className="text-[#66625B] dark:text-[#9C9890]">Invoice / order date</span>
              <input
                type="date"
                value={issueDate}
                disabled={isEvaluating}
                onChange={(e) => {
                  const next = e.target.value;
                  setIssueDate(next);
                  const parsed = Number(termsDays);
                  if (/^\d{4}-\d{2}-\d{2}$/.test(next) && Number.isInteger(parsed) && parsed >= 0) {
                    setDueDate(addCalendarDays(next, parsed));
                  }
                }}
                className="w-full rounded-[4px] border border-[#DBD8D0] bg-[#F4F3EF] px-2 py-1.5 font-mono text-xs dark:border-[#2E2C29] dark:bg-[#121110]"
              />
            </label>

            <label className="block space-y-1 text-xs">
              <span className="text-[#66625B] dark:text-[#9C9890]">Payment terms (days)</span>
              <input
                type="number"
                min={0}
                max={180}
                value={termsDays}
                disabled={isEvaluating}
                onChange={(e) => handleTermsChange(e.target.value)}
                className="w-full rounded-[4px] border border-[#DBD8D0] bg-[#F4F3EF] px-2 py-1.5 font-mono text-xs dark:border-[#2E2C29] dark:bg-[#121110]"
              />
            </label>
          </div>

          <label className="block space-y-1 text-xs">
            <span className="text-[#66625B] dark:text-[#9C9890]">Agreed due date</span>
            <input
              type="date"
              value={dueDate}
              disabled={isEvaluating}
              onChange={(e) => setDueDate(e.target.value)}
              className="w-full rounded-[4px] border border-[#DBD8D0] bg-[#F4F3EF] px-2.5 py-1.5 font-mono text-xs dark:border-[#2E2C29] dark:bg-[#121110]"
            />
          </label>

          {error ? (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-[4px] border border-[#DC2626]/40 bg-[#DC2626]/5 px-3 py-2 text-xs text-[#DC2626] dark:text-[#EF4444]"
            >
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{error}</span>
            </div>
          ) : null}

          <button
            type="button"
            disabled={isEvaluating}
            onClick={() => void handleEvaluate()}
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-[4px] bg-[#171614] px-3.5 py-2 text-xs font-medium text-[#FCFBF8] disabled:opacity-50 dark:bg-[#EDEBE6] dark:text-[#121110]"
          >
            {isEvaluating ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>{isEvaluating ? "Evaluating cash impact..." : "Evaluate credit impact"}</span>
          </button>
        </section>

        {/* Right: Results & Decision Explanation */}
        <div className="space-y-5">
          {!evalData ? (
            <section className="rounded-[4px] border border-[#DBD8D0] bg-[#FCFBF8] p-6 text-xs text-[#66625B] dark:border-[#2E2C29] dark:bg-[#1A1918] dark:text-[#9C9890]">
              <p className="font-display text-base font-semibold text-[#171614] dark:text-[#EDEBE6]">
                Ready to evaluate
              </p>
              <p className="mt-1.5 leading-relaxed">
                Select a customer, enter the proposed order amount and agreed payment terms, and run
                the evaluation. Dueflow models the new order as a hypothetical receivable collected
                according to observed payment behaviour — never as immediate cash.
              </p>
            </section>
          ) : (
            <>
              {/* Assessment Banner */}
              <section className="rounded-[4px] border border-[#DBD8D0] bg-[#FCFBF8] p-4 sm:p-5 dark:border-[#2E2C29] dark:bg-[#1A1918]">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="font-mono text-[10px] uppercase tracking-wider text-[#66625B] dark:text-[#9C9890]">
                      Liquidity impact assessment · {evalData.customer.customerName}
                    </p>
                    <h2
                      className={`mt-1 font-display text-xl font-semibold ${
                        evalData.assessment === "lower_risk"
                          ? "text-[#16A34A] dark:text-[#22C55E]"
                          : evalData.assessment === "significant_pressure"
                            ? "text-[#DC2626] dark:text-[#EF4444]"
                            : "text-[#D97706] dark:text-[#F59E0B]"
                      }`}
                    >
                      {evalData.assessmentLabel}
                    </h2>
                  </div>

                  <span className="rounded-[2px] border border-[#DBD8D0] bg-[#F4F3EF] px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-[#66625B] dark:border-[#2E2C29] dark:bg-[#121110] dark:text-[#9C9890]">
                    Evidence: {evalData.customer.evidenceLevel} (
                    {evalData.customer.paidInvoiceCount} paid)
                  </span>
                </div>

                {/* Exposure Summary */}
                <div className="mt-4 grid gap-3 sm:grid-cols-4">
                  <div className="rounded-[4px] border border-[#DBD8D0] bg-[#F4F3EF] p-3 dark:border-[#2E2C29] dark:bg-[#121110]">
                    <p className="font-mono text-[10px] uppercase tracking-wider text-[#66625B] dark:text-[#9C9890]">
                      Existing exposure
                    </p>
                    <p className="mt-1 font-mono text-base font-semibold tabular-nums">
                      {formatInrFromPaise(evalData.customer.existingExposurePaise)}
                    </p>
                  </div>
                  <div className="rounded-[4px] border border-[#DBD8D0] bg-[#F4F3EF] p-3 dark:border-[#2E2C29] dark:bg-[#121110]">
                    <p className="font-mono text-[10px] uppercase tracking-wider text-[#66625B] dark:text-[#9C9890]">
                      Proposed order
                    </p>
                    <p className="mt-1 font-mono text-base font-semibold tabular-nums">
                      {formatInrFromPaise(evalData.proposedAmountPaise)}
                    </p>
                  </div>
                  <div className="rounded-[4px] border border-[#DBD8D0] bg-[#F4F3EF] p-3 dark:border-[#2E2C29] dark:bg-[#121110]">
                    <p className="font-mono text-[10px] uppercase tracking-wider text-[#66625B] dark:text-[#9C9890]">
                      Total exposure
                    </p>
                    <p className="mt-1 font-mono text-base font-semibold tabular-nums">
                      {formatInrFromPaise(evalData.totalExposureAfterPaise)}
                    </p>
                  </div>
                  <div className="rounded-[4px] border border-[#DBD8D0] bg-[#F4F3EF] p-3 dark:border-[#2E2C29] dark:bg-[#121110]">
                    <p className="font-mono text-[10px] uppercase tracking-wider text-[#66625B] dark:text-[#9C9890]">
                      Expected collection
                    </p>
                    <p className="mt-1 font-mono text-sm font-semibold">
                      {evalData.expectedCollectionDate
                        ? formatHumanDate(evalData.expectedCollectionDate)
                        : "Uncertain"}
                    </p>
                    <p className="font-mono text-[10px] text-[#66625B] dark:text-[#9C9890]">
                      {evalData.collectsWithinHorizon
                        ? `Within ${evalData.horizonDays}d window`
                        : `Outside ${evalData.horizonDays}d window`}
                    </p>
                  </div>
                </div>

                {/* Key Factors & Limitations */}
                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  <div className="rounded-[4px] border border-[#DBD8D0] bg-[#F4F3EF] p-3 text-xs dark:border-[#2E2C29] dark:bg-[#121110]">
                    <p className="font-mono text-[10px] uppercase tracking-wider text-[#66625B] dark:text-[#9C9890]">
                      Observed evidence &amp; factors
                    </p>
                    <ul className="mt-1.5 space-y-1">
                      {evalData.factors.map((f, idx) => (
                        <li key={idx}>• {f}</li>
                      ))}
                    </ul>
                  </div>

                  <div className="rounded-[4px] border border-[#DBD8D0] bg-[#F4F3EF] p-3 text-xs dark:border-[#2E2C29] dark:bg-[#121110]">
                    <p className="flex items-center gap-1 font-mono text-[10px] uppercase tracking-wider text-[#66625B] dark:text-[#9C9890]">
                      <ShieldAlert className="h-3 w-3" aria-hidden="true" />
                      <span>Limitations &amp; uncertainty</span>
                    </p>
                    <ul className="mt-1.5 space-y-1 text-[#66625B] dark:text-[#9C9890]">
                      {evalData.limitations.map((lim, idx) => (
                        <li key={idx}>• {lim}</li>
                      ))}
                    </ul>
                  </div>
                </div>
              </section>

              {/* Baseline vs Proposed Cash Runway */}
              <section className="space-y-4 rounded-[4px] border border-[#DBD8D0] bg-[#FCFBF8] p-4 sm:p-5 dark:border-[#2E2C29] dark:bg-[#1A1918]">
                <h3 className="font-display text-base font-semibold text-[#171614] dark:text-[#EDEBE6]">
                  Baseline vs proposed credit cash flow
                </h3>

                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <div className="rounded-[4px] border border-[#DBD8D0] bg-[#F4F3EF] p-3 dark:border-[#2E2C29] dark:bg-[#121110]">
                    <p className="font-mono text-[10px] uppercase tracking-wider text-[#66625B] dark:text-[#9C9890]">
                      Ending cash (P50)
                    </p>
                    <p className="mt-1 font-mono text-base font-semibold tabular-nums">
                      {formatInrFromPaise(evalData.proposed.expectedEndingCashPaise)}
                    </p>
                    <p className="mt-0.5 font-mono text-[11px] text-[#66625B] dark:text-[#9C9890]">
                      Base: {formatInrFromPaise(evalData.baseline.expectedEndingCashPaise)} (
                      {formatSignedInr(evalData.deltas.endingCashDeltaPaise)})
                    </p>
                  </div>

                  <div className="rounded-[4px] border border-[#DBD8D0] bg-[#F4F3EF] p-3 dark:border-[#2E2C29] dark:bg-[#121110]">
                    <p className="font-mono text-[10px] uppercase tracking-wider text-[#66625B] dark:text-[#9C9890]">
                      Min projected cash (P50)
                    </p>
                    <p className="mt-1 font-mono text-base font-semibold tabular-nums">
                      {formatInrFromPaise(evalData.proposed.minProjectedP50Paise)}
                    </p>
                    <p className="mt-0.5 font-mono text-[11px] text-[#66625B] dark:text-[#9C9890]">
                      Base: {formatInrFromPaise(evalData.baseline.minProjectedP50Paise)} (
                      {formatSignedInr(evalData.deltas.minP50DeltaPaise)})
                    </p>
                  </div>

                  <div className="rounded-[4px] border border-[#DBD8D0] bg-[#F4F3EF] p-3 dark:border-[#2E2C29] dark:bg-[#121110]">
                    <p className="font-mono text-[10px] uppercase tracking-wider text-[#66625B] dark:text-[#9C9890]">
                      Buffer breach risk
                    </p>
                    <p className="mt-1 font-mono text-base font-semibold tabular-nums">
                      {formatPct(evalData.proposed.horizonBreachProbability)}
                    </p>
                    <p className="mt-0.5 font-mono text-[11px] text-[#66625B] dark:text-[#9C9890]">
                      Base: {formatPct(evalData.baseline.horizonBreachProbability)}
                    </p>
                  </div>

                  <div className="rounded-[4px] border border-[#DBD8D0] bg-[#F4F3EF] p-3 dark:border-[#2E2C29] dark:bg-[#121110]">
                    <p className="font-mono text-[10px] uppercase tracking-wider text-[#66625B] dark:text-[#9C9890]">
                      Expected shortfall
                    </p>
                    <p className="mt-1 font-mono text-base font-semibold tabular-nums">
                      {formatInrFromPaise(evalData.proposed.expectedShortfallPaise)}
                    </p>
                    <p className="mt-0.5 font-mono text-[11px] text-[#66625B] dark:text-[#9C9890]">
                      Base: {formatInrFromPaise(evalData.baseline.expectedShortfallPaise)}
                    </p>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full min-w-[580px] border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-[#DBD8D0] font-mono text-[10px] uppercase tracking-wider text-[#66625B] dark:border-[#2E2C29] dark:text-[#9C9890]">
                        <th className="py-2 pr-2 font-medium">Week</th>
                        <th className="py-2 px-2 font-medium">Date</th>
                        <th className="py-2 px-2 text-right font-medium">Baseline P50</th>
                        <th className="py-2 px-2 text-right font-medium">With Credit P50</th>
                        <th className="py-2 px-2 text-right font-medium">Delta</th>
                        <th className="py-2 pl-2 text-right font-medium">Breach risk</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#DBD8D0]/60 dark:divide-[#2E2C29]/60">
                      {evalData.weeklyComparison.map((row) => (
                        <tr key={row.week}>
                          <td className="py-2 pr-2 font-mono">W{row.week}</td>
                          <td className="py-2 px-2 font-mono text-[11px] text-[#66625B] dark:text-[#9C9890]">
                            {formatHumanDate(row.date)}
                          </td>
                          <td className="py-2 px-2 text-right font-mono tabular-nums">
                            {formatInrFromPaise(row.baselineP50Paise)}
                          </td>
                          <td className="py-2 px-2 text-right font-mono font-semibold tabular-nums">
                            {formatInrFromPaise(row.scenarioP50Paise)}
                          </td>
                          <td className="py-2 px-2 text-right font-mono tabular-nums">
                            {formatSignedInr(row.deltaP50Paise)}
                          </td>
                          <td className="py-2 pl-2 text-right font-mono tabular-nums text-[#66625B] dark:text-[#9C9890]">
                            {formatPct(row.baselineBreachProbability)} →{" "}
                            {formatPct(row.scenarioBreachProbability)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
