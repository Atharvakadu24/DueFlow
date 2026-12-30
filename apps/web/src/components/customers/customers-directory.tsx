"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { formatHumanDate, formatInrFromPaise } from "@/lib/format";
import type { PaymentTrendStatus } from "@/lib/customers/payment-snapshot";
import type { CustomerDirectoryItem } from "@/lib/customers/service";

interface CustomersDirectoryProps {
  readonly customers: readonly CustomerDirectoryItem[];
  readonly initialCustomerId?: string;
}

function formatDelayLabel(delayDays: number | null): string {
  if (delayDays === null) {
    return "Not enough payment history";
  }
  if (delayDays === 0) {
    return "On time (0 days)";
  }
  if (delayDays < 0) {
    const abs = Math.abs(delayDays);
    return `${abs} ${abs === 1 ? "day" : "days"} early`;
  }
  return `${delayDays} ${delayDays === 1 ? "day" : "days"} late`;
}

function formatTrendLabel(trend: PaymentTrendStatus): string {
  switch (trend) {
    case "improving":
      return "Improving";
    case "stable":
      return "Stable";
    case "slowing_down":
      return "Slowing down";
    case "insufficient_history":
    default:
      return "Insufficient history";
  }
}

function trendBadgeClass(trend: PaymentTrendStatus): string {
  switch (trend) {
    case "improving":
      return "border-[#16A34A]/30 bg-[#16A34A]/10 text-[#16A34A] dark:text-[#22C55E]";
    case "slowing_down":
      return "border-[#DC2626]/30 bg-[#DC2626]/10 text-[#DC2626] dark:text-[#EF4444]";
    case "stable":
      return "border-[#DBD8D0] bg-[#F4F3EF] text-[#171614] dark:border-[#2E2C29] dark:bg-[#121110] dark:text-[#EDEBE6]";
    case "insufficient_history":
    default:
      return "border-[#DBD8D0] bg-[#F4F3EF] text-[#66625B] dark:border-[#2E2C29] dark:bg-[#121110] dark:text-[#9C9890]";
  }
}

