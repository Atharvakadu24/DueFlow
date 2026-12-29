"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, Loader2, Play, Plus, Save, Trash2 } from "lucide-react";
import {
  createScenarioAction,
  deleteScenarioAction,
  runScenarioAction,
  updateScenarioAction,
} from "@/app/actions/scenarios";
import { formatHumanDate, formatInrFromPaise } from "@/lib/format";
import { parseRupeesToPaise } from "@/lib/reconcile/workspace";
import type { ScenarioAssumption } from "@/lib/scenarios/schemas";
import type {
  ScenarioRecord,
  ScenarioStudioCustomer,
  ScenarioStudioOpenInvoice,
  StoredScenarioResult,
} from "@/lib/scenarios/service";

interface ScenarioStudioProps {
  readonly initialScenarios: readonly ScenarioRecord[];
  readonly customers: readonly ScenarioStudioCustomer[];
  readonly openInvoices: readonly ScenarioStudioOpenInvoice[];
  readonly currentDataVersion: number;
  readonly todayIso: string;
  readonly canEdit: boolean;
}

function formatPct(value: number): string {
  return `${(value * 100).toFixed(1)}%`;
}

function formatSignedInr(paise: number): string {
  if (paise === 0) return formatInrFromPaise(0);
  return paise > 0 ? `+${formatInrFromPaise(paise)}` : formatInrFromPaise(paise);
}

