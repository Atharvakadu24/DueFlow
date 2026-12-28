"use client";

import { useState } from "react";
import {
  getCanonicalFieldsForEntity,
  type ImportEntityType,
  type ImportPreviewResult,
} from "@dueflow/importer";
import {
  commitImportAction,
  createImportUploadAction,
  previewImportAction,
  type CommitImportResponse,
} from "@/app/actions/imports";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { resolveNormalizedUploadContentType } from "@/lib/imports/schemas";

const ENTITY_OPTIONS: readonly { readonly value: ImportEntityType; readonly label: string }[] = [
  { value: "customers", label: "Customers" },
  { value: "invoices", label: "Invoices" },
  { value: "payments", label: "Payments & Receipts" },
  { value: "bills", label: "Bills & Payables" },
];

const MAX_BYTES = 5 * 1024 * 1024;

import { formatHumanDate, formatInrFromPaise } from "@/lib/format";

export function ImportWorkbench() {
  const [entityType, setEntityType] = useState<ImportEntityType>("invoices");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [batchId, setBatchId] = useState<string | null>(null);
  const [fileName, setFileName] = useState<string>("");
  const [preview, setPreview] = useState<ImportPreviewResult | null>(null);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [confirmed, setConfirmed] = useState(false);
  const [idempotencyKey, setIdempotencyKey] = useState<string>("");
  const [commitResult, setCommitResult] = useState<CommitImportResponse | null>(null);
  const [busyStep, setBusyStep] = useState<"idle" | "uploading" | "validating" | "committing">(
    "idle",
  );
  const [error, setError] = useState<string | null>(null);

  async function handleUploadAndPreview() {
    if (!selectedFile) {
      setError("Choose a .csv or .xlsx file first.");
      return;
    }
    if (selectedFile.size === 0 || selectedFile.size > MAX_BYTES) {
      setError("File must be non-empty and at most 5 MB.");
      return;
    }

    setError(null);
    setCommitResult(null);
    setConfirmed(false);
    setBusyStep("uploading");

    const uploadInit = await createImportUploadAction({
      fileName: selectedFile.name,
      fileSizeBytes: selectedFile.size,
      entityType,
    });

    if (!uploadInit.ok) {
      setBusyStep("idle");
      setError(uploadInit.error);
      return;
    }

    const supabase = createSupabaseBrowserClient();
    const { error: storageError } = await supabase.storage
      .from("imports")
      .uploadToSignedUrl(uploadInit.data.storagePath, uploadInit.data.token, selectedFile, {
        contentType: resolveNormalizedUploadContentType(selectedFile.name),
      });

    if (storageError) {
      setBusyStep("idle");
      setError("Could not upload file to private storage.");
      return;
    }

    setBusyStep("validating");
    const previewRes = await previewImportAction({ batchId: uploadInit.data.batchId });
    setBusyStep("idle");

    if (!previewRes.ok) {
      setError(previewRes.error);
      return;
    }

    setBatchId(previewRes.data.batchId);
    setFileName(previewRes.data.fileName);
    setPreview(previewRes.data.preview);
    setMapping({ ...previewRes.data.preview.mapping });
    setIdempotencyKey(crypto.randomUUID());
  }

  async function handleRevalidateMapping() {
    if (!batchId) return;
    setError(null);
    setConfirmed(false);
    setBusyStep("validating");

    const previewRes = await previewImportAction({ batchId, mapping });
    setBusyStep("idle");

    if (!previewRes.ok) {
      setError(previewRes.error);
      return;
    }

    setPreview(previewRes.data.preview);
    setMapping({ ...previewRes.data.preview.mapping });
  }

  async function handleCommit() {
    if (!batchId || !preview || !confirmed || !idempotencyKey) {
      return;
    }
    setError(null);
    setBusyStep("committing");

    const res = await commitImportAction({
      batchId,
      confirm: true,
      idempotencyKey,
    });

    setBusyStep("idle");
    if (!res.ok) {
      setError(res.error);
      return;
    }

    setCommitResult(res.data);
  }

  const isBusy = busyStep !== "idle";

  return (
    <div className="space-y-6">
      <section className="rounded-[4px] border border-[#DBD8D0] bg-[#FCFBF8] p-6 dark:border-[#2E2C29] dark:bg-[#1A1918]">
        <h2 className="font-display text-base font-semibold text-[#171614] dark:text-[#EDEBE6]">
          1. Upload CSV or Excel file
        </h2>
        <p className="mt-1 text-sm text-[#66625B] dark:text-[#9C9890]">
          Files upload directly to private organisation-scoped storage (max 5 MB, 10,000 rows).
        </p>

        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <div>
            <label
              htmlFor="import-entity"
              className="block font-mono text-[11px] font-medium uppercase tracking-wide text-[#66625B] dark:text-[#9C9890]"
            >
              Import type
            </label>
            <select
              id="import-entity"
              value={entityType}
              disabled={isBusy}
              onChange={(e) => {
                setEntityType(e.target.value as ImportEntityType);
                setPreview(null);
                setMapping({});
                setBatchId(null);
                setConfirmed(false);
                setCommitResult(null);
                setError(null);
              }}
              className="mt-1.5 w-full rounded-[4px] border border-[#DBD8D0] bg-[#FCFBF8] px-3 py-2 text-sm text-[#171614] focus:border-[#8A5A00] focus:outline-none dark:border-[#2E2C29] dark:bg-[#121110] dark:text-[#EDEBE6] dark:focus:border-[#E8A317]"
            >
              {ENTITY_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="import-file"
              className="block font-mono text-[11px] font-medium uppercase tracking-wide text-[#66625B] dark:text-[#9C9890]"
            >
              File (.csv or .xlsx)
            </label>
            <input
              id="import-file"
              type="file"
              accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              disabled={isBusy}
              onChange={(e) => {
                setSelectedFile(e.target.files?.[0] ?? null);
                setPreview(null);
                setMapping({});
                setBatchId(null);
                setConfirmed(false);
                setCommitResult(null);
                setError(null);
              }}
              className="mt-1.5 block w-full text-sm text-[#66625B] file:mr-3 file:rounded-[4px] file:border file:border-[#DBD8D0] file:bg-[#F4F3EF] file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-[#171614] hover:file:bg-[#DBD8D0]/40 dark:text-[#9C9890] dark:file:border-[#2E2C29] dark:file:bg-[#121110] dark:file:text-[#EDEBE6] dark:hover:file:bg-[#2E2C29]/60"
            />
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={isBusy || !selectedFile}
            onClick={handleUploadAndPreview}
            className="rounded-[4px] bg-[#171614] px-4 py-2 text-sm font-semibold text-[#FCFBF8] transition hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#171614] disabled:cursor-not-allowed disabled:opacity-50 dark:bg-[#EDEBE6] dark:text-[#121110] dark:focus-visible:outline-[#EDEBE6]"
          >
            {busyStep === "uploading"
              ? "Uploading..."
              : busyStep === "validating"
                ? "Validating..."
                : "Upload & Preview"}
          </button>
          {selectedFile ? (
            <span className="font-mono text-xs text-[#66625B] dark:text-[#9C9890]">
              {selectedFile.name} ({(selectedFile.size / 1024).toFixed(1)} KB)
            </span>
          ) : null}
        </div>
      </section>

      {error ? (
        <div
          role="alert"
          className="rounded-[4px] border border-[#B3261E]/40 bg-[#B3261E]/10 px-4 py-3 text-sm text-[#B3261E] dark:border-[#EF6A54]/40 dark:bg-[#EF6A54]/10 dark:text-[#EF6A54]"
        >
          {error}
        </div>
      ) : null}

      {preview ? (
        <section className="space-y-6 rounded-[4px] border border-[#DBD8D0] bg-[#FCFBF8] p-6 dark:border-[#2E2C29] dark:bg-[#1A1918]">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#DBD8D0] pb-4 dark:border-[#2E2C29]">
            <div>
              <h2 className="font-display text-base font-semibold text-[#171614] dark:text-[#EDEBE6]">
                2. Validation &amp; Preview
              </h2>
              <p className="mt-1 text-sm text-[#66625B] dark:text-[#9C9890]">
                File{" "}
                <span className="font-mono font-medium text-[#171614] dark:text-[#EDEBE6]">
                  {fileName}
                </span>{" "}
                · Type{" "}
                <span className="font-medium text-[#171614] dark:text-[#EDEBE6]">
                  {preview.entityType}
                </span>{" "}
                ({preview.format.toUpperCase()})
              </p>
            </div>
            <button
              type="button"
              disabled={isBusy}
              onClick={handleRevalidateMapping}
              className="rounded-[4px] border border-[#DBD8D0] px-3 py-1.5 text-sm font-medium text-[#171614] transition hover:bg-[#F4F3EF] disabled:opacity-50 dark:border-[#2E2C29] dark:text-[#EDEBE6] dark:hover:bg-[#121110]"
            >
              Re-validate mapping
            </button>
          </div>

          <div className="grid divide-y divide-[#DBD8D0] border border-[#DBD8D0] sm:grid-cols-4 sm:divide-x sm:divide-y-0 dark:divide-[#2E2C29] dark:border-[#2E2C29]">
            <div className="p-3">
              <p className="font-mono text-[11px] uppercase tracking-wider text-[#66625B] dark:text-[#9C9890]">
                Valid rows
              </p>
              <p className="mt-1 inline-block border-b-4 border-double border-[#DBD8D0] pb-0.5 font-mono text-xl font-semibold tabular-nums text-[#2F6B45] dark:border-[#2E2C29] dark:text-[#8DBB76]">
                {preview.validRows.length}
              </p>
            </div>
            <div className="p-3">
              <p className="font-mono text-[11px] uppercase tracking-wider text-[#66625B] dark:text-[#9C9890]">
                Invalid rows
              </p>
              <p className="mt-1 inline-block border-b-4 border-double border-[#DBD8D0] pb-0.5 font-mono text-xl font-semibold tabular-nums text-[#B3261E] dark:border-[#2E2C29] dark:text-[#EF6A54]">
                {preview.invalidRows.length}
              </p>
            </div>
            <div className="p-3">
              <p className="font-mono text-[11px] uppercase tracking-wider text-[#66625B] dark:text-[#9C9890]">
                Warnings
              </p>
              <p className="mt-1 inline-block border-b-4 border-double border-[#DBD8D0] pb-0.5 font-mono text-xl font-semibold tabular-nums text-[#8A5A00] dark:border-[#2E2C29] dark:text-[#E8A317]">
                {preview.warnings.length}
              </p>
            </div>
            <div className="p-3">
              <p className="font-mono text-[11px] uppercase tracking-wider text-[#66625B] dark:text-[#9C9890]">
                Duplicates detected
              </p>
              <p className="mt-1 inline-block border-b-4 border-double border-[#DBD8D0] pb-0.5 font-mono text-xl font-semibold tabular-nums text-[#171614] dark:border-[#2E2C29] dark:text-[#EDEBE6]">
                {preview.duplicateRowNumbers.length}
              </p>
            </div>
          </div>

          <div>
            <h3 className="font-display text-sm font-semibold text-[#171614] dark:text-[#EDEBE6]">
              Column mapping
            </h3>
            <div className="mt-2 grid gap-3 sm:grid-cols-3">
              {getCanonicalFieldsForEntity(preview.entityType).map((canonicalField) => {
                const selectedHeader = mapping[canonicalField] ?? "";
                return (
                  <div key={`${batchId ?? "preview"}-${canonicalField}`}>
                    <label
                      htmlFor={`map-${canonicalField}`}
                      className="block font-mono text-xs font-medium text-[#66625B] dark:text-[#9C9890]"
                    >
                      {canonicalField}
                    </label>
                    <select
                      id={`map-${canonicalField}`}
                      value={selectedHeader}
                      disabled={isBusy}
                      onChange={(e) =>
                        setMapping((prev) => ({ ...prev, [canonicalField]: e.target.value }))
                      }
                      className="mt-1 w-full rounded-[4px] border border-[#DBD8D0] bg-[#FCFBF8] px-2.5 py-1.5 text-sm text-[#171614] focus:border-[#8A5A00] focus:outline-none dark:border-[#2E2C29] dark:bg-[#121110] dark:text-[#EDEBE6] dark:focus:border-[#E8A317]"
                    >
                      <option value="">(Unmapped)</option>
                      {preview.headers.map((header) => (
                        <option key={header} value={header}>
                          {header}
                        </option>
                      ))}
                    </select>
                  </div>
                );
              })}
            </div>
          </div>

          {preview.invalidRows.length > 0 ? (
            <div>
              <h3 className="font-display text-sm font-semibold text-[#B3261E] dark:text-[#EF6A54]">
                Invalid rows ({preview.invalidRows.length})
              </h3>
              <ul className="mt-2 max-h-48 space-y-1 overflow-y-auto rounded-[4px] border border-[#B3261E]/40 bg-[#B3261E]/10 p-3 text-xs text-[#B3261E] dark:border-[#EF6A54]/40 dark:bg-[#EF6A54]/10 dark:text-[#EF6A54]">
                {preview.invalidRows.slice(0, 100).map((issue, idx) => (
                  <li key={`${issue.rowNumber}-${idx}`}>
                    Row {issue.rowNumber}
                    {issue.field ? ` (${issue.field})` : ""}: {issue.message}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {preview.warnings.length > 0 ? (
            <div>
              <h3 className="font-display text-sm font-semibold text-[#8A5A00] dark:text-[#E8A317]">
                Warnings ({preview.warnings.length})
              </h3>
              <ul className="mt-2 max-h-40 space-y-1 overflow-y-auto rounded-[4px] border border-[#8A5A00]/40 bg-[#8A5A00]/10 p-3 text-xs text-[#171614] dark:border-[#E8A317]/40 dark:bg-[#E8A317]/10 dark:text-[#EDEBE6]">
                {preview.warnings.slice(0, 100).map((issue, idx) => (
                  <li key={`${issue.rowNumber}-${idx}`}>
                    Row {issue.rowNumber}
                    {issue.field ? ` (${issue.field})` : ""}: {issue.message}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {preview.validRows.length > 0 ? (
            <div>
              <h3 className="font-display text-sm font-semibold text-[#171614] dark:text-[#EDEBE6]">
                Valid rows preview (showing up to 25 of {preview.validRows.length})
              </h3>
              <div className="mt-2 overflow-x-auto rounded-[4px] border border-[#DBD8D0] dark:border-[#2E2C29]">
                <table className="min-w-full divide-y divide-[#DBD8D0] text-left text-xs dark:divide-[#2E2C29]">
                  <thead className="bg-[#F4F3EF] font-mono text-[11px] uppercase tracking-wider text-[#66625B] dark:bg-[#121110] dark:text-[#9C9890]">
                    <tr>
                      <th className="px-3 py-2 font-medium">Row</th>
                      <th className="px-3 py-2 font-medium">Details</th>
                      <th className="px-3 py-2 text-right font-medium">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#DBD8D0] bg-[#FCFBF8] text-[#171614] dark:divide-[#2E2C29] dark:bg-[#1A1918] dark:text-[#EDEBE6]">
                    {preview.validRows.slice(0, 25).map((row) => (
                      <tr key={row.rowNumber}>
                        <td className="px-3 py-2 font-mono tabular-nums text-[#66625B] dark:text-[#9C9890]">
                          {row.rowNumber}
                        </td>
                        <td className="px-3 py-2">
                          {"invoiceNumber" in row && "issueDate" in row
                            ? `${row.invoiceNumber} · ${row.customerRefOrName} · ${formatHumanDate(row.issueDate)} → ${formatHumanDate(row.dueDate)}`
                            : "paymentDate" in row
                              ? `${row.customerRefOrName} · ${formatHumanDate(row.paymentDate)}${row.invoiceNumber ? ` · ${row.invoiceNumber}` : " · On-account"}`
                              : "vendorName" in row
                                ? `${row.vendorName} · Due ${formatHumanDate(row.dueDate)}`
                                : `${row.name} · Terms ${row.creditTermsDays}d`}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums">
                          {"amountPaise" in row ? formatInrFromPaise(row.amountPaise) : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : null}

          <div className="rounded-[4px] border border-[#DBD8D0] bg-[#F4F3EF] p-4 dark:border-[#2E2C29] dark:bg-[#121110]">
            <h3 className="font-display text-sm font-semibold text-[#171614] dark:text-[#EDEBE6]">
              3. Confirm &amp; Commit
            </h3>
            <p className="mt-1 text-xs text-[#66625B] dark:text-[#9C9890]">
              Only valid rows are committed atomically. Manually edited records are never
              overwritten, and on-account payments are FIFO-allocated as estimated allocations.
            </p>
            <label className="mt-3 flex items-center gap-2 text-sm text-[#171614] dark:text-[#EDEBE6]">
              <input
                type="checkbox"
                checked={confirmed}
                disabled={isBusy || preview.validRows.length === 0 || commitResult !== null}
                onChange={(e) => setConfirmed(e.target.checked)}
                className="h-4 w-4 rounded-[4px] border-[#DBD8D0] accent-[#8A5A00] dark:border-[#2E2C29] dark:accent-[#E8A317]"
              />
              I have reviewed the preview and confirm writing {preview.validRows.length} valid rows.
            </label>
            <div className="mt-3">
              <button
                type="button"
                disabled={
                  isBusy || !confirmed || preview.validRows.length === 0 || commitResult !== null
                }
                onClick={handleCommit}
                className="rounded-[4px] bg-[#171614] px-4 py-2 text-sm font-semibold text-[#FCFBF8] transition hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#171614] disabled:cursor-not-allowed disabled:opacity-50 dark:bg-[#EDEBE6] dark:text-[#121110] dark:focus-visible:outline-[#EDEBE6]"
              >
                {busyStep === "committing" ? "Committing..." : "Commit Import"}
              </button>
            </div>
          </div>

          {commitResult ? (
            <div className="rounded-[4px] border border-[#2F6B45]/40 bg-[#2F6B45]/10 p-4 text-sm text-[#2F6B45] dark:border-[#8DBB76]/40 dark:bg-[#8DBB76]/10 dark:text-[#8DBB76]">
              <p className="font-semibold">
                Import{" "}
                {commitResult.idempotentReplay ? "already committed (idempotent)" : "committed"}
              </p>
              <p className="mt-1 font-mono text-xs">
                Applied rows: {commitResult.appliedCount} · Skipped: {commitResult.skippedCount} ·
                Estimated allocations: {commitResult.estimatedAllocations}
              </p>
            </div>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
