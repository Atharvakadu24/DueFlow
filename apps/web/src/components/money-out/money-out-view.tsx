"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ArrowUpDown, Search } from "lucide-react";
import { formatHumanDate, formatInrFromPaise } from "@/lib/format";
import {
  filterAndSortMoneyOutBills,
  type LoadMoneyOutOutcome,
  type MoneyOutBillItem,
  type MoneyOutFilter,
  type MoneyOutSortDir,
  type MoneyOutSortField,
} from "@/lib/money-out/types";

interface MoneyOutViewProps {
  readonly initialOutcome: LoadMoneyOutOutcome;
  readonly canImport: boolean;
}

const FILTER_OPTIONS: readonly { readonly value: MoneyOutFilter; readonly label: string }[] = [
  { value: "all", label: "All" },
  { value: "upcoming", label: "Upcoming" },
  { value: "overdue", label: "Overdue" },
  { value: "paid", label: "Paid" },
];

function renderTimingLabel(bill: MoneyOutBillItem): string {
  if (bill.status === "paid") {
    return bill.paidDate ? `Paid ${formatHumanDate(bill.paidDate)}` : "Paid";
  }
  if (bill.status === "cancelled") {
    return "Cancelled";
  }
  if (bill.daysDelta < 0) {
    const days = Math.abs(bill.daysDelta);
    return `${days} ${days === 1 ? "day" : "days"} overdue`;
  }
  if (bill.daysDelta === 0) {
    return "Due today";
  }
  return `In ${bill.daysDelta} ${bill.daysDelta === 1 ? "day" : "days"}`;
}

function renderStatusBadge(bill: MoneyOutBillItem) {
  if (bill.isOverdue) {
    return (
      <span className="inline-block rounded-[2px] border border-[#B3261E]/60 px-1.5 py-0.5 font-mono text-[10px] font-medium uppercase tracking-wider text-[#B3261E] dark:border-[#EF6A54]/60 dark:text-[#EF6A54]">
        OVERDUE
      </span>
    );
  }
  if (bill.status === "paid") {
    return (
      <span className="inline-block rounded-[2px] border border-[#2F6B45]/60 px-1.5 py-0.5 font-mono text-[10px] font-medium uppercase tracking-wider text-[#2F6B45] dark:border-[#8DBB76]/60 dark:text-[#8DBB76]">
        PAID
      </span>
    );
  }
  if (bill.status === "cancelled") {
    return (
      <span className="inline-block rounded-[2px] border border-[#DBD8D0] px-1.5 py-0.5 font-mono text-[10px] font-medium uppercase tracking-wider text-[#66625B] dark:border-[#2E2C29] dark:text-[#9C9890]">
        CANCELLED
      </span>
    );
  }
  return (
    <span className="inline-block rounded-[2px] border border-[#8A5A00]/60 px-1.5 py-0.5 font-mono text-[10px] font-medium uppercase tracking-wider text-[#8A5A00] dark:border-[#E8A317]/60 dark:text-[#E8A317]">
      OPEN
    </span>
  );
}

