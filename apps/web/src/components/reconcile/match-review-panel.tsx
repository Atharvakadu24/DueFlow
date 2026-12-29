"use client";

import { useEffect, useMemo, useState } from "react";
import type {
  BankMatchCandidate,
  BankTransactionMatchResult,
  ReconcileCustomerInput,
  ReconcileExistingPaymentInput,
  ReconcileOpenInvoiceInput,
} from "@dueflow/engine";
import { AlertTriangle, CheckCircle2, Loader2, ShieldAlert } from "lucide-react";
import {
  confirmBankReconciliationAction,
  type ConfirmBankReconciliationResponse,
} from "@/app/actions/reconcile";
import { formatHumanDate, formatInrFromPaise } from "@/lib/format";
import type { BankReconciliationAction } from "@/lib/reconcile/schemas";
import type { BankTransactionRecord } from "@/lib/reconcile/service";
import {
  formatClassificationLabel,
  formatConfidenceLabel,
  validateAllocationDrafts,
  type EditableAllocationDraft,
} from "@/lib/reconcile/workspace";

interface MatchReviewPanelProps {
  readonly transaction: BankTransactionRecord | null;
  readonly matchResult: BankTransactionMatchResult | null;
  readonly customers: readonly ReconcileCustomerInput[];
  readonly openInvoices: readonly ReconcileOpenInvoiceInput[];
  readonly existingPayments: readonly ReconcileExistingPaymentInput[];
  readonly canEdit: boolean;
  readonly onConfirmed: (result: ConfirmBankReconciliationResponse) => void;
}

function paiseToRupeesInput(paise: number): string {
  return (paise / 100).toFixed(paise % 100 === 0 ? 0 : 2);
}

