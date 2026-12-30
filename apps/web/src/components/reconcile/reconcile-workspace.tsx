"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type {
  BankTransactionMatchResult,
  ReconcileCustomerInput,
  ReconcileExistingPaymentInput,
  ReconcileOpenInvoiceInput,
} from "@dueflow/engine";
import { AlertTriangle, Search, Upload } from "lucide-react";
import { formatHumanDate, formatInrFromPaise } from "@/lib/format";
import type {
  BankStatementSummary,
  BankTransactionRecord,
  ReconciliationOverview,
} from "@/lib/reconcile/service";
import {
  filterAndSortBankTransactions,
  formatClassificationLabel,
  type ReconcileFilterTab,
  type ReconcileSortDir,
  type ReconcileSortField,
} from "@/lib/reconcile/workspace";
import { MatchReviewPanel } from "./match-review-panel";
import { StatementUploadPanel } from "./statement-upload-panel";

interface ReconcileWorkspaceProps {
  readonly statements: readonly BankStatementSummary[];
  readonly transactions: readonly BankTransactionRecord[];
  readonly overview: ReconciliationOverview;
  readonly matchResultsByTxnId: Readonly<Record<string, BankTransactionMatchResult>>;
  readonly customers: readonly ReconcileCustomerInput[];
  readonly openInvoices: readonly ReconcileOpenInvoiceInput[];
  readonly existingPayments: readonly ReconcileExistingPaymentInput[];
  readonly canEdit: boolean;
}

const FILTER_TABS: readonly { readonly id: ReconcileFilterTab; readonly label: string }[] = [
  { id: "all", label: "All" },
  { id: "unmatched", label: "Unmatched" },
  { id: "suggested", label: "Suggested" },
  { id: "confirmed", label: "Confirmed" },
  { id: "ignored", label: "Ignored" },
  { id: "duplicates", label: "Potential duplicates" },
  { id: "credits", label: "Credits" },
  { id: "debits", label: "Debits" },
];

function StatusBadge({
  status,
}: {
  readonly status: BankTransactionRecord["reconciliationStatus"];
}) {
  const styles =
    status === "confirmed"
      ? "border-[#16A34A]/30 bg-[#16A34A]/10 text-[#16A34A] dark:text-[#22C55E]"
      : status === "suggested"
        ? "border-[#D97706]/30 bg-[#D97706]/10 text-[#D97706] dark:text-[#F59E0B]"
        : status === "ignored"
          ? "border-[#DBD8D0] bg-[#F4F3EF] text-[#66625B] dark:border-[#2E2C29] dark:bg-[#121110] dark:text-[#9C9890]"
          : "border-[#DC2626]/30 bg-[#DC2626]/10 text-[#DC2626] dark:text-[#EF4444]";

  return (
    <span
      className={`inline-block rounded-[2px] border px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider ${styles}`}
    >
      {status}
    </span>
  );
}