export function CustomersDirectory({ customers, initialCustomerId }: CustomersDirectoryProps) {
  const [selectedId, setSelectedId] = useState<string>(
    customers.find((c) => c.id === initialCustomerId)?.id ?? customers[0]?.id ?? "",
  );
  const [showInvoices, setShowInvoices] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");

  const filteredCustomers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return customers;
    return customers.filter(
      (c) => c.name.toLowerCase().includes(q) || (c.externalRef ?? "").toLowerCase().includes(q),
    );
  }, [customers, searchQuery]);

  const selected = useMemo(
    () =>
      customers.find((c) => c.id === selectedId) ?? filteredCustomers[0] ?? customers[0] ?? null,
    [customers, filteredCustomers, selectedId],
  );

  if (customers.length === 0) {
    return (
      <div className="rounded-[4px] border border-[#DBD8D0] bg-[#FCFBF8] p-8 text-center dark:border-[#2E2C29] dark:bg-[#1A1918]">
        <h2 className="font-display text-base font-semibold text-[#171614] dark:text-[#EDEBE6]">
          No customers yet
        </h2>
        <p className="mt-1 text-sm text-[#66625B] dark:text-[#9C9890]">
          Import a customer CSV or Excel file to populate your receivables directory.
        </p>
      </div>
    );
  }

  const snap = selected?.snapshot ?? null;

  return (
    <div className="space-y-6 pb-20 lg:pb-6">
      {/* Compact Customer Payment Snapshot */}
      {selected && snap ? (
        <section
          aria-label="Customer Payment Snapshot"
          className="rounded-[4px] border border-[#DBD8D0] bg-[#FCFBF8] p-4 sm:p-5 dark:border-[#2E2C29] dark:bg-[#1A1918]"
        >
          <div className="flex flex-col gap-3 border-b border-[#DBD8D0] pb-3 sm:flex-row sm:items-start sm:justify-between dark:border-[#2E2C29]">
            <div>
              <p className="font-mono text-[10px] uppercase tracking-wider text-[#66625B] dark:text-[#9C9890]">
                Customer Payment Snapshot · As of {formatHumanDate(snap.asOfDate)}
              </p>
              <h2 className="mt-0.5 font-display text-lg font-semibold text-[#171614] dark:text-[#EDEBE6]">
                {selected.name}
              </h2>
              <p className="font-mono text-[11px] text-[#66625B] dark:text-[#9C9890]">
                {selected.externalRef ? `${selected.externalRef} · ` : ""}
                {selected.creditTermsDays} day terms
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setShowInvoices((prev) => !prev)}
                className="rounded-[4px] border border-[#DBD8D0] bg-[#F4F3EF] px-2.5 py-1.5 text-xs font-medium text-[#171614] hover:border-[#171614] dark:border-[#2E2C29] dark:bg-[#121110] dark:text-[#EDEBE6] dark:hover:border-[#EDEBE6]"
              >
                {showInvoices ? "Hide invoices" : `View invoices (${snap.openInvoiceCount})`}
              </button>
              <Link
                href="/chase"
                className="rounded-[4px] border border-[#DBD8D0] bg-[#F4F3EF] px-2.5 py-1.5 text-xs font-medium text-[#171614] hover:border-[#171614] dark:border-[#2E2C29] dark:bg-[#121110] dark:text-[#EDEBE6] dark:hover:border-[#EDEBE6]"
              >
                Open Chase Queue
              </Link>
              <Link
                href={`/credit?customerId=${selected.id}`}
                className="rounded-[4px] bg-[#171614] px-2.5 py-1.5 text-xs font-medium text-[#FCFBF8] hover:opacity-90 dark:bg-[#EDEBE6] dark:text-[#121110]"
              >
                Check credit
              </Link>
            </div>
          </div>

          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <div className="rounded-[4px] border border-[#DBD8D0] bg-[#F4F3EF] p-3 dark:border-[#2E2C29] dark:bg-[#121110]">
              <p className="font-mono text-[10px] uppercase tracking-wider text-[#66625B] dark:text-[#9C9890]">
                Outstanding
              </p>
              <p className="mt-1 font-mono text-base font-semibold tabular-nums">
                {formatInrFromPaise(snap.totalOutstandingPaise)}
              </p>
              <p className="mt-0.5 font-mono text-[11px] text-[#66625B] dark:text-[#9C9890]">
                {snap.openInvoiceCount} open invoice(s)
              </p>
            </div>

            <div className="rounded-[4px] border border-[#DBD8D0] bg-[#F4F3EF] p-3 dark:border-[#2E2C29] dark:bg-[#121110]">
              <p className="font-mono text-[10px] uppercase tracking-wider text-[#66625B] dark:text-[#9C9890]">
                Overdue
              </p>
              <p
                className={`mt-1 font-mono text-base font-semibold tabular-nums ${
                  snap.overduePaise > 0
                    ? "text-[#DC2626] dark:text-[#EF4444]"
                    : "text-[#171614] dark:text-[#EDEBE6]"
                }`}
              >
                {formatInrFromPaise(snap.overduePaise)}
              </p>
              <p className="mt-0.5 font-mono text-[11px] text-[#66625B] dark:text-[#9C9890]">
                {snap.overdueInvoiceCount} overdue invoice(s)
              </p>
            </div>

            <div className="rounded-[4px] border border-[#DBD8D0] bg-[#F4F3EF] p-3 dark:border-[#2E2C29] dark:bg-[#121110]">
              <p className="font-mono text-[10px] uppercase tracking-wider text-[#66625B] dark:text-[#9C9890]">
                Not yet due
              </p>
              <p className="mt-1 font-mono text-base font-semibold tabular-nums">
                {formatInrFromPaise(snap.notYetDuePaise)}
              </p>
              <p className="mt-0.5 font-mono text-[11px] text-[#66625B] dark:text-[#9C9890]">
                Remaining balance
              </p>
            </div>

            <div className="rounded-[4px] border border-[#DBD8D0] bg-[#F4F3EF] p-3 dark:border-[#2E2C29] dark:bg-[#121110]">
              <p className="font-mono text-[10px] uppercase tracking-wider text-[#66625B] dark:text-[#9C9890]">
                Typical payment delay
              </p>
              <p className="mt-1 font-mono text-sm font-semibold">
                {formatDelayLabel(snap.typicalDelayDays)}
              </p>
              <p className="mt-0.5 font-mono text-[11px] text-[#66625B] dark:text-[#9C9890]">
                {snap.settledInvoiceCount} settled invoice(s) analysed
              </p>
            </div>

            <div className="rounded-[4px] border border-[#DBD8D0] bg-[#F4F3EF] p-3 dark:border-[#2E2C29] dark:bg-[#121110]">
              <p className="font-mono text-[10px] uppercase tracking-wider text-[#66625B] dark:text-[#9C9890]">
                Recent trend (90d)
              </p>
              <div className="mt-1">
                <span
                  className={`inline-block rounded-[2px] border px-2 py-0.5 font-mono text-[11px] font-medium ${trendBadgeClass(snap.trend)}`}
                >
                  {formatTrendLabel(snap.trend)}
                </span>
              </div>
              <p className="mt-1 font-mono text-[10px] text-[#66625B] dark:text-[#9C9890]">
                {snap.trend === "insufficient_history"
                  ? `Needs ≥2 settled in recent (${snap.trendDetail.recentCount}) & prior 90d (${snap.trendDetail.earlierCount})`
                  : `Recent median ${snap.trendDetail.recentMedianDelayDays}d (${snap.trendDetail.recentCount}) vs prior ${snap.trendDetail.earlierMedianDelayDays}d (${snap.trendDetail.earlierCount})`}
              </p>
            </div>
          </div>

          {showInvoices ? (
            <div className="mt-4 border-t border-[#DBD8D0] pt-3 dark:border-[#2E2C29]">
              <p className="font-mono text-[10px] uppercase tracking-wider text-[#66625B] dark:text-[#9C9890]">
                Open invoices for {selected.name}
              </p>
              {snap.openInvoices.length === 0 ? (
                <p className="mt-2 text-xs text-[#66625B] dark:text-[#9C9890]">
                  No open invoices for this customer.
                </p>
              ) : (
                <div className="mt-2 overflow-x-auto">
                  <table className="w-full min-w-[460px] border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-[#DBD8D0] font-mono text-[10px] uppercase tracking-wider text-[#66625B] dark:border-[#2E2C29] dark:text-[#9C9890]">
                        <th className="py-1.5 pr-3 font-medium">Invoice</th>
                        <th className="py-1.5 px-3 font-medium">Due date</th>
                        <th className="py-1.5 px-3 font-medium">Status</th>
                        <th className="py-1.5 pl-3 text-right font-medium">Outstanding</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#DBD8D0]/60 dark:divide-[#2E2C29]/60">
                      {snap.openInvoices.map((inv) => (
                        <tr key={inv.invoiceId}>
                          <td className="py-1.5 pr-3 font-mono font-medium">{inv.invoiceNumber}</td>
                          <td className="py-1.5 px-3 font-mono text-[#66625B] dark:text-[#9C9890]">
                            {formatHumanDate(inv.dueDate)}
                          </td>
                          <td className="py-1.5 px-3 font-mono text-[10px] uppercase">
                            {inv.isOverdue ? (
                              <span className="text-[#DC2626] dark:text-[#EF4444]">Overdue</span>
                            ) : (
                              <span className="text-[#66625B] dark:text-[#9C9890]">Open</span>
                            )}
                          </td>
                          <td className="py-1.5 pl-3 text-right font-mono font-semibold tabular-nums">
                            {formatInrFromPaise(inv.outstandingPaise)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          ) : null}
        </section>
      ) : null}

      {/* Customer Directory Table */}
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter customers by name or reference..."
            aria-label="Filter customers"
            className="w-full max-w-sm rounded-[4px] border border-[#DBD8D0] bg-[#FCFBF8] px-3 py-1.5 text-xs text-[#171614] placeholder:text-[#66625B] dark:border-[#2E2C29] dark:bg-[#1A1918] dark:text-[#EDEBE6] dark:placeholder:text-[#9C9890]"
          />
          <span className="font-mono text-[11px] text-[#66625B] dark:text-[#9C9890]">
            {filteredCustomers.length} / {customers.length}
          </span>
        </div>

        <div className="overflow-x-auto rounded-[4px] border border-[#DBD8D0] bg-[#FCFBF8] dark:border-[#2E2C29] dark:bg-[#1A1918]">
          <table className="min-w-full divide-y divide-[#DBD8D0] text-left text-sm dark:divide-[#2E2C29]">
            <thead className="bg-[#F4F3EF] font-mono text-[11px] uppercase tracking-wider text-[#66625B] dark:bg-[#121110] dark:text-[#9C9890]">
              <tr>
                <th className="px-4 py-3 font-medium">Customer</th>
                <th className="px-4 py-3 font-medium">Ref</th>
                <th className="px-4 py-3 font-medium">Terms</th>
                <th className="px-4 py-3 text-right font-medium">Open Invoices</th>
                <th className="px-4 py-3 text-right font-medium">Open Balance</th>
                <th className="px-4 py-3 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#DBD8D0] dark:divide-[#2E2C29]">
              {filteredCustomers.map((c) => {
                const isSelected = selected?.id === c.id;
                return (
                  <tr
                    key={c.id}
                    onClick={() => {
                      setSelectedId(c.id);
                      setShowInvoices(false);
                    }}
                    className={`cursor-pointer transition-colors hover:bg-[#F4F3EF]/60 dark:hover:bg-[#121110]/50 ${
                      isSelected ? "bg-[#F4F3EF] dark:bg-[#121110]" : ""
                    }`}
                  >
                    <td className="max-w-[260px] break-words px-4 py-3 font-medium text-[#171614] dark:text-[#EDEBE6]">
                      {c.name}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-[#66625B] dark:text-[#9C9890]">
                      {c.externalRef ?? "—"}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-[#66625B] dark:text-[#9C9890]">
                      {c.creditTermsDays} days
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-[#66625B] dark:text-[#9C9890]">
                      {c.snapshot.openInvoiceCount}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs font-semibold tabular-nums text-[#171614] dark:text-[#EDEBE6]">
                      {formatInrFromPaise(c.snapshot.totalOutstandingPaise)}
                    </td>
                    <td className="px-4 py-3 text-right" onClick={(e) => e.stopPropagation()}>
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedId(c.id);
                            setShowInvoices(false);
                          }}
                          className="rounded-[4px] border border-[#DBD8D0] px-2.5 py-1 text-xs font-medium text-[#171614] hover:border-[#171614] dark:border-[#2E2C29] dark:text-[#EDEBE6] dark:hover:border-[#EDEBE6]"
                        >
                          Snapshot
                        </button>
                        <Link
                          href={`/credit?customerId=${c.id}`}
                          className="rounded-[4px] border border-[#DBD8D0] px-2.5 py-1 text-xs font-medium text-[#171614] hover:border-[#171614] dark:border-[#2E2C29] dark:text-[#EDEBE6] dark:hover:border-[#EDEBE6]"
                        >
                          Check credit
                        </Link>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