export function MoneyOutView({ initialOutcome, canImport }: MoneyOutViewProps) {
  const [filter, setFilter] = useState<MoneyOutFilter>("all");
  const [search, setSearch] = useState("");
  const [sortBy, setSortBy] = useState<MoneyOutSortField>("dueDate");
  const [sortDir, setSortDir] = useState<MoneyOutSortDir>("asc");

  const visibleBills = useMemo(() => {
    if (initialOutcome.status !== "ready") {
      return [];
    }
    return filterAndSortMoneyOutBills(initialOutcome.data.bills, {
      filter,
      search,
      sortBy,
      sortDir,
    });
  }, [initialOutcome, filter, search, sortBy, sortDir]);

  if (initialOutcome.status === "error") {
    return (
      <div className="space-y-6">
        <div className="border-b border-[#DBD8D0] pb-4 dark:border-[#2E2C29]">
          <p className="font-mono text-[11px] font-medium uppercase tracking-wider text-[#66625B] dark:text-[#9C9890]">
            Payables &amp; Outflows
          </p>
          <h1 className="mt-1 font-display text-2xl font-semibold tracking-tight text-[#171614] dark:text-[#EDEBE6]">
            Money Out
          </h1>
        </div>
        <div
          role="alert"
          className="rounded-[4px] border border-[#B3261E]/40 bg-[#B3261E]/10 p-4 text-sm text-[#B3261E] dark:border-[#EF6A54]/40 dark:bg-[#EF6A54]/10 dark:text-[#EF6A54]"
        >
          {initialOutcome.message}
        </div>
      </div>
    );
  }

  const { data } = initialOutcome;

  function toggleSort(nextField: MoneyOutSortField) {
    if (sortBy === nextField) {
      setSortDir((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setSortBy(nextField);
      setSortDir(nextField === "amount" ? "desc" : "asc");
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#DBD8D0] pb-4 dark:border-[#2E2C29]">
        <div>
          <p className="font-mono text-[11px] font-medium uppercase tracking-wider text-[#66625B] dark:text-[#9C9890]">
            Payables &amp; Outflows · {formatHumanDate(data.asOfDate)}
          </p>
          <h1 className="mt-1 font-display text-2xl font-semibold tracking-tight text-[#171614] dark:text-[#EDEBE6]">
            Money Out
          </h1>
        </div>
        {canImport ? (
          <Link
            href="/imports"
            className="rounded-[4px] bg-[#171614] px-3.5 py-2 text-xs font-semibold text-[#FCFBF8] transition hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#171614] dark:bg-[#EDEBE6] dark:text-[#121110] dark:focus-visible:outline-[#EDEBE6]"
          >
            Import Bills
          </Link>
        ) : null}
      </div>

      {/* Ruled 4-column summary strip */}
      <section className="grid divide-y divide-[#DBD8D0] rounded-[4px] border border-[#DBD8D0] bg-[#FCFBF8] sm:grid-cols-2 sm:divide-x sm:divide-y-0 lg:grid-cols-4 dark:divide-[#2E2C29] dark:border-[#2E2C29] dark:bg-[#1A1918]">
        <div className="p-5">
          <p className="text-xs font-medium text-[#66625B] dark:text-[#9C9890]">
            Total outstanding bills
          </p>
          <p className="mt-1 border-b-4 border-double border-[#DBD8D0] pb-1 font-mono text-2xl font-semibold tabular-nums text-[#171614] dark:border-[#2E2C29] dark:text-[#EDEBE6]">
            {formatInrFromPaise(data.totalOutstandingPaise)}
          </p>
          <p className="mt-1.5 font-mono text-xs text-[#66625B] dark:text-[#9C9890]">
            {data.openBillCount} open {data.openBillCount === 1 ? "bill" : "bills"}
          </p>
        </div>

        <div className="p-5">
          <p className="text-xs font-medium text-[#66625B] dark:text-[#9C9890]">
            Bills due soon (7d)
          </p>
          <p className="mt-1 border-b-4 border-double border-[#DBD8D0] pb-1 font-mono text-2xl font-semibold tabular-nums text-[#8A5A00] dark:border-[#2E2C29] dark:text-[#E8A317]">
            {formatInrFromPaise(data.dueSoonPaise)}
          </p>
          <p className="mt-1.5 font-mono text-xs text-[#66625B] dark:text-[#9C9890]">
            {data.dueSoonCount} due within 7 days
          </p>
        </div>

        <div className="p-5">
          <p className="text-xs font-medium text-[#66625B] dark:text-[#9C9890]">Overdue bills</p>
          <p
            className={`mt-1 border-b-4 border-double border-[#DBD8D0] pb-1 font-mono text-2xl font-semibold tabular-nums dark:border-[#2E2C29] ${
              data.overduePaise > 0
                ? "text-[#B3261E] dark:text-[#EF6A54]"
                : "text-[#2F6B45] dark:text-[#8DBB76]"
            }`}
          >
            {formatInrFromPaise(data.overduePaise)}
          </p>
          <p className="mt-1.5 font-mono text-xs text-[#66625B] dark:text-[#9C9890]">
            {data.overdueCount} overdue
          </p>
        </div>

        <div className="p-5">
          <p className="text-xs font-medium text-[#66625B] dark:text-[#9C9890]">
            Upcoming expected outflows
          </p>
          <p className="mt-1 border-b-4 border-double border-[#DBD8D0] pb-1 font-mono text-2xl font-semibold tabular-nums text-[#171614] dark:border-[#2E2C29] dark:text-[#EDEBE6]">
            {formatInrFromPaise(data.upcomingExpectedOutflowsPaise)}
          </p>
          <p className="mt-1.5 font-mono text-xs text-[#66625B] dark:text-[#9C9890]">
            {data.upcomingExpectedOutflowsCount} scheduled{" "}
            {data.upcomingExpectedOutflowsCount === 1 ? "outflow" : "outflows"}
          </p>
        </div>
      </section>

      {data.bills.length === 0 ? (
        <div className="rounded-[4px] border border-[#DBD8D0] bg-[#FCFBF8] p-8 text-center dark:border-[#2E2C29] dark:bg-[#1A1918]">
          <h2 className="font-display text-base font-semibold text-[#171614] dark:text-[#EDEBE6]">
            No bills recorded yet
          </h2>
          <p className="mt-1 text-sm text-[#66625B] dark:text-[#9C9890]">
            {canImport
              ? "Import a CSV or Excel bills file to track upcoming supplier payables and overdue obligations."
              : "Ask an organisation owner or accounts member to import supplier bills."}
          </p>
          {canImport ? (
            <Link
              href="/imports"
              className="mt-4 inline-block rounded-[4px] bg-[#171614] px-4 py-2 text-xs font-semibold text-[#FCFBF8] transition hover:opacity-90 dark:bg-[#EDEBE6] dark:text-[#121110]"
            >
              Import Bills
            </Link>
          ) : null}
        </div>
      ) : (
        <section className="space-y-4">
          {/* Filter, search, and sort bar */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div role="tablist" aria-label="Filter bills" className="flex flex-wrap gap-1.5">
              {FILTER_OPTIONS.map((opt) => {
                const isActive = filter === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    onClick={() => setFilter(opt.value)}
                    className={`rounded-[4px] px-3 py-1.5 text-xs font-medium transition ${
                      isActive
                        ? "bg-[#171614] text-[#FCFBF8] dark:bg-[#EDEBE6] dark:text-[#121110]"
                        : "border border-[#DBD8D0] bg-[#FCFBF8] text-[#66625B] hover:text-[#171614] dark:border-[#2E2C29] dark:bg-[#1A1918] dark:text-[#9C9890] dark:hover:text-[#EDEBE6]"
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search
                  className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[#66625B] dark:text-[#9C9890]"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  aria-label="Search bills by supplier or reference"
                  placeholder="Search supplier or ref..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="rounded-[4px] border border-[#DBD8D0] bg-[#FCFBF8] py-1.5 pr-3 pl-8 text-xs text-[#171614] placeholder:text-[#66625B]/70 focus:border-[#171614] focus:outline-none dark:border-[#2E2C29] dark:bg-[#1A1918] dark:text-[#EDEBE6] dark:placeholder:text-[#9C9890]/60 dark:focus:border-[#EDEBE6]"
                />
              </div>

              <button
                type="button"
                onClick={() => toggleSort("dueDate")}
                className={`inline-flex items-center gap-1 rounded-[4px] border px-2.5 py-1.5 text-xs font-medium transition ${
                  sortBy === "dueDate"
                    ? "border-[#171614] bg-[#F4F3EF] text-[#171614] dark:border-[#EDEBE6] dark:bg-[#121110] dark:text-[#EDEBE6]"
                    : "border-[#DBD8D0] bg-[#FCFBF8] text-[#66625B] dark:border-[#2E2C29] dark:bg-[#1A1918] dark:text-[#9C9890]"
                }`}
              >
                <span>Due date</span>
                <ArrowUpDown className="h-3 w-3" aria-hidden="true" />
                {sortBy === "dueDate" ? (
                  <span className="font-mono text-[10px] uppercase">{sortDir}</span>
                ) : null}
              </button>

              <button
                type="button"
                onClick={() => toggleSort("amount")}
                className={`inline-flex items-center gap-1 rounded-[4px] border px-2.5 py-1.5 text-xs font-medium transition ${
                  sortBy === "amount"
                    ? "border-[#171614] bg-[#F4F3EF] text-[#171614] dark:border-[#EDEBE6] dark:bg-[#121110] dark:text-[#EDEBE6]"
                    : "border-[#DBD8D0] bg-[#FCFBF8] text-[#66625B] dark:border-[#2E2C29] dark:bg-[#1A1918] dark:text-[#9C9890]"
                }`}
              >
                <span>Amount</span>
                <ArrowUpDown className="h-3 w-3" aria-hidden="true" />
                {sortBy === "amount" ? (
                  <span className="font-mono text-[10px] uppercase">{sortDir}</span>
                ) : null}
              </button>
            </div>
          </div>

          {visibleBills.length === 0 ? (
            <div className="rounded-[4px] border border-[#DBD8D0] bg-[#FCFBF8] p-6 text-center text-sm text-[#66625B] dark:border-[#2E2C29] dark:bg-[#1A1918] dark:text-[#9C9890]">
              No bills match the current filter or search query.
            </div>
          ) : (
            <div className="overflow-x-auto rounded-[4px] border border-[#DBD8D0] bg-[#FCFBF8] dark:border-[#2E2C29] dark:bg-[#1A1918]">
              <table className="min-w-full divide-y divide-[#DBD8D0] text-left text-sm dark:divide-[#2E2C29]">
                <thead className="bg-[#F4F3EF] font-mono text-[11px] uppercase tracking-wider text-[#66625B] dark:bg-[#121110] dark:text-[#9C9890]">
                  <tr>
                    <th className="px-4 py-3 font-medium">Bill / Ref</th>
                    <th className="px-4 py-3 font-medium">Supplier / Payee</th>
                    <th className="px-4 py-3 text-right font-medium">Amount</th>
                    <th className="px-4 py-3 font-medium">Due date</th>
                    <th className="px-4 py-3 font-medium">Status</th>
                    <th className="px-4 py-3 text-right font-medium">Timing</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#DBD8D0] dark:divide-[#2E2C29]">
                  {visibleBills.map((bill) => (
                    <tr
                      key={bill.id}
                      className="transition-colors hover:bg-[#F4F3EF]/60 dark:hover:bg-[#121110]/50"
                    >
                      <td className="px-4 py-3 font-mono text-xs text-[#66625B] dark:text-[#9C9890]">
                        {bill.externalRef ?? "—"}
                      </td>
                      <td className="max-w-[260px] break-words px-4 py-3 font-medium text-[#171614] dark:text-[#EDEBE6]">
                        {bill.vendorName}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs font-semibold tabular-nums text-[#171614] dark:text-[#EDEBE6]">
                        {formatInrFromPaise(bill.amountPaise)}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-[#171614] dark:text-[#EDEBE6]">
                        {formatHumanDate(bill.dueDate)}
                      </td>
                      <td className="px-4 py-3">{renderStatusBadge(bill)}</td>
                      <td
                        className={`px-4 py-3 text-right font-mono text-xs tabular-nums ${
                          bill.isOverdue
                            ? "font-medium text-[#B3261E] dark:text-[#EF6A54]"
                            : "text-[#66625B] dark:text-[#9C9890]"
                        }`}
                      >
                        {renderTimingLabel(bill)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {data.upcomingOutflows.length > 0 ? (
        <section className="space-y-3">
          <h2 className="font-display text-base font-semibold text-[#171614] dark:text-[#EDEBE6]">
            Scheduled Expected Outflows
          </h2>
          <div className="overflow-x-auto rounded-[4px] border border-[#DBD8D0] bg-[#FCFBF8] dark:border-[#2E2C29] dark:bg-[#1A1918]">
            <table className="min-w-full divide-y divide-[#DBD8D0] text-left text-xs dark:divide-[#2E2C29]">
              <thead className="bg-[#F4F3EF] font-mono text-[11px] uppercase tracking-wider text-[#66625B] dark:bg-[#121110] dark:text-[#9C9890]">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Description</th>
                  <th className="px-4 py-2.5 font-medium">Expected date</th>
                  <th className="px-4 py-2.5 text-right font-medium">Amount</th>
                  <th className="px-4 py-2.5 text-right font-medium">Timing</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DBD8D0] dark:divide-[#2E2C29]">
                {data.upcomingOutflows.map((flow) => (
                  <tr key={flow.id}>
                    <td className="px-4 py-2.5 font-medium text-[#171614] dark:text-[#EDEBE6]">
                      {flow.label}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-[#66625B] dark:text-[#9C9890]">
                      {formatHumanDate(flow.expectedDate)}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono font-semibold tabular-nums text-[#171614] dark:text-[#EDEBE6]">
                      {formatInrFromPaise(flow.amountPaise)}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono text-[#66625B] dark:text-[#9C9890]">
                      {flow.daysDelta === 0
                        ? "Today"
                        : `In ${flow.daysDelta} ${flow.daysDelta === 1 ? "day" : "days"}`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}
    </div>
  );
}