export function ScenarioStudio({
  initialScenarios,
  customers,
  openInvoices,
  currentDataVersion,
  todayIso,
  canEdit,
}: ScenarioStudioProps) {
  const router = useRouter();
  const [scenarios, setScenarios] = useState<readonly ScenarioRecord[]>(initialScenarios);
  const [selectedId, setSelectedId] = useState<string | "new">(
    initialScenarios[0]?.id ?? (canEdit ? "new" : ""),
  );

  const selectedScenario = useMemo(
    () => (selectedId && selectedId !== "new" ? scenarios.find((s) => s.id === selectedId) : null),
    [scenarios, selectedId],
  );

  const [name, setName] = useState<string>(selectedScenario?.name ?? "");
  const [description, setDescription] = useState<string>(selectedScenario?.description ?? "");
  const [assumptions, setAssumptions] = useState<readonly ScenarioAssumption[]>(
    selectedScenario?.assumptions ?? [],
  );
  const [activeResult, setActiveResult] = useState<StoredScenarioResult | null>(
    selectedScenario?.lastResult ?? null,
  );

  // Draft controls for adding a new assumption
  const [draftType, setDraftType] = useState<ScenarioAssumption["type"]>("customer_delay");
  const [draftCustomerId, setDraftCustomerId] = useState<string>(customers[0]?.customerId ?? "");
  const [draftDelayDays, setDraftDelayDays] = useState<string>("30");
  const [draftExpenseLabel, setDraftExpenseLabel] = useState<string>("");
  const [draftExpenseDate, setDraftExpenseDate] = useState<string>(todayIso);
  const [draftExpenseRupees, setDraftExpenseRupees] = useState<string>("200000");
  const [draftInvoiceId, setDraftInvoiceId] = useState<string>(openInvoices[0]?.invoiceId ?? "");
  const [draftShiftDays, setDraftShiftDays] = useState<string>("-14");

  const [busyAction, setBusyAction] = useState<"idle" | "saving" | "running" | "deleting">("idle");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const customerMap = useMemo(() => new Map(customers.map((c) => [c.customerId, c])), [customers]);
  const invoiceMap = useMemo(
    () => new Map(openInvoices.map((i) => [i.invoiceId, i])),
    [openInvoices],
  );

  function selectScenario(scenario: ScenarioRecord | "new") {
    setError(null);
    setNotice(null);
    if (scenario === "new") {
      setSelectedId("new");
      setName("");
      setDescription("");
      setAssumptions([]);
      setActiveResult(null);
      return;
    }
    setSelectedId(scenario.id);
    setName(scenario.name);
    setDescription(scenario.description);
    setAssumptions(scenario.assumptions);
    setActiveResult(scenario.lastResult);
  }

  function handleAddAssumption() {
    setError(null);
    if (assumptions.length >= 20) {
      setError("A scenario can contain at most 20 assumptions.");
      return;
    }

    if (draftType === "customer_delay") {
      const days = Number(draftDelayDays);
      if (!draftCustomerId) {
        setError("Select a customer first.");
        return;
      }
      if (!Number.isInteger(days) || days < 1 || days > 84) {
        setError("Customer delay must be a whole number between 1 and 84 days.");
        return;
      }
      setAssumptions((prev) => [
        ...prev,
        { type: "customer_delay", customerId: draftCustomerId, delayDays: days },
      ]);
      return;
    }

    if (draftType === "one_time_expense") {
      const amountPaise = parseRupeesToPaise(draftExpenseRupees);
      if (!draftExpenseLabel.trim()) {
        setError("Enter a description for the one-time expense.");
        return;
      }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(draftExpenseDate)) {
        setError("Enter a valid date (YYYY-MM-DD).");
        return;
      }
      if (amountPaise === null) {
        setError("Enter a valid positive INR amount.");
        return;
      }
      setAssumptions((prev) => [
        ...prev,
        {
          type: "one_time_expense",
          label: draftExpenseLabel.trim(),
          date: draftExpenseDate,
          amountPaise,
        },
      ]);
      setDraftExpenseLabel("");
      return;
    }

    const shift = Number(draftShiftDays);
    if (!draftInvoiceId) {
      setError("Select an open invoice first.");
      return;
    }
    if (!Number.isInteger(shift) || shift === 0 || shift < -56 || shift > 84) {
      setError("Timing shift must be a non-zero integer between -56 and +84 days.");
      return;
    }
    setAssumptions((prev) => [
      ...prev,
      { type: "invoice_timing_shift", invoiceId: draftInvoiceId, shiftDays: shift },
    ]);
  }

  async function handleSave() {
    if (!canEdit || busyAction !== "idle") return;
    setError(null);
    setNotice(null);
    setBusyAction("saving");

    if (selectedId === "new" || !selectedScenario) {
      const res = await createScenarioAction({ name, description, assumptions });
      setBusyAction("idle");
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setScenarios((prev) => [res.data, ...prev]);
      selectScenario(res.data);
      setNotice("Scenario saved. Run it to compare against the current baseline.");
      router.refresh();
      return;
    }

    const res = await updateScenarioAction({
      scenarioId: selectedScenario.id,
      name,
      description,
      assumptions,
    });
    setBusyAction("idle");
    if (!res.ok) {
      setError(res.error);
      return;
    }
    setScenarios((prev) => prev.map((s) => (s.id === res.data.id ? res.data : s)));
    selectScenario(res.data);
    setNotice("Scenario updated. Re-run to see updated impact.");
    router.refresh();
  }

  async function handleRun() {
    if (busyAction !== "idle") return;
    if (assumptions.length === 0) {
      setError("Add at least one assumption before running the scenario.");
      return;
    }
    setError(null);
    setNotice(null);
    setBusyAction("running");

    const res = await runScenarioAction({
      scenarioId: selectedScenario?.id,
      assumptions,
    });
    setBusyAction("idle");

    if (!res.ok) {
      setError(res.error);
      return;
    }

    setActiveResult(res.data);
    if (selectedScenario) {
      setScenarios((prev) =>
        prev.map((s) => (s.id === selectedScenario.id ? { ...s, lastResult: res.data } : s)),
      );
    }
    setNotice("Scenario evaluated against current baseline without modifying ledger records.");
  }

  async function handleDelete(scenarioId: string) {
    if (!canEdit || busyAction !== "idle") return;
    setError(null);
    setNotice(null);
    setBusyAction("deleting");

    const res = await deleteScenarioAction({ scenarioId });
    setBusyAction("idle");
    if (!res.ok) {
      setError(res.error);
      return;
    }

    const remaining = scenarios.filter((s) => s.id !== scenarioId);
    setScenarios(remaining);
    if (remaining[0]) {
      selectScenario(remaining[0]);
    } else {
      selectScenario("new");
    }
    router.refresh();
  }

  const isStaleResult = activeResult !== null && activeResult.dataVersion !== currentDataVersion;

  return (
    <div className="space-y-6 pb-20 lg:pb-6">
      <header className="flex flex-col gap-3 border-b border-[#DBD8D0] pb-4 sm:flex-row sm:items-end sm:justify-between dark:border-[#2E2C29]">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-wider text-[#66625B] dark:text-[#9C9890]">
            Scenario studio
          </p>
          <h1 className="mt-1 font-display text-2xl font-semibold tracking-tight text-[#171614] dark:text-[#EDEBE6]">
            What-if cash runway modeling
          </h1>
          <p className="mt-1 text-xs text-[#66625B] dark:text-[#9C9890]">
            Test customer payment delays, one-time expenses, and receipt timing shifts against
            Dueflow&apos;s Monte Carlo engine without touching your ledger.
          </p>
        </div>

        {canEdit ? (
          <button
            type="button"
            onClick={() => selectScenario("new")}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-[4px] bg-[#171614] px-3.5 py-2 text-xs font-medium text-[#FCFBF8] dark:bg-[#EDEBE6] dark:text-[#121110]"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>New scenario</span>
          </button>
        ) : null}
      </header>

      <div className="grid gap-5 lg:grid-cols-[320px_1fr] lg:items-start">
        {/* Saved Scenarios List */}
        <section className="rounded-[4px] border border-[#DBD8D0] bg-[#FCFBF8] p-4 dark:border-[#2E2C29] dark:bg-[#1A1918]">
          <h2 className="font-display text-sm font-semibold text-[#171614] dark:text-[#EDEBE6]">
            Saved scenarios ({scenarios.length})
          </h2>

          {scenarios.length === 0 ? (
            <p className="mt-3 rounded-[4px] border border-dashed border-[#DBD8D0] p-4 text-center text-xs text-[#66625B] dark:border-[#2E2C29] dark:text-[#9C9890]">
              No saved scenarios yet.
              {canEdit ? " Build a what-if scenario on the right to begin." : ""}
            </p>
          ) : (
            <div className="mt-3 space-y-2">
              {scenarios.map((sc) => {
                const isSelected = selectedId === sc.id;
                const stale = sc.lastResult && sc.lastResult.dataVersion !== currentDataVersion;
                return (
                  <div
                    key={sc.id}
                    className={`rounded-[4px] border p-3 transition-colors ${
                      isSelected
                        ? "border-[#171614] bg-[#F4F3EF] dark:border-[#EDEBE6] dark:bg-[#121110]"
                        : "border-[#DBD8D0] bg-[#FCFBF8] dark:border-[#2E2C29] dark:bg-[#1A1918]"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => selectScenario(sc)}
                        className="min-w-0 flex-1 text-left"
                      >
                        <p className="truncate text-xs font-semibold text-[#171614] dark:text-[#EDEBE6]">
                          {sc.name}
                        </p>
                        <p className="mt-0.5 font-mono text-[10px] text-[#66625B] dark:text-[#9C9890]">
                          {sc.assumptions.length} assumption(s)
                          {stale ? " · Stale" : ""}
                        </p>
                      </button>
                      {canEdit ? (
                        <button
                          type="button"
                          aria-label={`Delete ${sc.name}`}
                          disabled={busyAction !== "idle"}
                          onClick={() => void handleDelete(sc.id)}
                          className="rounded p-1 text-[#66625B] hover:text-[#DC2626] dark:text-[#9C9890] dark:hover:text-[#EF4444]"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Scenario Editor & Comparison */}
        <div className="space-y-5">
          <section className="space-y-4 rounded-[4px] border border-[#DBD8D0] bg-[#FCFBF8] p-4 sm:p-5 dark:border-[#2E2C29] dark:bg-[#1A1918]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-base font-semibold text-[#171614] dark:text-[#EDEBE6]">
                {selectedScenario ? "Scenario configuration" : "Create new scenario"}
              </h2>
              {!canEdit ? (
                <span className="rounded-[2px] border border-[#DBD8D0] px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-[#66625B] dark:border-[#2E2C29] dark:text-[#9C9890]">
                  Read-only viewer
                </span>
              ) : null}
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block space-y-1 text-xs">
                <span className="text-[#66625B] dark:text-[#9C9890]">Scenario name *</span>
                <input
                  type="text"
                  value={name}
                  disabled={!canEdit || busyAction !== "idle"}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Top customer pays 30d late + ₹2L inventory"
                  className="w-full rounded-[4px] border border-[#DBD8D0] bg-[#F4F3EF] px-2.5 py-1.5 text-xs text-[#171614] dark:border-[#2E2C29] dark:bg-[#121110] dark:text-[#EDEBE6]"
                />
              </label>
              <label className="block space-y-1 text-xs">
                <span className="text-[#66625B] dark:text-[#9C9890]">Notes (optional)</span>
                <input
                  type="text"
                  value={description}
                  disabled={!canEdit || busyAction !== "idle"}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Context for this what-if check"
                  className="w-full rounded-[4px] border border-[#DBD8D0] bg-[#F4F3EF] px-2.5 py-1.5 text-xs text-[#171614] dark:border-[#2E2C29] dark:bg-[#121110] dark:text-[#EDEBE6]"
                />
              </label>
            </div>

            {/* Assumption Builder */}
            {canEdit ? (
              <div className="space-y-3 rounded-[4px] border border-[#DBD8D0] bg-[#F4F3EF] p-3.5 dark:border-[#2E2C29] dark:bg-[#121110]">
                <p className="font-mono text-[10px] uppercase tracking-wider text-[#66625B] dark:text-[#9C9890]">
                  Add assumption
                </p>

                <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                  <label className="block space-y-1 text-xs">
                    <span className="text-[#66625B] dark:text-[#9C9890]">Type</span>
                    <select
                      value={draftType}
                      onChange={(e) => setDraftType(e.target.value as ScenarioAssumption["type"])}
                      className="w-full rounded-[4px] border border-[#DBD8D0] bg-[#FCFBF8] px-2 py-1.5 text-xs dark:border-[#2E2C29] dark:bg-[#1A1918]"
                    >
                      <option value="customer_delay">Customer payment delay</option>
                      <option value="one_time_expense">One-time business expense</option>
                      <option value="invoice_timing_shift">Invoice timing shift</option>
                    </select>
                  </label>

                  {draftType === "customer_delay" ? (
                    <>
                      <label className="block space-y-1 text-xs sm:col-span-2">
                        <span className="text-[#66625B] dark:text-[#9C9890]">Customer</span>
                        <select
                          value={draftCustomerId}
                          onChange={(e) => setDraftCustomerId(e.target.value)}
                          className="w-full rounded-[4px] border border-[#DBD8D0] bg-[#FCFBF8] px-2 py-1.5 text-xs dark:border-[#2E2C29] dark:bg-[#1A1918]"
                        >
                          <option value="">Select customer...</option>
                          {customers.map((c) => (
                            <option key={c.customerId} value={c.customerId}>
                              {c.name} ({c.openInvoiceCount} open ·{" "}
                              {formatInrFromPaise(c.openOutstandingPaise)})
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="block space-y-1 text-xs">
                        <span className="text-[#66625B] dark:text-[#9C9890]">Delay (days)</span>
                        <input
                          type="number"
                          min={1}
                          max={84}
                          value={draftDelayDays}
                          onChange={(e) => setDraftDelayDays(e.target.value)}
                          className="w-full rounded-[4px] border border-[#DBD8D0] bg-[#FCFBF8] px-2 py-1.5 font-mono text-xs dark:border-[#2E2C29] dark:bg-[#1A1918]"
                        />
                      </label>
                    </>
                  ) : null}

                  {draftType === "one_time_expense" ? (
                    <>
                      <label className="block space-y-1 text-xs">
                        <span className="text-[#66625B] dark:text-[#9C9890]">Description</span>
                        <input
                          type="text"
                          value={draftExpenseLabel}
                          onChange={(e) => setDraftExpenseLabel(e.target.value)}
                          placeholder="e.g. Materials purchase"
                          className="w-full rounded-[4px] border border-[#DBD8D0] bg-[#FCFBF8] px-2 py-1.5 text-xs dark:border-[#2E2C29] dark:bg-[#1A1918]"
                        />
                      </label>
                      <label className="block space-y-1 text-xs">
                        <span className="text-[#66625B] dark:text-[#9C9890]">Date</span>
                        <input
                          type="date"
                          value={draftExpenseDate}
                          onChange={(e) => setDraftExpenseDate(e.target.value)}
                          className="w-full rounded-[4px] border border-[#DBD8D0] bg-[#FCFBF8] px-2 py-1.5 font-mono text-xs dark:border-[#2E2C29] dark:bg-[#1A1918]"
                        />
                      </label>
                      <label className="block space-y-1 text-xs">
                        <span className="text-[#66625B] dark:text-[#9C9890]">Amount (INR)</span>
                        <input
                          type="text"
                          inputMode="decimal"
                          value={draftExpenseRupees}
                          onChange={(e) => setDraftExpenseRupees(e.target.value)}
                          className="w-full rounded-[4px] border border-[#DBD8D0] bg-[#FCFBF8] px-2 py-1.5 text-right font-mono text-xs dark:border-[#2E2C29] dark:bg-[#1A1918]"
                        />
                      </label>
                    </>
                  ) : null}

                  {draftType === "invoice_timing_shift" ? (
                    <>
                      <label className="block space-y-1 text-xs sm:col-span-2">
                        <span className="text-[#66625B] dark:text-[#9C9890]">Open invoice</span>
                        <select
                          value={draftInvoiceId}
                          onChange={(e) => setDraftInvoiceId(e.target.value)}
                          className="w-full rounded-[4px] border border-[#DBD8D0] bg-[#FCFBF8] px-2 py-1.5 text-xs dark:border-[#2E2C29] dark:bg-[#1A1918]"
                        >
                          <option value="">Select open invoice...</option>
                          {openInvoices.map((inv) => (
                            <option key={inv.invoiceId} value={inv.invoiceId}>
                              {inv.invoiceNumber} · {inv.customerName} (
                              {formatInrFromPaise(inv.outstandingPaise)})
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="block space-y-1 text-xs">
                        <span className="text-[#66625B] dark:text-[#9C9890]">
                          Shift (− earlier / + late)
                        </span>
                        <input
                          type="number"
                          min={-56}
                          max={84}
                          value={draftShiftDays}
                          onChange={(e) => setDraftShiftDays(e.target.value)}
                          className="w-full rounded-[4px] border border-[#DBD8D0] bg-[#FCFBF8] px-2 py-1.5 font-mono text-xs dark:border-[#2E2C29] dark:bg-[#1A1918]"
                        />
                      </label>
                    </>
                  ) : null}
                </div>

                <button
                  type="button"
                  onClick={handleAddAssumption}
                  className="inline-flex items-center gap-1 rounded-[4px] border border-[#DBD8D0] bg-[#FCFBF8] px-3 py-1.5 text-xs font-medium text-[#171614] hover:border-[#171614] dark:border-[#2E2C29] dark:bg-[#1A1918] dark:text-[#EDEBE6] dark:hover:border-[#EDEBE6]"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Add assumption</span>
                </button>
              </div>
            ) : null}

            {/* Current Assumptions List */}
            <div className="space-y-2">
              <p className="font-mono text-[10px] uppercase tracking-wider text-[#66625B] dark:text-[#9C9890]">
                Assumptions ({assumptions.length})
              </p>
              {assumptions.length === 0 ? (
                <p className="text-xs text-[#66625B] dark:text-[#9C9890]">
                  No assumptions added yet.
                </p>
              ) : (
                <ul className="space-y-1.5">
                  {assumptions.map((a, idx) => (
                    <li
                      key={idx}
                      className="flex items-center justify-between gap-2 rounded-[4px] border border-[#DBD8D0] bg-[#F4F3EF] px-3 py-2 text-xs dark:border-[#2E2C29] dark:bg-[#121110]"
                    >
                      <span>
                        {a.type === "customer_delay"
                          ? `Customer "${customerMap.get(a.customerId)?.name ?? "Selected"}" pays ${a.delayDays} day(s) late`
                          : a.type === "one_time_expense"
                            ? `One-time expense "${a.label}": ${formatInrFromPaise(a.amountPaise)} on ${formatHumanDate(a.date)}`
                            : `Invoice ${invoiceMap.get(a.invoiceId)?.invoiceNumber ?? "Selected"} ${a.shiftDays < 0 ? `${Math.abs(a.shiftDays)}d earlier` : `${a.shiftDays}d later`}`}
                      </span>
                      {canEdit ? (
                        <button
                          type="button"
                          onClick={() => setAssumptions((prev) => prev.filter((_, i) => i !== idx))}
                          className="text-[11px] font-medium text-[#DC2626] hover:underline dark:text-[#EF4444]"
                        >
                          Remove
                        </button>
                      ) : null}
                    </li>
                  ))}
                </ul>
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

            {notice ? (
              <div className="rounded-[4px] border border-[#DBD8D0] bg-[#F4F3EF] px-3 py-2 text-xs text-[#171614] dark:border-[#2E2C29] dark:bg-[#121110] dark:text-[#EDEBE6]">
                {notice}
              </div>
            ) : null}

            <div className="flex flex-wrap items-center gap-2 border-t border-[#DBD8D0] pt-3 dark:border-[#2E2C29]">
              {canEdit ? (
                <button
                  type="button"
                  disabled={busyAction !== "idle"}
                  onClick={() => void handleSave()}
                  className="inline-flex items-center gap-1.5 rounded-[4px] border border-[#DBD8D0] bg-[#F4F3EF] px-3.5 py-2 text-xs font-medium text-[#171614] hover:border-[#171614] disabled:opacity-50 dark:border-[#2E2C29] dark:bg-[#121110] dark:text-[#EDEBE6] dark:hover:border-[#EDEBE6]"
                >
                  {busyAction === "saving" ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Save className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>{selectedScenario ? "Save changes" : "Save scenario"}</span>
                </button>
              ) : null}

              <button
                type="button"
                disabled={busyAction !== "idle" || assumptions.length === 0}
                onClick={() => void handleRun()}
                className="inline-flex items-center gap-1.5 rounded-[4px] bg-[#171614] px-3.5 py-2 text-xs font-medium text-[#FCFBF8] disabled:opacity-50 dark:bg-[#EDEBE6] dark:text-[#121110]"
              >
                {busyAction === "running" ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Play className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>{busyAction === "running" ? "Running simulation..." : "Run scenario"}</span>
              </button>
            </div>
          </section>

          {/* Baseline vs Scenario Comparison */}
          {activeResult ? (
            <section className="space-y-4 rounded-[4px] border border-[#DBD8D0] bg-[#FCFBF8] p-4 sm:p-5 dark:border-[#2E2C29] dark:bg-[#1A1918]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-display text-base font-semibold text-[#171614] dark:text-[#EDEBE6]">
                    Baseline vs scenario comparison
                  </h2>
                  <p className="font-mono text-[10px] text-[#66625B] dark:text-[#9C9890]">
                    As of {formatHumanDate(activeResult.comparison.asOfDate)} ·{" "}
                    {activeResult.comparison.simulations.toLocaleString("en-IN")} Monte Carlo paths
                    (estimates, not guaranteed outcomes)
                  </p>
                </div>
              </div>

              {isStaleResult ? (
                <div className="flex items-start gap-2 rounded-[4px] border border-[#D97706]/40 bg-[#D97706]/5 p-3 text-xs text-[#D97706] dark:text-[#F59E0B]">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>
                    Ledger data has changed (v{activeResult.dataVersion} → v{currentDataVersion})
                    since this scenario was last run. Click &ldquo;Run scenario&rdquo; to refresh.
                  </span>
                </div>
              ) : null}

              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-[4px] border border-[#DBD8D0] bg-[#F4F3EF] p-3 dark:border-[#2E2C29] dark:bg-[#121110]">
                  <p className="font-mono text-[10px] uppercase tracking-wider text-[#66625B] dark:text-[#9C9890]">
                    Ending cash (P50)
                  </p>
                  <p className="mt-1 font-mono text-base font-semibold tabular-nums">
                    {formatInrFromPaise(activeResult.comparison.scenario.expectedEndingCashPaise)}
                  </p>
                  <p className="mt-0.5 font-mono text-[11px] text-[#66625B] dark:text-[#9C9890]">
                    Base:{" "}
                    {formatInrFromPaise(activeResult.comparison.baseline.expectedEndingCashPaise)} (
                    {formatSignedInr(activeResult.comparison.deltas.endingCashDeltaPaise)})
                  </p>
                </div>

                <div className="rounded-[4px] border border-[#DBD8D0] bg-[#F4F3EF] p-3 dark:border-[#2E2C29] dark:bg-[#121110]">
                  <p className="font-mono text-[10px] uppercase tracking-wider text-[#66625B] dark:text-[#9C9890]">
                    Min projected cash (P50)
                  </p>
                  <p className="mt-1 font-mono text-base font-semibold tabular-nums">
                    {formatInrFromPaise(activeResult.comparison.scenario.minProjectedP50Paise)}
                  </p>
                  <p className="mt-0.5 font-mono text-[11px] text-[#66625B] dark:text-[#9C9890]">
                    Base:{" "}
                    {formatInrFromPaise(activeResult.comparison.baseline.minProjectedP50Paise)} (
                    {formatSignedInr(activeResult.comparison.deltas.minP50DeltaPaise)})
                  </p>
                </div>

                <div className="rounded-[4px] border border-[#DBD8D0] bg-[#F4F3EF] p-3 dark:border-[#2E2C29] dark:bg-[#121110]">
                  <p className="font-mono text-[10px] uppercase tracking-wider text-[#66625B] dark:text-[#9C9890]">
                    Buffer breach risk
                  </p>
                  <p className="mt-1 font-mono text-base font-semibold tabular-nums">
                    {formatPct(activeResult.comparison.scenario.horizonBreachProbability)}
                  </p>
                  <p className="mt-0.5 font-mono text-[11px] text-[#66625B] dark:text-[#9C9890]">
                    Base: {formatPct(activeResult.comparison.baseline.horizonBreachProbability)} (
                    {activeResult.comparison.deltas.breachProbabilityDelta >= 0 ? "+" : ""}
                    {(activeResult.comparison.deltas.breachProbabilityDelta * 100).toFixed(1)} pp)
                  </p>
                </div>

                <div className="rounded-[4px] border border-[#DBD8D0] bg-[#F4F3EF] p-3 dark:border-[#2E2C29] dark:bg-[#121110]">
                  <p className="font-mono text-[10px] uppercase tracking-wider text-[#66625B] dark:text-[#9C9890]">
                    Expected shortfall
                  </p>
                  <p className="mt-1 font-mono text-base font-semibold tabular-nums">
                    {formatInrFromPaise(activeResult.comparison.scenario.expectedShortfallPaise)}
                  </p>
                  <p className="mt-0.5 font-mono text-[11px] text-[#66625B] dark:text-[#9C9890]">
                    Base:{" "}
                    {formatInrFromPaise(activeResult.comparison.baseline.expectedShortfallPaise)} (
                    {formatSignedInr(activeResult.comparison.deltas.expectedShortfallDeltaPaise)})
                  </p>
                </div>
              </div>

              {activeResult.comparison.explanations.length > 0 ||
              activeResult.comparison.warnings.length > 0 ? (
                <div className="rounded-[4px] border border-[#DBD8D0] bg-[#F4F3EF] p-3 text-xs dark:border-[#2E2C29] dark:bg-[#121110]">
                  <p className="font-mono text-[10px] uppercase tracking-wider text-[#66625B] dark:text-[#9C9890]">
                    Drivers of difference
                  </p>
                  <ul className="mt-1.5 space-y-1">
                    {activeResult.comparison.explanations.map((line, idx) => (
                      <li key={`exp-${idx}`}>• {line}</li>
                    ))}
                    {activeResult.comparison.warnings.map((warn, idx) => (
                      <li key={`warn-${idx}`} className="text-[#D97706] dark:text-[#F59E0B]">
                        • {warn}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              <div className="overflow-x-auto">
                <table className="w-full min-w-[600px] border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#DBD8D0] font-mono text-[10px] uppercase tracking-wider text-[#66625B] dark:border-[#2E2C29] dark:text-[#9C9890]">
                      <th className="py-2 pr-2 font-medium">Week</th>
                      <th className="py-2 px-2 font-medium">Date</th>
                      <th className="py-2 px-2 text-right font-medium">Baseline P50</th>
                      <th className="py-2 px-2 text-right font-medium">Scenario P50</th>
                      <th className="py-2 px-2 text-right font-medium">Delta</th>
                      <th className="py-2 pl-2 text-right font-medium">Breach risk</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#DBD8D0]/60 dark:divide-[#2E2C29]/60">
                    {activeResult.comparison.weeklyComparison.map((row) => (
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
                        <td
                          className={`py-2 px-2 text-right font-mono tabular-nums ${
                            row.deltaP50Paise > 0
                              ? "text-[#16A34A] dark:text-[#22C55E]"
                              : row.deltaP50Paise < 0
                                ? "text-[#DC2626] dark:text-[#EF4444]"
                                : "text-[#66625B] dark:text-[#9C9890]"
                          }`}
                        >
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
          ) : null}
        </div>
      </div>
    </div>
  );
}
