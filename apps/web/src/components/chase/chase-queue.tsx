"use client";

import { useState } from "react";
import Link from "next/link";
import {
  generateChaseDraftAction,
  recordFollowUpAction,
  refreshChaseQueueAction,
  runChaseWhatIfAction,
} from "@/app/actions/chase";
import type { DraftChannel, DraftTone, GeneratedCollectionDraft } from "@/lib/chase/drafting";
import type { ChaseQueueItem, ChaseWhatIfResult, LoadChaseQueueOutcome } from "@/lib/chase/service";
import { formatHumanDate, formatInrFromPaise } from "@/lib/format";

interface ChaseQueueClientProps {
  readonly initialOutcome: LoadChaseQueueOutcome;
  readonly canWriteAccounting: boolean;
}

export function ChaseQueueClient({ initialOutcome, canWriteAccounting }: ChaseQueueClientProps) {
  const [outcome, setOutcome] = useState<LoadChaseQueueOutcome>(initialOutcome);
  const [successPct, setSuccessPct] = useState<number>(
    initialOutcome.status === "ready"
      ? Math.round(initialOutcome.queue.chaseSuccessProbability * 100)
      : 50,
  );
  const [paymentDays, setPaymentDays] = useState<number>(
    initialOutcome.status === "ready" ? initialOutcome.queue.chasePaymentDays : 7,
  );
  const [isRefreshing, setIsRefreshing] = useState(false);

  const [selectedInvoiceId, setSelectedInvoiceId] = useState<string | null>(
    initialOutcome.status === "ready" ? (initialOutcome.queue.items[0]?.invoiceId ?? null) : null,
  );
  const [whatIfResult, setWhatIfResult] = useState<ChaseWhatIfResult | null>(null);
  const [whatIfBusyId, setWhatIfBusyId] = useState<string | null>(null);
  const [whatIfError, setWhatIfError] = useState<string | null>(null);

  const [activeFollowUpId, setActiveFollowUpId] = useState<string | null>(null);
  const [channel, setChannel] = useState<DraftChannel | "other">("phone");
  const [followOutcome, setFollowOutcome] = useState<
    "sent" | "reached" | "no_response" | "disputed" | "promised"
  >("reached");
  const [notes, setNotes] = useState("");
  const [promisedDate, setPromisedDate] = useState("");
  const [promisedAmountInr, setPromisedAmountInr] = useState("");
  const [followError, setFollowError] = useState<string | null>(null);
  const [followSuccess, setFollowSuccess] = useState<string | null>(null);
  const [isSavingFollowUp, setIsSavingFollowUp] = useState(false);

  const [activeDraftInvoiceId, setActiveDraftInvoiceId] = useState<string | null>(null);
  const [draftChannel, setDraftChannel] = useState<DraftChannel>("email");
  const [draftTone, setDraftTone] = useState<DraftTone>("professional");
  const [generatedDraft, setGeneratedDraft] = useState<GeneratedCollectionDraft | null>(null);
  const [editedSubject, setEditedSubject] = useState("");
  const [editedBody, setEditedBody] = useState("");
  const [draftBusy, setDraftBusy] = useState(false);
  const [draftError, setDraftError] = useState<string | null>(null);
  const [copiedDraft, setCopiedDraft] = useState(false);

  async function handleRecalculate(e?: React.FormEvent) {
    if (e) e.preventDefault();
    setIsRefreshing(true);
    setWhatIfError(null);
    const next = await refreshChaseQueueAction({
      chaseSuccessProbability: Math.min(1, Math.max(0, successPct / 100)),
      chasePaymentDays: Math.min(84, Math.max(1, Math.round(paymentDays))),
    });
    setOutcome(next);
    if (next.status === "ready" && next.queue.items.length > 0) {
      setSelectedInvoiceId((prev) =>
        next.queue.items.some((i) => i.invoiceId === prev)
          ? prev
          : (next.queue.items[0]?.invoiceId ?? null),
      );
    }
    setIsRefreshing(false);
  }

  async function handleWhatIf(invoiceId: string) {
    setSelectedInvoiceId(invoiceId);
    setWhatIfBusyId(invoiceId);
    setWhatIfError(null);
    const res = await runChaseWhatIfAction({
      invoiceId,
      chaseSuccessProbability: Math.min(1, Math.max(0, successPct / 100)),
      chasePaymentDays: Math.min(84, Math.max(1, Math.round(paymentDays))),
    });
    setWhatIfBusyId(null);
    if (!res.ok) {
      setWhatIfError(res.error);
      return;
    }
    setWhatIfResult(res.result);
  }

  async function handleSubmitFollowUp(e: React.FormEvent, invoiceId: string) {
    e.preventDefault();
    setFollowError(null);
    setFollowSuccess(null);
    setIsSavingFollowUp(true);

    const res = await recordFollowUpAction({
      invoiceId,
      channel,
      outcome: followOutcome,
      notes: notes || undefined,
      promisedDate: followOutcome === "promised" ? promisedDate : undefined,
      promisedAmountInr: followOutcome === "promised" ? promisedAmountInr : undefined,
    });

    setIsSavingFollowUp(false);
    if (!res.ok) {
      setFollowError(res.error);
      return;
    }

    setNotes("");
    setPromisedDate("");
    setPromisedAmountInr("");
    setActiveFollowUpId(null);
    setFollowSuccess("Follow-up recorded in ledger.");
    await handleRecalculate();
  }

  async function handleGenerateDraft(invoiceId: string) {
    setDraftBusy(true);
    setDraftError(null);
    setCopiedDraft(false);

    const res = await generateChaseDraftAction({
      invoiceId,
      channel: draftChannel,
      tone: draftTone,
    });

    setDraftBusy(false);
    if (!res.ok) {
      setDraftError(res.error);
      return;
    }

    setGeneratedDraft(res.draft);
    setEditedSubject(res.draft.subject ?? "");
    setEditedBody(res.draft.body);
  }

  async function handleCopyDraft() {
    const textToCopy =
      generatedDraft?.channel === "email" && editedSubject.trim()
        ? `Subject: ${editedSubject.trim()}\n\n${editedBody}`
        : editedBody;
    try {
      await navigator.clipboard.writeText(textToCopy);
      setCopiedDraft(true);
    } catch {
      setDraftError("Clipboard copy failed. Please select and copy the text manually.");
    }
  }

  function handleDismissDraft() {
    setActiveDraftInvoiceId(null);
    setGeneratedDraft(null);
    setEditedSubject("");
    setEditedBody("");
    setDraftError(null);
    setCopiedDraft(false);
  }

  if (outcome.status !== "ready") {
    return (
      <section className="rounded-[4px] border border-[#B3261E]/40 bg-[#FFFCF5] p-6 dark:border-[#EF6A54]/40 dark:bg-[#1E1A15]">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-base font-semibold text-[#B3261E] dark:text-[#EF6A54]">
              {outcome.status === "stale_data" ? "Data updated" : "Chase Queue unavailable"}
            </h1>
            <p className="mt-1 text-sm text-[#6B6155] dark:text-[#A89E8C]">{outcome.message}</p>
          </div>
          <button
            type="button"
            disabled={isRefreshing}
            onClick={() => handleRecalculate()}
            className="rounded-[4px] bg-[#8A5A00] px-4 py-2 text-sm font-medium text-[#FFFCF5] hover:opacity-90 disabled:opacity-50 dark:bg-[#E8A317] dark:text-[#14110E]"
          >
            {isRefreshing ? "Refreshing..." : "Retry"}
          </button>
        </div>
      </section>
    );
  }

  const { queue } = outcome;
  const positiveItems = queue.items.filter((i) => i.marginalShortfallReductionPaise > 0);
  const zeroBenefitItems = queue.items.filter((i) => i.marginalShortfallReductionPaise <= 0);
  const selectedItem =
    queue.items.find((i) => i.invoiceId === selectedInvoiceId) ?? queue.items[0] ?? null;

  const overdueTotalPaise = queue.items
    .filter((i) => i.daysOverdue > 0)
    .reduce((sum, i) => sum + i.outstandingPaise, 0);
  const totalShortfallReductionPaise = positiveItems.reduce(
    (sum, i) => sum + i.marginalShortfallReductionPaise,
    0,
  );

  const topPositive = positiveItems[0];
  const headline = topPositive
    ? `Chase ${topPositive.customerName} first: ${formatInrFromPaise(topPositive.outstandingPaise)}, ${topPositive.daysOverdue > 0 ? `${topPositive.daysOverdue} days overdue` : `due ${formatHumanDate(topPositive.dueDate)}`}.`
    : queue.items.length > 0
      ? "No shortfall expected. These invoices would add the most cash."
      : "No open invoices to chase.";

  const renderInvoiceCard = (item: ChaseQueueItem, isPositive: boolean) => {
    const isSelected = selectedItem?.invoiceId === item.invoiceId;
    return (
      <article
        key={item.invoiceId}
        className={`rounded-[4px] border border-l-2 bg-[#FFFCF5] p-5 transition-colors dark:bg-[#1E1A15] ${
          isPositive
            ? "border-[#DDD3BF] border-l-[#8A5A00] dark:border-[#362F26] dark:border-l-[#E8A317]"
            : "border-[#DDD3BF] border-l-[#DDD3BF] dark:border-[#362F26] dark:border-l-[#362F26]"
        } ${isSelected ? "ring-1 ring-[#8A5A00] dark:ring-[#E8A317]" : ""}`}
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-xs font-semibold text-[#8A5A00] dark:text-[#E8A317]">
                #{item.rank}
              </span>
              <h3 className="break-words font-display text-base font-semibold text-[#1E1A16] dark:text-[#F1E9D8]">
                {item.customerName}
              </h3>
              <span className="font-mono text-xs text-[#6B6155] dark:text-[#A89E8C]">
                {item.invoiceNumber}
              </span>
              {item.daysOverdue > 0 ? (
                <span className="rounded-[2px] border border-[#B3261E]/50 px-1.5 py-0.5 font-mono text-[10px] font-medium uppercase text-[#B3261E] dark:border-[#EF6A54]/50 dark:text-[#EF6A54]">
                  OVERDUE · {item.daysOverdue}D
                </span>
              ) : (
                <span className="rounded-[2px] border border-[#DDD3BF] px-1.5 py-0.5 font-mono text-[10px] uppercase text-[#6B6155] dark:border-[#362F26] dark:text-[#A89E8C]">
                  DUE IN {item.daysUntilDue}D
                </span>
              )}
              {item.latestPromise ? (
                <span className="rounded-[2px] border border-[#2F6B45]/50 px-1.5 py-0.5 font-mono text-[10px] font-medium uppercase text-[#2F6B45] dark:border-[#8DBB76]/50 dark:text-[#8DBB76]">
                  PROMISED
                </span>
              ) : null}
              {item.hasSufficientHistory && item.estimatedMedianDaysFromAsOf === null ? (
                <span className="rounded-[2px] border border-[#DDD3BF] px-1.5 py-0.5 font-mono text-[10px] text-[#6B6155] dark:border-[#362F26] dark:text-[#A89E8C]">
                  Not expected in 8 weeks
                </span>
              ) : null}
            </div>

            <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 text-xs text-[#6B6155] dark:text-[#A89E8C]">
              <span>Due {formatHumanDate(item.dueDate)}</span>
              <span>
                Amount:{" "}
                <span className="font-mono font-semibold tabular-nums text-[#1E1A16] dark:text-[#F1E9D8]">
                  {formatInrFromPaise(item.outstandingPaise)}
                </span>
              </span>
              <span>
                Effect:{" "}
                <span
                  className={`font-mono font-semibold tabular-nums ${
                    isPositive
                      ? "text-[#2F6B45] dark:text-[#8DBB76]"
                      : "text-[#6B6155] dark:text-[#A89E8C]"
                  }`}
                >
                  {isPositive
                    ? `-${formatInrFromPaise(item.marginalShortfallReductionPaise)}`
                    : "₹0"}
                </span>
              </span>
              <span>
                {item.hasSufficientHistory
                  ? item.estimatedMedianDaysFromAsOf !== null
                    ? `Est. median ~${item.estimatedMedianDaysFromAsOf}d (${item.customerPaidInvoiceCount} paid)`
                    : `${item.customerPaidInvoiceCount} paid`
                  : `Low history (${item.customerPaidInvoiceCount} paid)`}
              </span>
            </div>

            <p className="text-xs text-[#6B6155] dark:text-[#A89E8C]">{item.priorityReason}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setSelectedInvoiceId(item.invoiceId)}
              className="rounded-[4px] border border-[#DDD3BF] px-2.5 py-1.5 text-xs font-medium text-[#1E1A16] hover:bg-[#F7F2E7] dark:border-[#362F26] dark:text-[#F1E9D8] dark:hover:bg-[#14110E]"
            >
              Details
            </button>
            <button
              type="button"
              disabled={whatIfBusyId === item.invoiceId}
              onClick={() => handleWhatIf(item.invoiceId)}
              className="rounded-[4px] border border-[#DDD3BF] px-2.5 py-1.5 text-xs font-medium text-[#1E1A16] hover:bg-[#F7F2E7] disabled:opacity-50 dark:border-[#362F26] dark:text-[#F1E9D8] dark:hover:bg-[#14110E]"
            >
              {whatIfBusyId === item.invoiceId ? "Running..." : "What-If"}
            </button>
            {canWriteAccounting ? (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedInvoiceId(item.invoiceId);
                    if (activeDraftInvoiceId === item.invoiceId) {
                      handleDismissDraft();
                    } else {
                      setActiveDraftInvoiceId(item.invoiceId);
                      setGeneratedDraft(null);
                      setDraftError(null);
                      setCopiedDraft(false);
                    }
                  }}
                  className="rounded-[4px] border border-[#DDD3BF] px-2.5 py-1.5 text-xs font-medium text-[#1E1A16] hover:bg-[#F7F2E7] dark:border-[#362F26] dark:text-[#F1E9D8] dark:hover:bg-[#14110E]"
                >
                  Draft
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedInvoiceId(item.invoiceId);
                    setFollowError(null);
                    setActiveFollowUpId(
                      activeFollowUpId === item.invoiceId ? null : item.invoiceId,
                    );
                  }}
                  className="rounded-[4px] bg-[#8A5A00] px-2.5 py-1.5 text-xs font-medium text-[#FFFCF5] hover:opacity-90 dark:bg-[#E8A317] dark:text-[#14110E]"
                >
                  Log Follow-up
                </button>
              </>
            ) : null}
          </div>
        </div>

        {canWriteAccounting && activeDraftInvoiceId === item.invoiceId ? (
          <div className="mt-4 space-y-3 rounded-[4px] border border-[#8A5A00]/40 bg-[#F7F2E7] p-4 dark:border-[#E8A317]/40 dark:bg-[#14110E]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="rounded-[2px] border border-[#8A5A00]/50 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase text-[#8A5A00] dark:border-[#E8A317]/50 dark:text-[#E8A317]">
                DRAFT — MANDATORY HUMAN REVIEW (Never sent automatically)
              </span>
              <button
                type="button"
                onClick={handleDismissDraft}
                className="text-xs font-medium text-[#6B6155] hover:text-[#1E1A16] dark:text-[#A89E8C] dark:hover:text-[#F1E9D8]"
              >
                Dismiss
              </button>
            </div>

            <div className="flex flex-wrap items-end gap-3">
              <div>
                <label className="block text-xs font-medium text-[#6B6155] dark:text-[#A89E8C]">
                  Channel
                </label>
                <select
                  value={draftChannel}
                  disabled={draftBusy}
                  onChange={(e) => setDraftChannel(e.target.value as DraftChannel)}
                  className="mt-1 rounded-[4px] border border-[#DDD3BF] bg-[#FFFCF5] px-2.5 py-1.5 text-xs dark:border-[#362F26] dark:bg-[#1E1A15] dark:text-[#F1E9D8]"
                >
                  <option value="email">Email</option>
                  <option value="whatsapp">WhatsApp</option>
                  <option value="phone">Phone follow-up script</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#6B6155] dark:text-[#A89E8C]">
                  Tone
                </label>
                <select
                  value={draftTone}
                  disabled={draftBusy}
                  onChange={(e) => setDraftTone(e.target.value as DraftTone)}
                  className="mt-1 rounded-[4px] border border-[#DDD3BF] bg-[#FFFCF5] px-2.5 py-1.5 text-xs dark:border-[#362F26] dark:bg-[#1E1A15] dark:text-[#F1E9D8]"
                >
                  <option value="professional">Professional</option>
                  <option value="friendly">Friendly</option>
                  <option value="firm">Firm</option>
                </select>
              </div>
              <button
                type="button"
                disabled={draftBusy}
                onClick={() => handleGenerateDraft(item.invoiceId)}
                className="rounded-[4px] bg-[#1E1A16] px-3 py-1.5 text-xs font-medium text-[#FFFCF5] hover:opacity-90 disabled:opacity-50 dark:bg-[#E8A317] dark:text-[#14110E]"
              >
                {draftBusy ? "Generating..." : "Generate Draft"}
              </button>
            </div>

            {draftError ? (
              <p className="text-xs text-[#B3261E] dark:text-[#EF6A54]">{draftError}</p>
            ) : null}

            {generatedDraft ? (
              <div className="space-y-2">
                {generatedDraft.fallbackReason ? (
                  <p className="text-xs text-[#8A5A00] dark:text-[#E8A317]">
                    {generatedDraft.fallbackReason}
                  </p>
                ) : null}

                {generatedDraft.channel === "email" ? (
                  <div>
                    <label className="block text-xs font-medium text-[#6B6155] dark:text-[#A89E8C]">
                      Subject (editable draft)
                    </label>
                    <input
                      type="text"
                      value={editedSubject}
                      onChange={(e) => {
                        setEditedSubject(e.target.value);
                        setCopiedDraft(false);
                      }}
                      className="mt-1 w-full rounded-[4px] border border-[#DDD3BF] bg-[#FFFCF5] px-2.5 py-1.5 text-xs text-[#1E1A16] dark:border-[#362F26] dark:bg-[#1E1A15] dark:text-[#F1E9D8]"
                    />
                  </div>
                ) : null}

                <div>
                  <label className="block text-xs font-medium text-[#6B6155] dark:text-[#A89E8C]">
                    Message Draft (review and edit before copying)
                  </label>
                  <textarea
                    rows={6}
                    value={editedBody}
                    onChange={(e) => {
                      setEditedBody(e.target.value);
                      setCopiedDraft(false);
                    }}
                    className="mt-1 w-full rounded-[4px] border border-[#DDD3BF] bg-[#FFFCF5] px-2.5 py-1.5 text-xs text-[#1E1A16] dark:border-[#362F26] dark:bg-[#1E1A15] dark:text-[#F1E9D8]"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={handleCopyDraft}
                    className="rounded-[4px] bg-[#2F6B45] px-3 py-1.5 text-xs font-medium text-[#FFFCF5] hover:opacity-90 dark:bg-[#8DBB76] dark:text-[#14110E]"
                  >
                    {copiedDraft ? "Copied to clipboard" : "Copy Draft"}
                  </button>
                  <span className="font-mono text-xs text-[#6B6155] dark:text-[#A89E8C]">
                    Source:{" "}
                    {generatedDraft.usedFallback ? "Deterministic template" : generatedDraft.model}
                  </span>
                </div>
              </div>
            ) : null}
          </div>
        ) : null}

        {canWriteAccounting && activeFollowUpId === item.invoiceId ? (
          <form
            onSubmit={(e) => handleSubmitFollowUp(e, item.invoiceId)}
            className="mt-4 space-y-3 rounded-[4px] border border-[#DDD3BF] bg-[#F7F2E7] p-4 dark:border-[#362F26] dark:bg-[#14110E]"
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium text-[#6B6155] dark:text-[#A89E8C]">
                  Channel
                </label>
                <select
                  value={channel}
                  onChange={(e) =>
                    setChannel(e.target.value as "email" | "phone" | "whatsapp" | "other")
                  }
                  className="mt-1 w-full rounded-[4px] border border-[#DDD3BF] bg-[#FFFCF5] px-2.5 py-1.5 text-xs dark:border-[#362F26] dark:bg-[#1E1A15] dark:text-[#F1E9D8]"
                >
                  <option value="phone">Phone</option>
                  <option value="email">Email</option>
                  <option value="whatsapp">WhatsApp</option>
                  <option value="other">Other</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#6B6155] dark:text-[#A89E8C]">
                  Outcome
                </label>
                <select
                  value={followOutcome}
                  onChange={(e) =>
                    setFollowOutcome(
                      e.target.value as
                        "sent" | "reached" | "no_response" | "disputed" | "promised",
                    )
                  }
                  className="mt-1 w-full rounded-[4px] border border-[#DDD3BF] bg-[#FFFCF5] px-2.5 py-1.5 text-xs dark:border-[#362F26] dark:bg-[#1E1A15] dark:text-[#F1E9D8]"
                >
                  <option value="reached">Reached</option>
                  <option value="sent">Sent</option>
                  <option value="no_response">No response</option>
                  <option value="disputed">Disputed</option>
                  <option value="promised">Promised to pay</option>
                </select>
              </div>
            </div>

            {followOutcome === "promised" ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-[#6B6155] dark:text-[#A89E8C]">
                    Promised date
                  </label>
                  <input
                    type="date"
                    required
                    value={promisedDate}
                    onChange={(e) => setPromisedDate(e.target.value)}
                    className="mt-1 w-full rounded-[4px] border border-[#DDD3BF] bg-[#FFFCF5] px-2.5 py-1.5 text-xs dark:border-[#362F26] dark:bg-[#1E1A15] dark:text-[#F1E9D8]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#6B6155] dark:text-[#A89E8C]">
                    Promised amount (INR)
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. 50000"
                    value={promisedAmountInr}
                    onChange={(e) => setPromisedAmountInr(e.target.value)}
                    className="mt-1 w-full rounded-[4px] border border-[#DDD3BF] bg-[#FFFCF5] px-2.5 py-1.5 text-xs dark:border-[#362F26] dark:bg-[#1E1A15] dark:text-[#F1E9D8]"
                  />
                </div>
              </div>
            ) : null}

            <div>
              <label className="block text-xs font-medium text-[#6B6155] dark:text-[#A89E8C]">
                Notes (optional)
              </label>
              <textarea
                rows={2}
                maxLength={1000}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="mt-1 w-full rounded-[4px] border border-[#DDD3BF] bg-[#FFFCF5] px-2.5 py-1.5 text-xs dark:border-[#362F26] dark:bg-[#1E1A15] dark:text-[#F1E9D8]"
              />
            </div>

            {followError ? (
              <p className="text-xs text-[#B3261E] dark:text-[#EF6A54]">{followError}</p>
            ) : null}

            <div className="flex items-center gap-2">
              <button
                type="submit"
                disabled={isSavingFollowUp}
                className="rounded-[4px] bg-[#2F6B45] px-3 py-1.5 text-xs font-medium text-[#FFFCF5] hover:opacity-90 disabled:opacity-50 dark:bg-[#8DBB76] dark:text-[#14110E]"
              >
                {isSavingFollowUp ? "Saving..." : "Save Follow-up"}
              </button>
              <button
                type="button"
                onClick={() => setActiveFollowUpId(null)}
                className="rounded-[4px] border border-[#DDD3BF] px-3 py-1.5 text-xs font-medium text-[#1E1A16] dark:border-[#362F26] dark:text-[#F1E9D8]"
              >
                Cancel
              </button>
            </div>
          </form>
        ) : null}
      </article>
    );
  };

  return (
    <div className="space-y-6">
      <section className="space-y-1 border-b border-[#DDD3BF] pb-5 dark:border-[#362F26]">
        <p className="font-mono text-xs uppercase tracking-wider text-[#8A5A00] dark:text-[#E8A317]">
          Chase Queue · {formatHumanDate(queue.asOfDate)}
        </p>
        <h1 className="font-display text-2xl font-semibold tracking-tight text-[#1E1A16] sm:text-3xl dark:text-[#F1E9D8]">
          {headline}
        </h1>
      </section>

      {!canWriteAccounting ? (
        <div className="rounded-[4px] border border-[#8A5A00]/40 bg-[#FFFCF5] p-4 text-sm text-[#1E1A16] dark:border-[#E8A317]/40 dark:bg-[#1E1A15] dark:text-[#F1E9D8]">
          Read-only <span className="font-medium">viewer</span> mode: you can inspect rankings and
          run what-if scenarios, but drafting messages or recording follow-ups requires{" "}
          <span className="font-medium">owner</span> or{" "}
          <span className="font-medium">accounts</span> access.
        </div>
      ) : null}

      {/* Slim summary strip per brief */}
      <section className="flex flex-wrap items-center justify-between gap-4 rounded-[4px] border border-[#DDD3BF] bg-[#FFFCF5] px-5 py-3 text-xs dark:border-[#362F26] dark:bg-[#1E1A15]">
        <div className="flex flex-wrap items-center gap-6">
          <div>
            <span className="text-[#6B6155] dark:text-[#A89E8C]">Overdue total: </span>
            <span className="font-mono font-semibold tabular-nums text-[#B3261E] dark:text-[#EF6A54]">
              {formatInrFromPaise(overdueTotalPaise)}
            </span>
          </div>
          <div>
            <span className="text-[#6B6155] dark:text-[#A89E8C]">
              Expected shortfall reduction:{" "}
            </span>
            <span className="font-mono font-semibold tabular-nums text-[#2F6B45] dark:text-[#8DBB76]">
              {formatInrFromPaise(totalShortfallReductionPaise)}
            </span>
          </div>
          <div>
            <span className="text-[#6B6155] dark:text-[#A89E8C]">History available: </span>
            <span className="font-mono font-semibold text-[#1E1A16] dark:text-[#F1E9D8]">
              {queue.businessPaidInvoiceCount} paid invoice(s)
            </span>
          </div>
        </div>
      </section>

      {/* Sentence-style assumptions with interactive controls */}
      <form
        onSubmit={handleRecalculate}
        className="flex flex-wrap items-center justify-between gap-4 rounded-[4px] border border-[#DDD3BF] bg-[#FFFCF5] p-4 dark:border-[#362F26] dark:bg-[#1E1A15]"
      >
        <div className="flex flex-wrap items-center gap-2 text-sm text-[#1E1A16] dark:text-[#F1E9D8]">
          <span>If chased,</span>
          <input
            id="chase-prob"
            aria-label="Chase success percentage"
            type="number"
            min={0}
            max={100}
            value={successPct}
            disabled={isRefreshing}
            onChange={(e) => setSuccessPct(Number(e.target.value))}
            className="w-16 rounded-[4px] border border-[#DDD3BF] bg-[#F7F2E7] px-2 py-1 text-center font-mono text-sm dark:border-[#362F26] dark:bg-[#14110E]"
          />
          <span>% chance of payment within</span>
          <input
            id="chase-days"
            aria-label="Chase acceleration days"
            type="number"
            min={1}
            max={84}
            value={paymentDays}
            disabled={isRefreshing}
            onChange={(e) => setPaymentDays(Number(e.target.value))}
            className="w-16 rounded-[4px] border border-[#DDD3BF] bg-[#F7F2E7] px-2 py-1 text-center font-mono text-sm dark:border-[#362F26] dark:bg-[#14110E]"
          />
          <span>days.</span>
        </div>
        <button
          type="submit"
          disabled={isRefreshing}
          className="rounded-[4px] bg-[#1E1A16] px-4 py-1.5 text-xs font-medium text-[#FFFCF5] hover:opacity-90 disabled:opacity-50 dark:bg-[#E8A317] dark:text-[#14110E]"
        >
          {isRefreshing ? "Recalculating..." : "Update"}
        </button>
      </form>

      {!queue.hasSufficientBusinessHistory ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[4px] border border-[#8A5A00]/40 bg-[#FFFCF5] p-4 text-xs text-[#1E1A16] dark:border-[#E8A317]/40 dark:bg-[#1E1A15] dark:text-[#F1E9D8]">
          <span>Not enough payment history yet. Import past receipts to improve this.</span>
          <Link
            href="/imports"
            className="rounded-[4px] bg-[#8A5A00] px-3 py-1.5 font-semibold text-[#FFFCF5] hover:opacity-90 dark:bg-[#E8A317] dark:text-[#14110E]"
          >
            Import Receipts
          </Link>
        </div>
      ) : null}

      {followSuccess ? (
        <div className="rounded-[4px] border border-[#2F6B45]/40 bg-[#FFFCF5] px-4 py-3 text-sm text-[#2F6B45] dark:border-[#8DBB76]/40 dark:bg-[#1E1A15] dark:text-[#8DBB76]">
          {followSuccess}
        </div>
      ) : null}

      {whatIfError ? (
        <div className="rounded-[4px] border border-[#B3261E]/40 bg-[#FFFCF5] px-4 py-3 text-sm text-[#B3261E] dark:border-[#EF6A54]/40 dark:bg-[#1E1A15] dark:text-[#EF6A54]">
          {whatIfError}
        </div>
      ) : null}

      {queue.items.length === 0 ? (
        <section className="rounded-[4px] border border-[#DDD3BF] bg-[#FFFCF5] p-8 text-center dark:border-[#362F26] dark:bg-[#1E1A15]">
          <h2 className="font-display text-base font-semibold text-[#1E1A16] dark:text-[#F1E9D8]">
            No open invoices to chase
          </h2>
          <p className="mt-1 text-sm text-[#6B6155] dark:text-[#A89E8C]">
            Import open customer invoices to generate a collection queue.
          </p>
          <Link
            href="/imports"
            className="mt-4 inline-block rounded-[4px] bg-[#8A5A00] px-4 py-2 text-sm font-medium text-[#FFFCF5] hover:opacity-90 dark:bg-[#E8A317] dark:text-[#14110E]"
          >
            Go to Imports
          </Link>
        </section>
      ) : (
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="space-y-6 lg:col-span-2">
            {positiveItems.length > 0 ? (
              <section className="space-y-3">
                <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-[#8A5A00] dark:text-[#E8A317]">
                  Priority Actions (Reduces Expected Shortfall)
                </h2>
                {positiveItems.map((item) => renderInvoiceCard(item, true))}
              </section>
            ) : null}

            {zeroBenefitItems.length > 0 ? (
              <section className="space-y-3">
                <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-[#6B6155] dark:text-[#A89E8C]">
                  Other Open Invoices (₹0 Projected Shortfall Reduction)
                </h2>
                {zeroBenefitItems.map((item) => renderInvoiceCard(item, false))}
              </section>
            ) : null}
          </div>

          <aside className="space-y-4">
            <div className="sticky top-20 rounded-[4px] border border-[#DDD3BF] bg-[#FFFCF5] p-5 dark:border-[#362F26] dark:bg-[#1E1A15]">
              <h2 className="font-display text-sm font-semibold text-[#1E1A16] dark:text-[#F1E9D8]">
                Invoice Detail &amp; What-If
              </h2>
              {selectedItem ? (
                <div className="mt-3 space-y-3 text-xs">
                  <div>
                    <p className="font-semibold text-[#1E1A16] dark:text-[#F1E9D8]">
                      {selectedItem.customerName}
                    </p>
                    <p className="font-mono text-[#6B6155] dark:text-[#A89E8C]">
                      {selectedItem.invoiceNumber} ·{" "}
                      {formatInrFromPaise(selectedItem.outstandingPaise)}
                    </p>
                  </div>

                  <div className="rounded-[4px] border border-[#DDD3BF] bg-[#F7F2E7] p-3 dark:border-[#362F26] dark:bg-[#14110E]">
                    <p className="font-semibold text-[#1E1A16] dark:text-[#F1E9D8]">
                      Follow-up &amp; Promise History
                    </p>
                    <p className="mt-1 text-[#6B6155] dark:text-[#A89E8C]">
                      {selectedItem.latestFollowUp
                        ? `Last contact: ${selectedItem.latestFollowUp.channel} (${selectedItem.latestFollowUp.outcome})`
                        : "No follow-ups recorded yet."}
                    </p>
                    <p className="mt-1 text-[#6B6155] dark:text-[#A89E8C]">
                      {selectedItem.latestPromise
                        ? `Promise: ${formatInrFromPaise(selectedItem.latestPromise.promisedAmountPaise)} by ${formatHumanDate(selectedItem.latestPromise.promisedDate)} (${selectedItem.latestPromise.status})`
                        : "No active payment promise."}
                    </p>
                  </div>

                  {whatIfResult && whatIfResult.invoiceId === selectedItem.invoiceId ? (
                    <div
                      aria-live="polite"
                      className="rounded-[4px] border border-[#2F6B45]/40 bg-[#F7F2E7] p-3 dark:border-[#8DBB76]/40 dark:bg-[#14110E]"
                    >
                      <p className="font-semibold text-[#2F6B45] dark:text-[#8DBB76]">
                        Before vs. After What-If
                      </p>
                      <p className="mt-1 font-mono text-[#1E1A16] dark:text-[#F1E9D8]">
                        Baseline: {formatInrFromPaise(whatIfResult.baselineExpectedShortfallPaise)}{" "}
                        → Chased: {formatInrFromPaise(whatIfResult.chasedExpectedShortfallPaise)}
                      </p>
                      <p className="mt-1 font-mono font-semibold text-[#2F6B45] dark:text-[#8DBB76]">
                        Shortfall reduction: -
                        {formatInrFromPaise(whatIfResult.shortfallReductionPaise)}
                      </p>
                    </div>
                  ) : (
                    <p className="text-[#6B6155] dark:text-[#A89E8C]">
                      Click &ldquo;What-If&rdquo; on any invoice to compare baseline vs. chased
                      expected shortfall without modifying ledger records.
                    </p>
                  )}
                </div>
              ) : null}
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}