export function MatchReviewPanel({
  transaction,
  matchResult,
  customers,
  openInvoices,
  existingPayments,
  canEdit,
  onConfirmed,
}: MatchReviewPanelProps) {
  const [selectedAction, setSelectedAction] =
    useState<BankReconciliationAction>("record_payment_allocate");
  const [customerId, setCustomerId] = useState<string>("");
  const [allocationDrafts, setAllocationDrafts] = useState<EditableAllocationDraft[]>([]);
  const [existingPaymentId, setExistingPaymentId] = useState<string>("");
  const [ignoreConfirmed, setIgnoreConfirmed] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const openInvoicesById = useMemo(
    () => new Map(openInvoices.map((inv) => [inv.invoiceId, inv])),
    [openInvoices],
  );
  const customersById = useMemo(
    () => new Map(customers.map((c) => [c.customerId, c])),
    [customers],
  );

  // Reset local review state whenever the selected transaction changes.
  useEffect(() => {
    setError(null);
    setIgnoreConfirmed(false);
    setIsSubmitting(false);

    if (!transaction) {
      setCustomerId("");
      setAllocationDrafts([]);
      setExistingPaymentId("");
      return;
    }

    const canReconcileAsPayment =
      transaction.direction === "credit" &&
      (transaction.classification === "customer_receipt_candidate" ||
        transaction.classification === "unclassified");

    if (!canReconcileAsPayment) {
      setSelectedAction("mark_ignored");
      setCustomerId("");
      setAllocationDrafts([]);
      setExistingPaymentId("");
      return;
    }

    const top = matchResult?.candidates[0] ?? null;
    if (top?.kind === "link_existing_payment" && top.existingPaymentId) {
      setSelectedAction("link_existing_payment");
      setCustomerId(top.customerId);
      setExistingPaymentId(top.existingPaymentId);
      setAllocationDrafts([]);
    } else if (top?.kind === "on_account") {
      setSelectedAction("record_payment_on_account");
      setCustomerId(top.customerId);
      setExistingPaymentId("");
      setAllocationDrafts([]);
    } else if (top && top.allocations.length > 0) {
      setSelectedAction("record_payment_allocate");
      setCustomerId(top.customerId);
      setExistingPaymentId("");
      setAllocationDrafts(
        top.allocations.map((alloc) => ({
          invoiceId: alloc.invoiceId,
          amountRupees: paiseToRupeesInput(alloc.amountPaise),
        })),
      );
    } else {
      setSelectedAction("record_payment_allocate");
      setCustomerId(transaction.matchedCustomerId ?? "");
      setExistingPaymentId("");
      setAllocationDrafts([]);
    }
  }, [transaction, matchResult]);

  if (!transaction) {
    return (
      <aside className="rounded-[4px] border border-[#DBD8D0] bg-[#FCFBF8] p-5 text-sm text-[#66625B] dark:border-[#2E2C29] dark:bg-[#1A1918] dark:text-[#9C9890]">
        <p className="font-display text-base font-semibold text-[#171614] dark:text-[#EDEBE6]">
          Match review
        </p>
        <p className="mt-2 text-xs leading-relaxed">
          Select a bank transaction from the table to inspect classification details, candidate
          invoice matches, and confirm reconciliation.
        </p>
      </aside>
    );
  }

  const isFinalized =
    transaction.reconciliationStatus === "confirmed" ||
    transaction.reconciliationStatus === "ignored";
  const canReconcileAsPayment =
    transaction.direction === "credit" &&
    (transaction.classification === "customer_receipt_candidate" ||
      transaction.classification === "unclassified");

  const customerInvoices = openInvoices.filter(
    (inv) => inv.customerId === customerId && inv.issueDate <= transaction.txnDate,
  );
  const eligibleExistingPayments = existingPayments.filter(
    (pay) => !pay.alreadyLinked && pay.amountPaise === transaction.amountPaise,
  );

  const allocationValidation = validateAllocationDrafts(
    allocationDrafts,
    transaction.amountPaise,
    openInvoicesById,
  );

  function applyCandidate(candidate: BankMatchCandidate) {
    setError(null);
    if (candidate.kind === "link_existing_payment" && candidate.existingPaymentId) {
      setSelectedAction("link_existing_payment");
      setCustomerId(candidate.customerId);
      setExistingPaymentId(candidate.existingPaymentId);
      setAllocationDrafts([]);
      return;
    }
    if (candidate.kind === "on_account") {
      setSelectedAction("record_payment_on_account");
      setCustomerId(candidate.customerId);
      setExistingPaymentId("");
      setAllocationDrafts([]);
      return;
    }
    setSelectedAction("record_payment_allocate");
    setCustomerId(candidate.customerId);
    setExistingPaymentId("");
    setAllocationDrafts(
      candidate.allocations.map((alloc) => ({
        invoiceId: alloc.invoiceId,
        amountRupees: paiseToRupeesInput(alloc.amountPaise),
      })),
    );
  }

  function toggleInvoiceSelection(invoice: ReconcileOpenInvoiceInput) {
    const exists = allocationDrafts.some((d) => d.invoiceId === invoice.invoiceId);
    if (exists) {
      setAllocationDrafts((prev) => prev.filter((d) => d.invoiceId !== invoice.invoiceId));
      return;
    }
    if (!transaction) return;
    const currentlyAllocated = allocationValidation.entries.reduce(
      (sum, entry) => sum + entry.amountPaise,
      0,
    );
    const remaining = Math.max(0, transaction.amountPaise - currentlyAllocated);
    const suggested = Math.min(invoice.outstandingPaise, remaining || invoice.outstandingPaise);
    setAllocationDrafts((prev) => [
      ...prev,
      { invoiceId: invoice.invoiceId, amountRupees: paiseToRupeesInput(suggested) },
    ]);
  }

  async function handleConfirm() {
    if (!transaction || isSubmitting || !canEdit || isFinalized) return;

    setError(null);

    if (selectedAction === "mark_ignored" && !ignoreConfirmed) {
      setError("Confirm that you want to mark this transaction as ignored.");
      return;
    }
    if (selectedAction === "record_payment_allocate" && !allocationValidation.valid) {
      setError(allocationValidation.error ?? "Review invoice allocations before confirming.");
      return;
    }
    if (selectedAction === "record_payment_on_account" && !customerId) {
      setError("Select a customer for this on-account receipt.");
      return;
    }
    if (selectedAction === "link_existing_payment" && !existingPaymentId) {
      setError("Select an existing unlinked payment.");
      return;
    }

    setIsSubmitting(true);
    const idempotencyKey = `rec-${transaction.id}-${selectedAction}`;

    const res = await confirmBankReconciliationAction({
      transactionId: transaction.id,
      action: selectedAction,
      customerId:
        selectedAction === "record_payment_allocate" ||
        selectedAction === "record_payment_on_account"
          ? customerId
          : null,
      allocations:
        selectedAction === "record_payment_allocate" ? [...allocationValidation.entries] : [],
      existingPaymentId: selectedAction === "link_existing_payment" ? existingPaymentId : null,
      idempotencyKey,
    });

    setIsSubmitting(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    onConfirmed(res.data);
  }

  const canSubmit =
    canEdit &&
    !isFinalized &&
    !isSubmitting &&
    ((selectedAction === "mark_ignored" && ignoreConfirmed) ||
      (selectedAction === "record_payment_allocate" &&
        Boolean(customerId) &&
        allocationValidation.valid) ||
      (selectedAction === "record_payment_on_account" && Boolean(customerId)) ||
      (selectedAction === "link_existing_payment" && Boolean(existingPaymentId)));

  return (
    <aside className="space-y-4 rounded-[4px] border border-[#DBD8D0] bg-[#FCFBF8] p-4 sm:p-5 dark:border-[#2E2C29] dark:bg-[#1A1918]">
      <div className="flex items-start justify-between gap-2 border-b border-[#DBD8D0] pb-3 dark:border-[#2E2C29]">
        <div>
          <p className="font-mono text-[10px] uppercase tracking-wider text-[#66625B] dark:text-[#9C9890]">
            Row #{transaction.rowNumber} · {formatHumanDate(transaction.txnDate)}
          </p>
          <h2 className="mt-0.5 font-display text-base font-semibold text-[#171614] dark:text-[#EDEBE6]">
            {transaction.description}
          </h2>
          {transaction.reference ? (
            <p className="mt-0.5 font-mono text-xs text-[#66625B] dark:text-[#9C9890]">
              Ref / UTR: {transaction.reference}
            </p>
          ) : null}
        </div>
        <div className="text-right">
          <span
            className={`font-mono text-base font-semibold tabular-nums ${
              transaction.direction === "credit"
                ? "text-[#16A34A] dark:text-[#22C55E]"
                : "text-[#DC2626] dark:text-[#EF4444]"
            }`}
          >
            {transaction.direction === "credit" ? "+" : "−"}
            {formatInrFromPaise(transaction.amountPaise)}
          </span>
          <p className="mt-0.5 font-mono text-[10px] uppercase tracking-wider text-[#66625B] dark:text-[#9C9890]">
            {formatClassificationLabel(transaction.classification)}
          </p>
        </div>
      </div>

      {transaction.possibleDuplicate ? (
        <div className="flex items-start gap-2 rounded-[4px] border border-[#D97706]/40 bg-[#D97706]/5 p-3 text-xs text-[#D97706] dark:text-[#F59E0B]">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <div>
            <p className="font-medium">Possible cross-statement duplicate</p>
            <p className="mt-0.5 text-[#66625B] dark:text-[#9C9890]">
              A transaction with the same date, direction, amount, reference, and narration appears
              in {transaction.otherStatementIds.length} other uploaded statement(s). Confirm only if
              this is a distinct settlement.
            </p>
          </div>
        </div>
      ) : null}

      {transaction.matchReasons.length > 0 ? (
        <div className="rounded-[4px] border border-[#DBD8D0] bg-[#F4F3EF] p-3 text-xs dark:border-[#2E2C29] dark:bg-[#121110]">
          <p className="font-mono text-[10px] uppercase tracking-wider text-[#66625B] dark:text-[#9C9890]">
            Classification &amp; match notes
          </p>
          <ul className="mt-1 space-y-1 text-[#171614] dark:text-[#EDEBE6]">
            {transaction.matchReasons.map((reason, idx) => (
              <li key={idx}>• {reason}</li>
            ))}
          </ul>
        </div>
      ) : null}

      {isFinalized ? (
        <div className="rounded-[4px] border border-[#16A34A]/30 bg-[#16A34A]/5 p-3 text-xs">
          <div className="flex items-center gap-1.5 font-medium text-[#16A34A] dark:text-[#22C55E]">
            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>
              {transaction.reconciliationStatus === "ignored"
                ? "Marked as ignored"
                : "Reconciliation confirmed"}
            </span>
          </div>
          <p className="mt-1 text-[#66625B] dark:text-[#9C9890]">
            Action: <span className="font-mono">{transaction.actionTaken ?? "—"}</span>
            {transaction.matchedInvoiceIds.length > 0
              ? ` · ${transaction.matchedInvoiceIds.length} invoice(s) linked`
              : ""}
          </p>
        </div>
      ) : null}

      {!isFinalized && matchResult && matchResult.candidates.length > 0 ? (
        <div className="space-y-2">
          <p className="font-mono text-[10px] uppercase tracking-wider text-[#66625B] dark:text-[#9C9890]">
            Suggested matches ({matchResult.candidates.length})
          </p>
          <div className="space-y-2">
            {matchResult.candidates.slice(0, 4).map((candidate, idx) => (
              <div
                key={`${candidate.kind}-${candidate.customerId}-${idx}`}
                className="rounded-[4px] border border-[#DBD8D0] bg-[#F4F3EF] p-3 text-xs dark:border-[#2E2C29] dark:bg-[#121110]"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-medium text-[#171614] dark:text-[#EDEBE6]">
                      {candidate.customerName}
                    </p>
                    <p className="font-mono text-[10px] uppercase tracking-wider text-[#66625B] dark:text-[#9C9890]">
                      {candidate.kind.replace(/_/g, " ")} ·{" "}
                      {formatConfidenceLabel(candidate.confidence)}
                    </p>
                  </div>
                  {canEdit ? (
                    <button
                      type="button"
                      onClick={() => applyCandidate(candidate)}
                      className="rounded-[4px] border border-[#DBD8D0] bg-[#FCFBF8] px-2 py-1 text-[11px] font-medium text-[#171614] hover:border-[#171614] dark:border-[#2E2C29] dark:bg-[#1A1918] dark:text-[#EDEBE6] dark:hover:border-[#EDEBE6]"
                    >
                      Load suggestion
                    </button>
                  ) : null}
                </div>
                <ul className="mt-1.5 space-y-0.5 text-[11px] text-[#66625B] dark:text-[#9C9890]">
                  {candidate.reasons.map((r, rIdx) => (
                    <li key={rIdx}>• {r}</li>
                  ))}
                </ul>
                {candidate.allocations.length > 0 ? (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {candidate.allocations.map((a) => (
                      <span
                        key={a.invoiceId}
                        className="rounded-[2px] border border-[#DBD8D0] bg-[#FCFBF8] px-1.5 py-0.5 font-mono text-[10px] tabular-nums dark:border-[#2E2C29] dark:bg-[#1A1918]"
                      >
                        {a.invoiceNumber}: {formatInrFromPaise(a.amountPaise)}
                      </span>
                    ))}
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {!isFinalized && !canReconcileAsPayment ? (
        <div className="rounded-[4px] border border-[#DBD8D0] bg-[#F4F3EF] p-3 text-xs text-[#66625B] dark:border-[#2E2C29] dark:bg-[#121110] dark:text-[#9C9890]">
          <div className="flex items-start gap-2">
            <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <p>
              {transaction.direction === "debit"
                ? "Outgoing bank debits cannot record customer receipts or mark supplier bills paid in this workflow. Leave unmatched or mark as ignored."
                : "Internal transfers cannot be reconciled as customer invoice payments. Leave unmatched or mark as ignored."}
            </p>
          </div>
        </div>
      ) : null}

      {!isFinalized && canEdit ? (
        <div className="space-y-3 border-t border-[#DBD8D0] pt-3 dark:border-[#2E2C29]">
          <div className="space-y-1.5">
            <p className="font-mono text-[10px] uppercase tracking-wider text-[#66625B] dark:text-[#9C9890]">
              Reconciliation action
            </p>
            <div className="grid grid-cols-2 gap-1.5 text-xs">
              {canReconcileAsPayment ? (
                <>
                  <button
                    type="button"
                    onClick={() => setSelectedAction("record_payment_allocate")}
                    className={`rounded-[4px] border px-2 py-1.5 text-left font-medium ${
                      selectedAction === "record_payment_allocate"
                        ? "border-[#171614] bg-[#171614] text-[#FCFBF8] dark:border-[#EDEBE6] dark:bg-[#EDEBE6] dark:text-[#121110]"
                        : "border-[#DBD8D0] bg-[#F4F3EF] text-[#171614] dark:border-[#2E2C29] dark:bg-[#121110] dark:text-[#EDEBE6]"
                    }`}
                  >
                    Allocate invoices
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedAction("record_payment_on_account")}
                    className={`rounded-[4px] border px-2 py-1.5 text-left font-medium ${
                      selectedAction === "record_payment_on_account"
                        ? "border-[#171614] bg-[#171614] text-[#FCFBF8] dark:border-[#EDEBE6] dark:bg-[#EDEBE6] dark:text-[#121110]"
                        : "border-[#DBD8D0] bg-[#F4F3EF] text-[#171614] dark:border-[#2E2C29] dark:bg-[#121110] dark:text-[#EDEBE6]"
                    }`}
                  >
                    On-account receipt
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedAction("link_existing_payment")}
                    className={`rounded-[4px] border px-2 py-1.5 text-left font-medium ${
                      selectedAction === "link_existing_payment"
                        ? "border-[#171614] bg-[#171614] text-[#FCFBF8] dark:border-[#EDEBE6] dark:bg-[#EDEBE6] dark:text-[#121110]"
                        : "border-[#DBD8D0] bg-[#F4F3EF] text-[#171614] dark:border-[#2E2C29] dark:bg-[#121110] dark:text-[#EDEBE6]"
                    }`}
                  >
                    Link existing payment
                  </button>
                </>
              ) : null}
              <button
                type="button"
                onClick={() => setSelectedAction("mark_ignored")}
                className={`rounded-[4px] border px-2 py-1.5 text-left font-medium ${
                  selectedAction === "mark_ignored"
                    ? "border-[#171614] bg-[#171614] text-[#FCFBF8] dark:border-[#EDEBE6] dark:bg-[#EDEBE6] dark:text-[#121110]"
                    : "border-[#DBD8D0] bg-[#F4F3EF] text-[#171614] dark:border-[#2E2C29] dark:bg-[#121110] dark:text-[#EDEBE6]"
                }`}
              >
                Mark ignored
              </button>
            </div>
          </div>

          {selectedAction === "record_payment_allocate" ||
          selectedAction === "record_payment_on_account" ? (
            <label className="block space-y-1 text-xs">
              <span className="text-[#66625B] dark:text-[#9C9890]">Customer</span>
              <select
                value={customerId}
                onChange={(e) => {
                  setCustomerId(e.target.value);
                  setAllocationDrafts([]);
                }}
                className="w-full rounded-[4px] border border-[#DBD8D0] bg-[#F4F3EF] px-2.5 py-1.5 text-xs text-[#171614] dark:border-[#2E2C29] dark:bg-[#121110] dark:text-[#EDEBE6]"
              >
                <option value="">Select customer...</option>
                {customers.map((c) => (
                  <option key={c.customerId} value={c.customerId}>
                    {c.name}
                    {c.externalRef ? ` (${c.externalRef})` : ""}
                  </option>
                ))}
              </select>
            </label>
          ) : null}

          {selectedAction === "record_payment_allocate" && customerId ? (
            <div className="space-y-2">
              <p className="font-mono text-[10px] uppercase tracking-wider text-[#66625B] dark:text-[#9C9890]">
                Open invoices eligible on/before {formatHumanDate(transaction.txnDate)}
              </p>
              {customerInvoices.length === 0 ? (
                <p className="text-xs text-[#66625B] dark:text-[#9C9890]">
                  No open invoices issued on or before this transaction date. Use On-account receipt
                  instead.
                </p>
              ) : (
                <div className="max-h-56 space-y-2 overflow-y-auto pr-1">
                  {customerInvoices.map((inv) => {
                    const draft = allocationDrafts.find((d) => d.invoiceId === inv.invoiceId);
                    const checked = Boolean(draft);
                    return (
                      <div
                        key={inv.invoiceId}
                        className="rounded-[4px] border border-[#DBD8D0] bg-[#F4F3EF] p-2.5 text-xs dark:border-[#2E2C29] dark:bg-[#121110]"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <label className="flex items-center gap-2 font-medium text-[#171614] dark:text-[#EDEBE6]">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleInvoiceSelection(inv)}
                              className="h-3.5 w-3.5"
                            />
                            <span className="font-mono">{inv.invoiceNumber}</span>
                          </label>
                          <span className="font-mono text-[11px] tabular-nums text-[#66625B] dark:text-[#9C9890]">
                            Bal: {formatInrFromPaise(inv.outstandingPaise)}
                          </span>
                        </div>
                        {checked && draft ? (
                          <div className="mt-2 flex items-center justify-between gap-2">
                            <span className="text-[11px] text-[#66625B] dark:text-[#9C9890]">
                              Allocate (INR)
                            </span>
                            <input
                              type="text"
                              inputMode="decimal"
                              value={draft.amountRupees}
                              onChange={(e) => {
                                const val = e.target.value;
                                setAllocationDrafts((prev) =>
                                  prev.map((d) =>
                                    d.invoiceId === inv.invoiceId ? { ...d, amountRupees: val } : d,
                                  ),
                                );
                              }}
                              aria-label={`Allocation amount for ${inv.invoiceNumber}`}
                              className="w-28 rounded-[4px] border border-[#DBD8D0] bg-[#FCFBF8] px-2 py-1 text-right font-mono text-xs tabular-nums dark:border-[#2E2C29] dark:bg-[#1A1918]"
                            />
                          </div>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              )}

              {allocationDrafts.length > 0 && !allocationValidation.valid ? (
                <p className="text-xs text-[#DC2626] dark:text-[#EF4444]">
                  {allocationValidation.error}
                </p>
              ) : null}
            </div>
          ) : null}

          {selectedAction === "link_existing_payment" ? (
            <label className="block space-y-1 text-xs">
              <span className="text-[#66625B] dark:text-[#9C9890]">
                Unlinked payments matching {formatInrFromPaise(transaction.amountPaise)}
              </span>
              <select
                value={existingPaymentId}
                onChange={(e) => setExistingPaymentId(e.target.value)}
                className="w-full rounded-[4px] border border-[#DBD8D0] bg-[#F4F3EF] px-2.5 py-1.5 text-xs text-[#171614] dark:border-[#2E2C29] dark:bg-[#121110] dark:text-[#EDEBE6]"
              >
                <option value="">Select existing payment...</option>
                {eligibleExistingPayments.map((pay) => {
                  const cust = customersById.get(pay.customerId);
                  return (
                    <option key={pay.paymentId} value={pay.paymentId}>
                      {cust?.name ?? "Customer"} · {formatHumanDate(pay.paymentDate)}
                      {pay.reference ? ` · ${pay.reference}` : ""}
                    </option>
                  );
                })}
              </select>
            </label>
          ) : null}

          {selectedAction === "mark_ignored" ? (
            <label className="flex items-start gap-2 rounded-[4px] border border-[#DBD8D0] bg-[#F4F3EF] p-2.5 text-xs dark:border-[#2E2C29] dark:bg-[#121110]">
              <input
                type="checkbox"
                checked={ignoreConfirmed}
                onChange={(e) => setIgnoreConfirmed(e.target.checked)}
                className="mt-0.5 h-3.5 w-3.5"
              />
              <span>
                Confirm marking this transaction as ignored. No payment or bill settlement will be
                recorded.
              </span>
            </label>
          ) : null}

          {/* Confirmation Summary */}
          <div className="rounded-[4px] border border-[#DBD8D0] bg-[#F4F3EF] p-3 text-xs dark:border-[#2E2C29] dark:bg-[#121110]">
            <p className="font-mono text-[10px] uppercase tracking-wider text-[#66625B] dark:text-[#9C9890]">
              Confirmation summary
            </p>
            {selectedAction === "record_payment_allocate" ? (
              <p className="mt-1 text-[#171614] dark:text-[#EDEBE6]">
                Record {formatInrFromPaise(transaction.amountPaise)} receipt for{" "}
                <strong>{customersById.get(customerId)?.name ?? "selected customer"}</strong>,
                allocating{" "}
                <strong className="font-mono">
                  {formatInrFromPaise(allocationValidation.totalAllocatedPaise)}
                </strong>{" "}
                across {allocationValidation.entries.length} invoice(s) (
                {formatInrFromPaise(allocationValidation.unallocatedPaise)} unallocated).
              </p>
            ) : selectedAction === "record_payment_on_account" ? (
              <p className="mt-1 text-[#171614] dark:text-[#EDEBE6]">
                Record {formatInrFromPaise(transaction.amountPaise)} on-account receipt for{" "}
                <strong>{customersById.get(customerId)?.name ?? "selected customer"}</strong> with
                server-side FIFO allocation.
              </p>
            ) : selectedAction === "link_existing_payment" ? (
              <p className="mt-1 text-[#171614] dark:text-[#EDEBE6]">
                Link this bank credit to existing payment{" "}
                <span className="font-mono">{existingPaymentId || "—"}</span> without creating a
                duplicate payment.
              </p>
            ) : (
              <p className="mt-1 text-[#171614] dark:text-[#EDEBE6]">
                Mark this transaction as ignored in the audit log.
              </p>
            )}
          </div>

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
            disabled={!canSubmit}
            onClick={() => void handleConfirm()}
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-[4px] bg-[#171614] px-3.5 py-2 text-xs font-medium text-[#FCFBF8] disabled:opacity-50 dark:bg-[#EDEBE6] dark:text-[#121110]"
          >
            {isSubmitting ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : null}
            <span>{isSubmitting ? "Confirming..." : "Confirm reconciliation"}</span>
          </button>
        </div>
      ) : !isFinalized ? (
        <p className="text-xs text-[#66625B] dark:text-[#9C9890]">
          Read-only view: owner or accounts role is required to confirm reconciliations.
        </p>
      ) : null}
    </aside>
  );
}
