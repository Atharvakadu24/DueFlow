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

interface ChaseQueueClientProps {
  readonly initialOutcome: LoadChaseQueueOutcome;
  readonly canWriteAccounting: boolean;
}

function formatInr(paise: number): string {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(paise / 100);
}

function formatHumanDate(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  if (!y || !m || !d) return iso;
  return new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(y, m - 1, d)));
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
      <section className="rounded-xl border border-amber-200 bg-amber-50 p-6 dark:border-amber-900/60 dark:bg-amber-950/30">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-base font-semibold text-amber-900 dark:text-amber-200">
              {outcome.status === "stale_data" ? "Data updated" : "Chase Queue unavailable"}
            </h1>
            <p className="mt-1 text-sm text-amber-800 dark:text-amber-300">{outcome.message}</p>
          </div>
          <button
            type="button"
            disabled={isRefreshing}
            onClick={() => handleRecalculate()}
            className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-[#2DD4BF] dark:text-[#070B14]"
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

  const renderInvoiceCard = (item: ChaseQueueItem, isPositive: boolean) => {
    const isSelected = selectedItem?.invoiceId === item.invoiceId;
    return (
      <article
        key={item.invoiceId}
        className={`rounded-xl border p-5 shadow-xs transition-colors ${
          isSelected
            ? "border-teal-500 bg-white dark:border-[#2DD4BF] dark:bg-[#0E1524]"
            : "border-slate-200 bg-white dark:border-slate-800 dark:bg-[#0E1524]"
        }`}
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`rounded-md px-2 py-0.5 text-xs font-semibold ${
                  isPositive
                    ? "bg-slate-900 text-white dark:bg-[#2DD4BF] dark:text-[#070B14]"
                    : "bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-[#8B98AE]"
                }`}
              >
                #{item.rank}
              </span>
              <h3 className="break-words text-base font-semibold text-slate-900 dark:text-[#E8EEF7]">
                {item.customerName}
              </h3>
              <span className="font-mono text-xs text-slate-500 dark:text-[#8B98AE]">
                {item.invoiceNumber}
              </span>
              {item.daysOverdue > 0 ? (
                <span className="rounded-full bg-red-50 px-2 py-0.5 text-xs font-medium text-red-700 dark:bg-red-950/60 dark:text-[#F87171]">
                  {item.daysOverdue}d overdue
                </span>
              ) : (
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700 dark:bg-slate-800 dark:text-[#8B98AE]">
                  Due in {item.daysUntilDue}d
                </span>
              )}
            </div>

            <p className="text-xs text-slate-600 dark:text-[#8B98AE]">
              Due {formatHumanDate(item.dueDate)} · Outstanding:{" "}
              <span className="font-semibold text-slate-900 dark:text-[#E8EEF7]">
                {formatInr(item.outstandingPaise)}
              </span>{" "}
              · Expected effect:{" "}
              <span
                className={`font-semibold ${
                  isPositive
                    ? "text-teal-700 dark:text-[#2DD4BF]"
                    : "text-slate-500 dark:text-[#8B98AE]"
                }`}
              >
                {isPositive ? `-${formatInr(item.marginalShortfallReductionPaise)}` : "₹0"}
              </span>
            </p>

            <p className="text-xs text-slate-600 dark:text-[#8B98AE]">
              Confidence:{" "}
              {item.hasSufficientHistory ? (
                item.estimatedMedianDaysFromAsOf !== null ? (
                  <span>
                    Estimated median ~{item.estimatedMedianDaysFromAsOf}d (
                    {item.customerPaidInvoiceCount} customer paid)
                  </span>
                ) : (
                  <span>Beyond supported survival horizon</span>
                )
              ) : (
                <span className="font-medium text-amber-700 dark:text-amber-300">
                  Low payment history ({item.customerPaidInvoiceCount} paid)
                </span>
              )}
            </p>

            <p className="text-xs text-slate-700 dark:text-[#8B98AE]">{item.priorityReason}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setSelectedInvoiceId(item.invoiceId)}
              className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-[#E8EEF7] dark:hover:bg-slate-800"
            >
              Details
            </button>
            <button
              type="button"
              disabled={whatIfBusyId === item.invoiceId}
              onClick={() => handleWhatIf(item.invoiceId)}
              className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:text-[#E8EEF7] dark:hover:bg-slate-800"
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
                  className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-[#E8EEF7] dark:hover:bg-slate-800"
                >
                  Draft Message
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
                  className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 dark:bg-[#2DD4BF] dark:text-[#070B14]"
                >
                  Log Follow-up
                </button>
              </>
            ) : null}
          </div>
        </div>

        {canWriteAccounting && activeDraftInvoiceId === item.invoiceId ? (
          <div className="mt-4 space-y-3 rounded-lg border border-teal-200 bg-teal-50/40 p-4 dark:border-[#2DD4BF]/30 dark:bg-[#070B14]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="rounded-md bg-teal-100 px-2 py-0.5 text-xs font-semibold text-teal-900 dark:bg-[#2DD4BF]/15 dark:text-[#2DD4BF]">
                DRAFT — MANDATORY HUMAN REVIEW (Never sent automatically)
              </span>
              <button
                type="button"
                onClick={handleDismissDraft}
                className="text-xs font-medium text-slate-600 hover:text-slate-900 dark:text-[#8B98AE] dark:hover:text-[#E8EEF7]"
              >
                Dismiss
              </button>
            </div>

            <div className="flex flex-wrap items-end gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-[#8B98AE]">
                  Channel
                </label>
                <select
                  value={draftChannel}
                  disabled={draftBusy}
                  onChange={(e) => setDraftChannel(e.target.value as DraftChannel)}
                  className="mt-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-[#0E1524] dark:text-[#E8EEF7]"
                >
                  <option value="email">Email</option>
                  <option value="whatsapp">WhatsApp</option>
                  <option value="phone">Phone follow-up script</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-[#8B98AE]">
                  Tone
                </label>
                <select
                  value={draftTone}
                  disabled={draftBusy}
                  onChange={(e) => setDraftTone(e.target.value as DraftTone)}
                  className="mt-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-[#0E1524] dark:text-[#E8EEF7]"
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
                className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-[#2DD4BF] dark:text-[#070B14]"
              >
                {draftBusy ? "Generating..." : "Generate Draft"}
              </button>
            </div>

            {draftError ? (
              <p className="text-xs text-red-700 dark:text-[#F87171]">{draftError}</p>
            ) : null}

            {generatedDraft ? (
              <div className="space-y-2">
                {generatedDraft.fallbackReason ? (
                  <p className="text-xs text-amber-800 dark:text-amber-300">
                    {generatedDraft.fallbackReason}
                  </p>
                ) : null}

                {generatedDraft.channel === "email" ? (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-[#8B98AE]">
                      Subject (editable draft)
                    </label>
                    <input
                      type="text"
                      value={editedSubject}
                      onChange={(e) => {
                        setEditedSubject(e.target.value);
                        setCopiedDraft(false);
                      }}
                      className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-[#0E1524] dark:text-[#E8EEF7]"
                    />
                  </div>
                ) : null}

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-[#8B98AE]">
                    Message Draft (review and edit before copying)
                  </label>
                  <textarea
                    rows={6}
                    value={editedBody}
                    onChange={(e) => {
                      setEditedBody(e.target.value);
                      setCopiedDraft(false);
                    }}
                    className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-[#0E1524] dark:text-[#E8EEF7]"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={handleCopyDraft}
                    className="rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-teal-800 dark:bg-[#2DD4BF] dark:text-[#070B14]"
                  >
                    {copiedDraft ? "Copied to clipboard" : "Copy Draft"}
                  </button>
                  <span className="text-xs text-slate-500 dark:text-[#8B98AE]">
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
            className="mt-4 space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-[#070B14]"
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-[#8B98AE]">
                  Channel
                </label>
                <select
                  value={channel}
                  onChange={(e) =>
                    setChannel(e.target.value as "email" | "phone" | "whatsapp" | "other")
                  }
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-[#0E1524] dark:text-[#E8EEF7]"
                >
                  <option value="phone">Phone</option>
                  <option value="email">Email</option>
                  <option value="whatsapp">WhatsApp</option>
                  <option value="other">Other</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-[#8B98AE]">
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
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-[#0E1524] dark:text-[#E8EEF7]"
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
                  <label className="block text-xs font-medium text-slate-700 dark:text-[#8B98AE]">
                    Promised date
                  </label>
                  <input
                    type="date"
                    required
                    value={promisedDate}
                    onChange={(e) => setPromisedDate(e.target.value)}
                    className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-[#0E1524] dark:text-[#E8EEF7]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-[#8B98AE]">
                    Promised amount (INR)
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. 50000"
                    value={promisedAmountInr}
                    onChange={(e) => setPromisedAmountInr(e.target.value)}
                    className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-[#0E1524] dark:text-[#E8EEF7]"
                  />
                </div>
              </div>
            ) : null}

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-[#8B98AE]">
                Notes (optional)
              </label>
              <textarea
                rows={2}
                maxLength={1000}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-[#0E1524] dark:text-[#E8EEF7]"
              />
            </div>

            {followError ? (
              <p className="text-xs text-red-700 dark:text-[#F87171]">{followError}</p>
            ) : null}

            <div className="flex items-center gap-2">
              <button
                type="submit"
                disabled={isSavingFollowUp}
                className="rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-teal-800 disabled:opacity-50 dark:bg-[#2DD4BF] dark:text-[#070B14]"
              >
                {isSavingFollowUp ? "Saving..." : "Save Follow-up"}
              </button>
              <button
                type="button"
                onClick={() => setActiveFollowUpId(null)}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-[#E8EEF7]"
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
      <section className="space-y-1">
        <p className="text-xs font-medium uppercase tracking-wider text-teal-700 dark:text-[#2DD4BF]">
          Collection Prioritisation · As of {formatHumanDate(queue.asOfDate)}
        </p>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-[#E8EEF7]">
          {positiveItems.length > 0
            ? `Chase ${positiveItems.length} priority invoice(s) to reduce projected cash shortfall.`
            : "No overdue collection actions currently reduce your projected cash shortfall."}
        </h1>
      </section>

      {!canWriteAccounting ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
          Read-only <span className="font-medium">viewer</span> mode: you can inspect rankings and
          run what-if scenarios, but drafting messages or recording follow-ups requires{" "}
          <span className="font-medium">owner</span> or{" "}
          <span className="font-medium">accounts</span> access.
        </div>
      ) : null}

      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-[#0E1524]">
          <p className="text-xs font-medium text-slate-500 dark:text-[#8B98AE]">
            Baseline Expected Shortfall
          </p>
          <p className="mt-1 text-2xl font-semibold text-slate-900 dark:text-[#E8EEF7]">
            {formatInr(queue.baselineExpectedShortfallPaise)}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-[#8B98AE]">
            Breach prob.: {(queue.baselineBreachProbability * 100).toFixed(1)}%
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-[#0E1524]">
          <p className="text-xs font-medium text-slate-500 dark:text-[#8B98AE]">
            Positive-Benefit Actions
          </p>
          <p className="mt-1 text-2xl font-semibold text-teal-700 dark:text-[#2DD4BF]">
            {positiveItems.length}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-[#8B98AE]">
            Out of {queue.totalEligibleOpenInvoices} open invoice(s)
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-[#0E1524]">
          <p className="text-xs font-medium text-slate-500 dark:text-[#8B98AE]">Payment History</p>
          <p className="mt-1 text-2xl font-semibold text-slate-900 dark:text-[#E8EEF7]">
            {queue.businessPaidInvoiceCount} paid
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-[#8B98AE]">
            {queue.hasSufficientBusinessHistory ? "Sufficient baseline" : "Low history"}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-[#0E1524]">
          <p className="text-xs font-medium text-slate-500 dark:text-[#8B98AE]">
            Chase Assumptions
          </p>
          <p className="mt-1 text-lg font-semibold text-slate-900 dark:text-[#E8EEF7]">
            {Math.round(queue.chaseSuccessProbability * 100)}% success · {queue.chasePaymentDays}d
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-[#8B98AE]">
            Uncalibrated assumptions
          </p>
        </div>
      </section>

      <form
        onSubmit={handleRecalculate}
        className="flex flex-wrap items-end gap-4 rounded-xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-[#0E1524]"
      >
        <div>
          <label
            htmlFor="chase-prob"
            className="block text-xs font-medium text-slate-700 dark:text-[#8B98AE]"
          >
            Chase success probability (%)
          </label>
          <input
            id="chase-prob"
            type="number"
            min={0}
            max={100}
            value={successPct}
            disabled={isRefreshing}
            onChange={(e) => setSuccessPct(Number(e.target.value))}
            className="mt-1 w-32 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 dark:border-slate-700 dark:bg-[#070B14] dark:text-[#E8EEF7]"
          />
        </div>
        <div>
          <label
            htmlFor="chase-days"
            className="block text-xs font-medium text-slate-700 dark:text-[#8B98AE]"
          >
            Acceleration (days from today)
          </label>
          <input
            id="chase-days"
            type="number"
            min={1}
            max={84}
            value={paymentDays}
            disabled={isRefreshing}
            onChange={(e) => setPaymentDays(Number(e.target.value))}
            className="mt-1 w-32 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 dark:border-slate-700 dark:bg-[#070B14] dark:text-[#E8EEF7]"
          />
        </div>
        <button
          type="submit"
          disabled={isRefreshing}
          className="rounded-lg bg-slate-900 px-4 py-1.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-[#2DD4BF] dark:text-[#070B14]"
        >
          {isRefreshing ? "Recalculating..." : "Update Assumptions"}
        </button>
      </form>

      {!queue.hasSufficientBusinessHistory ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
          <p className="font-semibold">Low payment history</p>
          <p className="mt-1">
            Only {queue.businessPaidInvoiceCount} paid historical invoice(s) found. Import
            historical invoices and payment receipts to improve customer survival curves.{" "}
            <Link href="/imports" className="font-semibold underline">
              Go to Imports
            </Link>
          </p>
        </div>
      ) : null}

      {followSuccess ? (
        <div className="rounded-lg border border-teal-200 bg-teal-50 px-4 py-3 text-sm text-teal-900 dark:border-[#2DD4BF]/40 dark:bg-[#0E1524] dark:text-[#2DD4BF]">
          {followSuccess}
        </div>
      ) : null}

      {whatIfError ? (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900/60 dark:bg-red-950/30 dark:text-[#F87171]">
          {whatIfError}
        </div>
      ) : null}

      {queue.items.length === 0 ? (
        <section className="rounded-xl border border-slate-200 bg-white p-8 text-center shadow-xs dark:border-slate-800 dark:bg-[#0E1524]">
          <h2 className="text-base font-semibold text-slate-900 dark:text-[#E8EEF7]">
            No open invoices to chase
          </h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-[#8B98AE]">
            Import open customer invoices to generate a probabilistic collection queue.
          </p>
          <Link
            href="/imports"
            className="mt-4 inline-block rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 dark:bg-[#2DD4BF] dark:text-[#070B14]"
          >
            Go to Imports
          </Link>
        </section>
      ) : (
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="space-y-6 lg:col-span-2">
            {positiveItems.length > 0 ? (
              <section className="space-y-3">
                <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-600 dark:text-[#8B98AE]">
                  Priority Actions (Positive Shortfall Reduction)
                </h2>
                {positiveItems.map((item) => renderInvoiceCard(item, true))}
              </section>
            ) : null}

            {zeroBenefitItems.length > 0 ? (
              <section className="space-y-3">
                <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500 dark:text-[#8B98AE]">
                  Other Open Invoices (₹0 Projected Shortfall Reduction)
                </h2>
                {zeroBenefitItems.map((item) => renderInvoiceCard(item, false))}
              </section>
            ) : null}
          </div>

          <aside className="space-y-4">
            <div className="sticky top-20 rounded-xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-[#0E1524]">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-[#E8EEF7]">
                Invoice Detail &amp; What-If
              </h2>
              {selectedItem ? (
                <div className="mt-3 space-y-3 text-xs">
                  <div>
                    <p className="font-semibold text-slate-900 dark:text-[#E8EEF7]">
                      {selectedItem.customerName}
                    </p>
                    <p className="font-mono text-slate-500 dark:text-[#8B98AE]">
                      {selectedItem.invoiceNumber} · {formatInr(selectedItem.outstandingPaise)}
                    </p>
                  </div>

                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-[#070B14]">
                    <p className="font-semibold text-slate-800 dark:text-[#E8EEF7]">
                      Follow-up &amp; Promise History
                    </p>
                    <p className="mt-1 text-slate-600 dark:text-[#8B98AE]">
                      {selectedItem.latestFollowUp
                        ? `Last contact: ${selectedItem.latestFollowUp.channel} (${selectedItem.latestFollowUp.outcome})`
                        : "No follow-ups recorded yet."}
                    </p>
                    <p className="mt-1 text-slate-600 dark:text-[#8B98AE]">
                      {selectedItem.latestPromise
                        ? `Promise: ${formatInr(selectedItem.latestPromise.promisedAmountPaise)} by ${formatHumanDate(selectedItem.latestPromise.promisedDate)} (${selectedItem.latestPromise.status})`
                        : "No active payment promise."}
                    </p>
                  </div>

                  {whatIfResult && whatIfResult.invoiceId === selectedItem.invoiceId ? (
                    <div
                      aria-live="polite"
                      className="rounded-lg border border-teal-200 bg-teal-50 p-3 text-teal-950 dark:border-[#2DD4BF]/40 dark:bg-[#070B14] dark:text-[#E8EEF7]"
                    >
                      <p className="font-semibold text-teal-800 dark:text-[#2DD4BF]">
                        What-If Comparison
                      </p>
                      <p className="mt-1">
                        Baseline: {formatInr(whatIfResult.baselineExpectedShortfallPaise)} → Chased:{" "}
                        {formatInr(whatIfResult.chasedExpectedShortfallPaise)}
                      </p>
                      <p className="mt-1 font-semibold text-teal-700 dark:text-[#2DD4BF]">
                        Reduction: -{formatInr(whatIfResult.shortfallReductionPaise)}
                      </p>
                    </div>
                  ) : (
                    <p className="text-slate-500 dark:text-[#8B98AE]">
                      Click &ldquo;What-If&rdquo; on any invoice to compare baseline vs. chased
                      expected shortfall without modifying ledger data.
                    </p>
                  )}
                </div>
              ) : null}
            </div>
          </aside>
        </div>
      )}

      <p className="text-xs text-slate-500 dark:text-[#8B98AE]">
        Assumptions: Chase-success probability = {Math.round(queue.chaseSuccessProbability * 100)}
        %, accelerated settlement = {queue.chasePaymentDays} days from today (
        {formatHumanDate(queue.asOfDate)}), reusing 5,000 Monte Carlo paths (ρ = 0.50). Rankings and
        collection timings are probabilistic model outputs, not calibrated predictions.
      </p>
    </div>
  );
}
