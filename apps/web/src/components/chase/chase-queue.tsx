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
import type { ChaseWhatIfResult, LoadChaseQueueOutcome } from "@/lib/chase/service";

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

  const [whatIfResult, setWhatIfResult] = useState<ChaseWhatIfResult | null>(null);
  const [whatIfBusyId, setWhatIfBusyId] = useState<string | null>(null);
  const [whatIfError, setWhatIfError] = useState<string | null>(null);

  const [activeFollowUpId, setActiveFollowUpId] = useState<string | null>(null);
  const [channel, setChannel] = useState<"email" | "phone" | "whatsapp" | "other">("phone");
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
    setIsRefreshing(false);
  }

  async function handleWhatIf(invoiceId: string) {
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
      <section className="rounded-xl border border-amber-200 bg-amber-50 p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-amber-900">
              {outcome.status === "stale_data" ? "Data updated" : "Chase Queue unavailable"}
            </h2>
            <p className="mt-1 text-sm text-amber-800">{outcome.message}</p>
          </div>
          <button
            type="button"
            disabled={isRefreshing}
            onClick={() => handleRecalculate()}
            className="rounded-lg bg-neutral-900 px-4 py-2 text-sm font-medium text-white hover:bg-neutral-800 disabled:opacity-50"
          >
            {isRefreshing ? "Refreshing..." : "Retry"}
          </button>
        </div>
      </section>
    );
  }

  const { queue } = outcome;

  return (
    <div className="space-y-6">
      {!canWriteAccounting ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          Read-only <span className="font-medium">viewer</span> mode: you can inspect rankings and
          run what-if scenarios, but recording follow-ups or payment promises requires{" "}
          <span className="font-medium">owner</span> or{" "}
          <span className="font-medium">accounts</span> access.
        </div>
      ) : null}

      <section className="grid gap-4 sm:grid-cols-4">
        <div className="rounded-xl border border-neutral-200 bg-white p-5">
          <p className="text-xs font-medium text-neutral-500">Baseline Expected Shortfall</p>
          <p className="mt-1 text-2xl font-semibold text-neutral-900">
            {formatInr(queue.baselineExpectedShortfallPaise)}
          </p>
          <p className="mt-1 text-xs text-neutral-500">
            Buffer breach prob.: {(queue.baselineBreachProbability * 100).toFixed(1)}%
          </p>
        </div>

        <div className="rounded-xl border border-neutral-200 bg-white p-5">
          <p className="text-xs font-medium text-neutral-500">Eligible Open Invoices</p>
          <p className="mt-1 text-2xl font-semibold text-neutral-900">
            {queue.totalEligibleOpenInvoices}
          </p>
          <p className="mt-1 text-xs text-neutral-500">
            Ranked up to top {queue.maxCandidatesConsidered}
          </p>
        </div>

        <div className="rounded-xl border border-neutral-200 bg-white p-5">
          <p className="text-xs font-medium text-neutral-500">Historical Payment Data</p>
          <p className="mt-1 text-2xl font-semibold text-neutral-900">
            {queue.businessPaidInvoiceCount} paid
          </p>
          <p className="mt-1 text-xs text-neutral-500">
            {queue.hasSufficientBusinessHistory
              ? "Sufficient for baseline curve"
              : "Insufficient history (uncalibrated)"}
          </p>
        </div>

        <div className="rounded-xl border border-neutral-200 bg-white p-5">
          <p className="text-xs font-medium text-neutral-500">Chase Assumptions</p>
          <p className="mt-1 text-lg font-semibold text-neutral-900">
            {Math.round(queue.chaseSuccessProbability * 100)}% success · {queue.chasePaymentDays}d
          </p>
          <p className="mt-1 text-xs text-neutral-500">Configurable below (not calibrated)</p>
        </div>
      </section>

      <form
        onSubmit={handleRecalculate}
        className="flex flex-wrap items-end gap-4 rounded-xl border border-neutral-200 bg-white p-4"
      >
        <div>
          <label htmlFor="chase-prob" className="block text-xs font-medium text-neutral-700">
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
            className="mt-1 w-32 rounded-lg border border-neutral-300 px-3 py-1.5 text-sm text-neutral-900"
          />
        </div>
        <div>
          <label htmlFor="chase-days" className="block text-xs font-medium text-neutral-700">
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
            className="mt-1 w-32 rounded-lg border border-neutral-300 px-3 py-1.5 text-sm text-neutral-900"
          />
        </div>
        <button
          type="submit"
          disabled={isRefreshing}
          className="rounded-lg bg-neutral-900 px-4 py-1.5 text-sm font-medium text-white hover:bg-neutral-800 disabled:opacity-50"
        >
          {isRefreshing ? "Recalculating..." : "Update Assumptions"}
        </button>
      </form>

      {queue.warnings.length > 0 ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
          <p className="font-semibold">Model & Input Notes</p>
          <ul className="mt-1 list-disc space-y-1 pl-5">
            {queue.warnings.map((w, idx) => (
              <li key={idx}>{w}</li>
            ))}
          </ul>
        </div>
      ) : null}

      {followSuccess ? (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
          {followSuccess}
        </div>
      ) : null}

      {whatIfError ? (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {whatIfError}
        </div>
      ) : null}

      {whatIfResult ? (
        <section className="rounded-xl border border-emerald-200 bg-emerald-50 p-5 text-sm text-emerald-950">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-emerald-800">
                What-If Scenario (Non-persisted Simulation)
              </p>
              <h3 className="mt-1 text-base font-semibold">
                {whatIfResult.invoiceNumber} · {whatIfResult.customerName} (
                {formatInr(whatIfResult.outstandingPaise)})
              </h3>
              <p className="mt-1 text-xs text-emerald-900">
                Baseline shortfall: {formatInr(whatIfResult.baselineExpectedShortfallPaise)} →
                Chased shortfall: {formatInr(whatIfResult.chasedExpectedShortfallPaise)} (
                <span className="font-semibold">
                  -{formatInr(whatIfResult.shortfallReductionPaise)}
                </span>{" "}
                at {Math.round(whatIfResult.chaseSuccessProbability * 100)}% success,{" "}
                {whatIfResult.chasePaymentDays}d settlement). Ledger records unchanged.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setWhatIfResult(null)}
              className="rounded-md border border-emerald-300 px-2.5 py-1 text-xs font-medium text-emerald-900 hover:bg-emerald-100"
            >
              Dismiss
            </button>
          </div>
        </section>
      ) : null}

      {queue.items.length === 0 ? (
        <section className="rounded-xl border border-neutral-200 bg-white p-8 text-center">
          <h2 className="text-base font-semibold text-neutral-900">No open invoices to chase</h2>
          <p className="mt-1 text-sm text-neutral-600">
            Import open customer invoices to generate a probabilistic collection queue.
          </p>
          <Link
            href="/imports"
            className="mt-4 inline-block rounded-lg bg-neutral-900 px-4 py-2 text-sm font-medium text-white hover:bg-neutral-800"
          >
            Go to Imports
          </Link>
        </section>
      ) : (
        <section className="space-y-3">
          {queue.items.map((item) => (
            <article
              key={item.invoiceId}
              className="rounded-xl border border-neutral-200 bg-white p-5 shadow-xs"
            >
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-md bg-neutral-900 px-2 py-0.5 text-xs font-semibold text-white">
                      #{item.rank}
                    </span>
                    <h3 className="break-words text-base font-semibold text-neutral-900">
                      {item.customerName}
                    </h3>
                    <span className="font-mono text-xs text-neutral-600">{item.invoiceNumber}</span>
                    {item.daysOverdue > 0 ? (
                      <span className="rounded-full bg-red-50 px-2 py-0.5 text-xs font-medium text-red-700">
                        {item.daysOverdue}d overdue
                      </span>
                    ) : (
                      <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-xs font-medium text-neutral-700">
                        Due in {item.daysUntilDue}d
                      </span>
                    )}
                  </div>

                  <p className="text-xs text-neutral-600">
                    Due {item.dueDate} · Outstanding:{" "}
                    <span className="font-semibold text-neutral-900">
                      {formatInr(item.outstandingPaise)}
                    </span>{" "}
                    · Shortfall reduction:{" "}
                    <span className="font-semibold text-emerald-700">
                      {formatInr(item.marginalShortfallReductionPaise)}
                    </span>
                  </p>

                  <p className="text-xs text-neutral-600">
                    Expected collection behaviour:{" "}
                    {item.hasSufficientHistory ? (
                      item.estimatedMedianDaysFromAsOf !== null ? (
                        <span>
                          Estimated median ~{item.estimatedMedianDaysFromAsOf}d from today
                          (uncalibrated historical estimate, not guaranteed)
                        </span>
                      ) : (
                        <span>Beyond supported historical survival curve</span>
                      )
                    ) : (
                      <span className="font-medium text-amber-800">
                        Insufficient historical data ({item.customerPaidInvoiceCount} customer paid)
                      </span>
                    )}
                  </p>

                  <p className="text-xs text-neutral-700">{item.priorityReason}</p>

                  {item.latestFollowUp || item.latestPromise ? (
                    <p className="text-xs text-neutral-500">
                      {item.latestFollowUp
                        ? `Last follow-up: ${item.latestFollowUp.channel} (${item.latestFollowUp.outcome})`
                        : ""}
                      {item.latestFollowUp && item.latestPromise ? " · " : ""}
                      {item.latestPromise
                        ? `Promise: ${formatInr(item.latestPromise.promisedAmountPaise)} by ${item.latestPromise.promisedDate} (${item.latestPromise.status})`
                        : ""}
                    </p>
                  ) : null}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={whatIfBusyId === item.invoiceId}
                    onClick={() => handleWhatIf(item.invoiceId)}
                    className="rounded-lg border border-neutral-300 px-3 py-1.5 text-xs font-medium text-neutral-800 hover:bg-neutral-50 disabled:opacity-50"
                  >
                    {whatIfBusyId === item.invoiceId ? "Running..." : "What-If"}
                  </button>
                  {canWriteAccounting ? (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          if (activeDraftInvoiceId === item.invoiceId) {
                            handleDismissDraft();
                          } else {
                            setActiveDraftInvoiceId(item.invoiceId);
                            setGeneratedDraft(null);
                            setDraftError(null);
                            setCopiedDraft(false);
                          }
                        }}
                        className="rounded-lg border border-neutral-300 px-3 py-1.5 text-xs font-medium text-neutral-800 hover:bg-neutral-50"
                      >
                        Draft Message
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setFollowError(null);
                          setActiveFollowUpId(
                            activeFollowUpId === item.invoiceId ? null : item.invoiceId,
                          );
                        }}
                        className="rounded-lg bg-neutral-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-neutral-800"
                      >
                        Log Follow-up
                      </button>
                    </>
                  ) : null}
                </div>
              </div>

              {canWriteAccounting && activeDraftInvoiceId === item.invoiceId ? (
                <div className="mt-4 space-y-3 rounded-lg border border-blue-200 bg-blue-50/40 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="rounded-md bg-blue-100 px-2 py-0.5 text-xs font-semibold text-blue-900">
                      DRAFT — MANDATORY HUMAN REVIEW (Never sent automatically)
                    </span>
                    <button
                      type="button"
                      onClick={handleDismissDraft}
                      className="text-xs font-medium text-neutral-600 hover:text-neutral-900"
                    >
                      Dismiss
                    </button>
                  </div>

                  <div className="flex flex-wrap items-end gap-3">
                    <div>
                      <label className="block text-xs font-medium text-neutral-700">Channel</label>
                      <select
                        value={draftChannel}
                        disabled={draftBusy}
                        onChange={(e) => setDraftChannel(e.target.value as DraftChannel)}
                        className="mt-1 rounded-md border border-neutral-300 bg-white px-2.5 py-1.5 text-xs"
                      >
                        <option value="email">Email</option>
                        <option value="whatsapp">WhatsApp</option>
                        <option value="phone">Phone follow-up script</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-neutral-700">Tone</label>
                      <select
                        value={draftTone}
                        disabled={draftBusy}
                        onChange={(e) => setDraftTone(e.target.value as DraftTone)}
                        className="mt-1 rounded-md border border-neutral-300 bg-white px-2.5 py-1.5 text-xs"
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
                      className="rounded-lg bg-neutral-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-neutral-800 disabled:opacity-50"
                    >
                      {draftBusy ? "Generating..." : "Generate Draft"}
                    </button>
                  </div>

                  {draftError ? <p className="text-xs text-red-700">{draftError}</p> : null}

                  {generatedDraft ? (
                    <div className="space-y-2">
                      {generatedDraft.fallbackReason ? (
                        <p className="text-xs text-amber-800">{generatedDraft.fallbackReason}</p>
                      ) : null}

                      {generatedDraft.channel === "email" ? (
                        <div>
                          <label className="block text-xs font-medium text-neutral-700">
                            Subject (editable draft)
                          </label>
                          <input
                            type="text"
                            value={editedSubject}
                            onChange={(e) => {
                              setEditedSubject(e.target.value);
                              setCopiedDraft(false);
                            }}
                            className="mt-1 w-full rounded-md border border-neutral-300 bg-white px-2.5 py-1.5 text-xs text-neutral-900"
                          />
                        </div>
                      ) : null}

                      <div>
                        <label className="block text-xs font-medium text-neutral-700">
                          Message Draft (review and edit before copying)
                        </label>
                        <textarea
                          rows={6}
                          value={editedBody}
                          onChange={(e) => {
                            setEditedBody(e.target.value);
                            setCopiedDraft(false);
                          }}
                          className="mt-1 w-full rounded-md border border-neutral-300 bg-white px-2.5 py-1.5 text-xs text-neutral-900"
                        />
                      </div>

                      <div className="flex flex-wrap items-center gap-3">
                        <button
                          type="button"
                          onClick={handleCopyDraft}
                          className="rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-800"
                        >
                          {copiedDraft ? "Copied to clipboard" : "Copy Draft"}
                        </button>
                        <span className="text-xs text-neutral-500">
                          Source:{" "}
                          {generatedDraft.usedFallback
                            ? "Deterministic template"
                            : generatedDraft.model}
                        </span>
                      </div>
                    </div>
                  ) : null}
                </div>
              ) : null}

              {canWriteAccounting && activeFollowUpId === item.invoiceId ? (
                <form
                  onSubmit={(e) => handleSubmitFollowUp(e, item.invoiceId)}
                  className="mt-4 space-y-3 rounded-lg border border-neutral-200 bg-neutral-50 p-4"
                >
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label className="block text-xs font-medium text-neutral-700">Channel</label>
                      <select
                        value={channel}
                        onChange={(e) =>
                          setChannel(e.target.value as "email" | "phone" | "whatsapp" | "other")
                        }
                        className="mt-1 w-full rounded-md border border-neutral-300 bg-white px-2.5 py-1.5 text-xs"
                      >
                        <option value="phone">Phone</option>
                        <option value="email">Email</option>
                        <option value="whatsapp">WhatsApp</option>
                        <option value="other">Other</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-neutral-700">Outcome</label>
                      <select
                        value={followOutcome}
                        onChange={(e) =>
                          setFollowOutcome(
                            e.target.value as
                              "sent" | "reached" | "no_response" | "disputed" | "promised",
                          )
                        }
                        className="mt-1 w-full rounded-md border border-neutral-300 bg-white px-2.5 py-1.5 text-xs"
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
                        <label className="block text-xs font-medium text-neutral-700">
                          Promised date
                        </label>
                        <input
                          type="date"
                          required
                          value={promisedDate}
                          onChange={(e) => setPromisedDate(e.target.value)}
                          className="mt-1 w-full rounded-md border border-neutral-300 bg-white px-2.5 py-1.5 text-xs"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-neutral-700">
                          Promised amount (INR)
                        </label>
                        <input
                          type="text"
                          required
                          placeholder="e.g. 50000"
                          value={promisedAmountInr}
                          onChange={(e) => setPromisedAmountInr(e.target.value)}
                          className="mt-1 w-full rounded-md border border-neutral-300 bg-white px-2.5 py-1.5 text-xs"
                        />
                      </div>
                    </div>
                  ) : null}

                  <div>
                    <label className="block text-xs font-medium text-neutral-700">
                      Notes (optional)
                    </label>
                    <textarea
                      rows={2}
                      maxLength={1000}
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      className="mt-1 w-full rounded-md border border-neutral-300 bg-white px-2.5 py-1.5 text-xs"
                    />
                  </div>

                  {followError ? <p className="text-xs text-red-700">{followError}</p> : null}

                  <div className="flex items-center gap-2">
                    <button
                      type="submit"
                      disabled={isSavingFollowUp}
                      className="rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-800 disabled:opacity-50"
                    >
                      {isSavingFollowUp ? "Saving..." : "Save Follow-up"}
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveFollowUpId(null)}
                      className="rounded-lg border border-neutral-300 px-3 py-1.5 text-xs font-medium text-neutral-700 hover:bg-neutral-100"
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              ) : null}
            </article>
          ))}
        </section>
      )}

      <p className="text-xs text-neutral-500">
        Assumptions: Chase-success probability = {Math.round(queue.chaseSuccessProbability * 100)}
        %, accelerated settlement = {queue.chasePaymentDays} days from today ({queue.asOfDate}),
        reusing 5,000 Monte Carlo paths (ρ = 0.50). Rankings and collection timings are
        probabilistic model outputs, not calibrated predictions or guarantees.
      </p>
    </div>
  );
}