export function ReconcileWorkspace({
  statements,
  transactions: initialTransactions,
  overview,
  matchResultsByTxnId,
  customers,
  openInvoices,
  existingPayments,
  canEdit,
}: ReconcileWorkspaceProps) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const [transactions, setTransactions] =
    useState<readonly BankTransactionRecord[]>(initialTransactions);
  const [showUpload, setShowUpload] = useState(statements.length === 0);

  useEffect(() => {
    setTransactions(initialTransactions);
  }, [initialTransactions]);
  const [selectedStatementId, setSelectedStatementId] = useState<string>("all");
  const [activeFilter, setActiveFilter] = useState<ReconcileFilterTab>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [sortBy, setSortBy] = useState<ReconcileSortField>("txnDate");
  const [sortDir, setSortDir] = useState<ReconcileSortDir>("desc");
  const [selectedTxnId, setSelectedTxnId] = useState<string | null>(transactions[0]?.id ?? null);

  const visibleTransactions = useMemo(
    () =>
      filterAndSortBankTransactions(transactions, {
        filter: activeFilter,
        searchQuery,
        statementId: selectedStatementId,
        sortBy,
        sortDir,
      }),
    [transactions, activeFilter, searchQuery, selectedStatementId, sortBy, sortDir],
  );

  const selectedTransaction = useMemo(
    () => transactions.find((t) => t.id === selectedTxnId) ?? visibleTransactions[0] ?? null,
    [transactions, selectedTxnId, visibleTransactions],
  );

  return (
    <div className="space-y-6 pb-20 lg:pb-6">
      {/* Header */}
      <header className="flex flex-col gap-3 border-b border-[#DBD8D0] pb-4 sm:flex-row sm:items-end sm:justify-between dark:border-[#2E2C29]">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-wider text-[#66625B] dark:text-[#9C9890]">
            Bank reconciliation
          </p>
          <h1 className="mt-1 font-display text-2xl font-semibold tracking-tight text-[#171614] dark:text-[#EDEBE6]">
            Statement matching &amp; receipt verification
          </h1>
          <p className="mt-1 text-xs text-[#66625B] dark:text-[#9C9890]">
            Upload bank statements, review deterministic invoice matches, and confirm receipts with
            audit-logged allocations.
          </p>
        </div>

        {canEdit ? (
          <button
            type="button"
            onClick={() => setShowUpload((prev) => !prev)}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-[4px] bg-[#171614] px-3.5 py-2 text-xs font-medium text-[#FCFBF8] dark:bg-[#EDEBE6] dark:text-[#121110]"
          >
            <Upload className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{showUpload ? "Hide upload" : "Upload statement"}</span>
          </button>
        ) : null}
      </header>

      {/* Overview KPI strip */}
      <section
        aria-label="Reconciliation overview"
        className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6"
      >
        {[
          { label: "Statements", value: overview.statementsUploaded },
          { label: "Transactions", value: overview.totalTransactions },
          { label: "Matched", value: overview.matchedTransactions, tone: "positive" },
          { label: "Unmatched", value: overview.unmatchedTransactions, tone: "danger" },
          { label: "Potential duplicates", value: overview.potentialDuplicates, tone: "warn" },
          { label: "Requiring review", value: overview.requiringReview },
        ].map((metric) => (
          <div
            key={metric.label}
            className="rounded-[4px] border border-[#DBD8D0] bg-[#FCFBF8] p-3 dark:border-[#2E2C29] dark:bg-[#1A1918]"
          >
            <p className="font-mono text-[10px] uppercase tracking-wider text-[#66625B] dark:text-[#9C9890]">
              {metric.label}
            </p>
            <p
              className={`mt-1 font-mono text-xl font-semibold tabular-nums ${
                metric.tone === "positive"
                  ? "text-[#16A34A] dark:text-[#22C55E]"
                  : metric.tone === "danger" && metric.value > 0
                    ? "text-[#DC2626] dark:text-[#EF4444]"
                    : metric.tone === "warn" && metric.value > 0
                      ? "text-[#D97706] dark:text-[#F59E0B]"
                      : "text-[#171614] dark:text-[#EDEBE6]"
              }`}
            >
              {metric.value}
            </p>
          </div>
        ))}
      </section>

      {showUpload ? (
        <StatementUploadPanel
          canEdit={canEdit}
          onStaged={() => {
            setShowUpload(false);
            startTransition(() => {
              router.refresh();
            });
          }}
        />
      ) : null}

      {/* Statement history */}
      {statements.length > 0 ? (
        <section className="rounded-[4px] border border-[#DBD8D0] bg-[#FCFBF8] p-4 dark:border-[#2E2C29] dark:bg-[#1A1918]">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3">
            <h2 className="font-display text-sm font-semibold text-[#171614] dark:text-[#EDEBE6]">
              Statement history
            </h2>
            {selectedStatementId !== "all" ? (
              <button
                type="button"
                onClick={() => setSelectedStatementId("all")}
                className="text-xs font-medium text-[#171614] underline-offset-2 hover:underline dark:text-[#EDEBE6]"
              >
                Show all statements
              </button>
            ) : null}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[600px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[#DBD8D0] font-mono text-[10px] uppercase tracking-wider text-[#66625B] dark:border-[#2E2C29] dark:text-[#9C9890]">
                  <th className="py-2 pr-3 font-medium">Filename</th>
                  <th className="py-2 px-3 font-medium">Date range</th>
                  <th className="py-2 px-3 font-medium">Uploaded</th>
                  <th className="py-2 px-3 text-right font-medium">Rows</th>
                  <th className="py-2 pl-3 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DBD8D0]/60 dark:divide-[#2E2C29]/60">
                {statements.map((stmt) => {
                  const isSelected = selectedStatementId === stmt.id;
                  return (
                    <tr
                      key={stmt.id}
                      onClick={() =>
                        setSelectedStatementId((prev) => (prev === stmt.id ? "all" : stmt.id))
                      }
                      className={`cursor-pointer transition-colors hover:bg-[#F4F3EF]/70 dark:hover:bg-[#121110]/70 ${
                        isSelected ? "bg-[#F4F3EF] dark:bg-[#121110]" : ""
                      }`}
                    >
                      <td className="py-2 pr-3 font-medium text-[#171614] dark:text-[#EDEBE6]">
                        {stmt.fileName}
                      </td>
                      <td className="py-2 px-3 font-mono text-[11px] text-[#66625B] dark:text-[#9C9890]">
                        {stmt.minTxnDate && stmt.maxTxnDate
                          ? `${formatHumanDate(stmt.minTxnDate)} – ${formatHumanDate(stmt.maxTxnDate)}`
                          : "—"}
                      </td>
                      <td className="py-2 px-3 font-mono text-[11px] text-[#66625B] dark:text-[#9C9890]">
                        {formatHumanDate(stmt.createdAt.slice(0, 10))}
                      </td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums">
                        {stmt.rowCount}
                      </td>
                      <td className="py-2 pl-3 font-mono text-[10px] uppercase tracking-wider">
                        {stmt.status}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {/* Main Transaction Workspace + Match Review Panel */}
      <div className="grid gap-5 lg:grid-cols-[1fr_420px] lg:items-start">
        <section className="space-y-3 rounded-[4px] border border-[#DBD8D0] bg-[#FCFBF8] p-4 dark:border-[#2E2C29] dark:bg-[#1A1918]">
          {/* Search & Sort Controls */}
          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative flex-1">
              <Search
                className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[#66625B] dark:text-[#9C9890]"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search description, UTR/reference, date, or amount..."
                aria-label="Search bank transactions"
                className="w-full rounded-[4px] border border-[#DBD8D0] bg-[#F4F3EF] py-1.5 pr-3 pl-8 text-xs text-[#171614] placeholder:text-[#66625B] dark:border-[#2E2C29] dark:bg-[#121110] dark:text-[#EDEBE6] dark:placeholder:text-[#9C9890]"
              />
            </div>

            <div className="flex items-center gap-2 text-xs">
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as ReconcileSortField)}
                aria-label="Sort transactions by"
                className="rounded-[4px] border border-[#DBD8D0] bg-[#F4F3EF] px-2 py-1.5 text-xs dark:border-[#2E2C29] dark:bg-[#121110]"
              >
                <option value="txnDate">Sort: Date</option>
                <option value="amountPaise">Sort: Amount</option>
                <option value="status">Sort: Status</option>
              </select>
              <button
                type="button"
                onClick={() => setSortDir((d) => (d === "desc" ? "asc" : "desc"))}
                className="rounded-[4px] border border-[#DBD8D0] bg-[#F4F3EF] px-2 py-1.5 font-mono text-[11px] dark:border-[#2E2C29] dark:bg-[#121110]"
              >
                {sortDir === "desc" ? "↓ Desc" : "↑ Asc"}
              </button>
            </div>
          </div>

          {/* Filter pills */}
          <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Transaction filters">
            {FILTER_TABS.map((tab) => {
              const active = activeFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveFilter(tab.id)}
                  className={`rounded-[4px] border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                    active
                      ? "border-[#171614] bg-[#171614] text-[#FCFBF8] dark:border-[#EDEBE6] dark:bg-[#EDEBE6] dark:text-[#121110]"
                      : "border-[#DBD8D0] bg-[#F4F3EF] text-[#66625B] hover:text-[#171614] dark:border-[#2E2C29] dark:bg-[#121110] dark:text-[#9C9890] dark:hover:text-[#EDEBE6]"
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          {visibleTransactions.length === 0 ? (
            <div className="rounded-[4px] border border-dashed border-[#DBD8D0] p-8 text-center text-xs text-[#66625B] dark:border-[#2E2C29] dark:text-[#9C9890]">
              {transactions.length === 0
                ? "No bank transactions staged yet. Upload a CSV or Excel statement above to begin."
                : "No transactions match the current search or filter."}
            </div>
          ) : (
            <>
              {/* Desktop Table */}
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#DBD8D0] font-mono text-[10px] uppercase tracking-wider text-[#66625B] dark:border-[#2E2C29] dark:text-[#9C9890]">
                      <th className="py-2 pr-2 font-medium">Date</th>
                      <th className="py-2 px-2 font-medium">Description / UTR</th>
                      <th className="py-2 px-2 font-medium">Class</th>
                      <th className="py-2 px-2 text-right font-medium">Amount</th>
                      <th className="py-2 pl-2 font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#DBD8D0]/60 dark:divide-[#2E2C29]/60">
                    {visibleTransactions.map((txn) => {
                      const isSelected = selectedTransaction?.id === txn.id;
                      return (
                        <tr
                          key={txn.id}
                          onClick={() => setSelectedTxnId(txn.id)}
                          className={`cursor-pointer transition-colors hover:bg-[#F4F3EF]/80 dark:hover:bg-[#121110]/80 ${
                            isSelected ? "bg-[#F4F3EF] dark:bg-[#121110]" : ""
                          }`}
                        >
                          <td className="py-2.5 pr-2 align-top font-mono text-[11px] whitespace-nowrap text-[#66625B] dark:text-[#9C9890]">
                            {formatHumanDate(txn.txnDate)}
                          </td>
                          <td className="py-2.5 px-2 align-top">
                            <div className="flex items-start gap-1.5">
                              {txn.possibleDuplicate ? (
                                <AlertTriangle
                                  className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#D97706] dark:text-[#F59E0B]"
                                  aria-label="Possible duplicate"
                                />
                              ) : null}
                              <div className="min-w-0">
                                <p className="line-clamp-1 font-medium text-[#171614] dark:text-[#EDEBE6]">
                                  {txn.description}
                                </p>
                                <p className="font-mono text-[10px] text-[#66625B] dark:text-[#9C9890]">
                                  {txn.reference ?? "No UTR/ref"}
                                </p>
                              </div>
                            </div>
                          </td>
                          <td className="py-2.5 px-2 align-top text-[11px] text-[#66625B] dark:text-[#9C9890]">
                            {formatClassificationLabel(txn.classification)}
                          </td>
                          <td
                            className={`py-2.5 px-2 text-right align-top font-mono text-xs font-semibold whitespace-nowrap tabular-nums ${
                              txn.direction === "credit"
                                ? "text-[#16A34A] dark:text-[#22C55E]"
                                : "text-[#DC2626] dark:text-[#EF4444]"
                            }`}
                          >
                            {txn.direction === "credit" ? "+" : "−"}
                            {formatInrFromPaise(txn.amountPaise)}
                          </td>
                          <td className="py-2.5 pl-2 align-top whitespace-nowrap">
                            <StatusBadge status={txn.reconciliationStatus} />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Mobile Card List */}
              <div className="space-y-2 md:hidden">
                {visibleTransactions.map((txn) => {
                  const isSelected = selectedTransaction?.id === txn.id;
                  return (
                    <button
                      key={txn.id}
                      type="button"
                      onClick={() => setSelectedTxnId(txn.id)}
                      className={`w-full rounded-[4px] border p-3 text-left transition-colors ${
                        isSelected
                          ? "border-[#171614] bg-[#F4F3EF] dark:border-[#EDEBE6] dark:bg-[#121110]"
                          : "border-[#DBD8D0] bg-[#FCFBF8] dark:border-[#2E2C29] dark:bg-[#1A1918]"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="font-mono text-[10px] text-[#66625B] dark:text-[#9C9890]">
                          {formatHumanDate(txn.txnDate)}
                        </span>
                        <StatusBadge status={txn.reconciliationStatus} />
                      </div>
                      <p className="mt-1 text-xs font-medium text-[#171614] dark:text-[#EDEBE6]">
                        {txn.description}
                      </p>
                      <div className="mt-1.5 flex items-center justify-between text-xs">
                        <span className="font-mono text-[10px] text-[#66625B] dark:text-[#9C9890]">
                          {txn.reference ?? formatClassificationLabel(txn.classification)}
                        </span>
                        <span
                          className={`font-mono font-semibold tabular-nums ${
                            txn.direction === "credit"
                              ? "text-[#16A34A] dark:text-[#22C55E]"
                              : "text-[#DC2626] dark:text-[#EF4444]"
                          }`}
                        >
                          {txn.direction === "credit" ? "+" : "−"}
                          {formatInrFromPaise(txn.amountPaise)}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </>
          )}
        </section>

        <MatchReviewPanel
          transaction={selectedTransaction}
          matchResult={
            selectedTransaction ? (matchResultsByTxnId[selectedTransaction.id] ?? null) : null
          }
          customers={customers}
          openInvoices={openInvoices}
          existingPayments={existingPayments}
          canEdit={canEdit}
          onConfirmed={(result) => {
            setTransactions((prev) =>
              prev.map((txn) =>
                txn.id === result.transactionId
                  ? {
                      ...txn,
                      reconciliationStatus: result.status,
                      actionTaken: result.actionTaken,
                      matchedPaymentId: result.paymentId,
                      matchedInvoiceIds: result.matchedInvoiceIds,
                    }
                  : txn,
              ),
            );
            startTransition(() => {
              router.refresh();
            });
          }}
        />
      </div>
    </div>
  );
}
