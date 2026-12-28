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

function formatPaiseAsInr(paise: number): string {
  const rupees = paise / 100;
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(rupees);
}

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
      <section className="rounded-xl border border-neutral-200 bg-white p-6 shadow-xs">
        <h2 className="text-base font-semibold text-neutral-900">1. Upload CSV or Excel file</h2>
        <p className="mt-1 text-sm text-neutral-600">
          Files upload directly to private organisation-scoped storage (max 5 MB, 10,000 rows).
        </p>

        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <div>
            <label
              htmlFor="import-entity"
              className="block text-xs font-medium uppercase tracking-wide text-neutral-600"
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
              className="mt-1.5 w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900"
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
              className="block text-xs font-medium uppercase tracking-wide text-neutral-600"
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
              className="mt-1.5 block w-full text-sm text-neutral-700 file:mr-3 file:rounded-lg file:border file:border-neutral-300 file:bg-neutral-50 file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-neutral-800 hover:file:bg-neutral-100"
            />
          </div>
        </div>

        <div className="mt-4 flex items-center gap-3">
          <button
            type="button"
            disabled={isBusy || !selectedFile}
            onClick={handleUploadAndPreview}
            className="rounded-lg bg-neutral-900 px-4 py-2 text-sm font-medium text-white hover:bg-neutral-800 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {busyStep === "uploading"
              ? "Uploading..."
              : busyStep === "validating"
                ? "Validating..."
                : "Upload & Preview"}
          </button>
          {selectedFile ? (
            <span className="text-xs text-neutral-600">
              {selectedFile.name} ({(selectedFile.size / 1024).toFixed(1)} KB)
            </span>
          ) : null}
        </div>
      </section>

      {error ? (
        <div
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
        >
          {error}
        </div>
      ) : null}

      {preview ? (
        <section className="space-y-6 rounded-xl border border-neutral-200 bg-white p-6 shadow-xs">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold text-neutral-900">2. Validation & Preview</h2>
              <p className="mt-1 text-sm text-neutral-600">
                File <span className="font-medium text-neutral-900">{fileName}</span> • Type{" "}
                <span className="font-medium text-neutral-900">{preview.entityType}</span> (
                {preview.format.toUpperCase()})
              </p>
            </div>
            <button
              type="button"
              disabled={isBusy}
              onClick={handleRevalidateMapping}
              className="rounded-lg border border-neutral-300 px-3 py-1.5 text-sm font-medium text-neutral-800 hover:bg-neutral-50 disabled:opacity-50"
            >
              Re-validate mapping
            </button>
          </div>

          <div className="grid gap-3 sm:grid-cols-4">
            <div className="rounded-lg border border-neutral-200 p-3">
              <p className="text-xs text-neutral-500">Valid rows</p>
              <p className="mt-1 text-xl font-semibold text-emerald-700">
                {preview.validRows.length}
              </p>
            </div>
            <div className="rounded-lg border border-neutral-200 p-3">
              <p className="text-xs text-neutral-500">Invalid rows</p>
              <p className="mt-1 text-xl font-semibold text-red-700">
                {preview.invalidRows.length}
              </p>
            </div>
            <div className="rounded-lg border border-neutral-200 p-3">
              <p className="text-xs text-neutral-500">Warnings</p>
              <p className="mt-1 text-xl font-semibold text-amber-700">{preview.warnings.length}</p>
            </div>
            <div className="rounded-lg border border-neutral-200 p-3">
              <p className="text-xs text-neutral-500">Duplicates detected</p>
              <p className="mt-1 text-xl font-semibold text-neutral-900">
                {preview.duplicateRowNumbers.length}
              </p>
            </div>
          </div>

          <div>
            <h3 className="text-sm font-semibold text-neutral-900">Column mapping</h3>
            <div className="mt-2 grid gap-3 sm:grid-cols-3">
              {getCanonicalFieldsForEntity(preview.entityType).map((canonicalField) => {
                const selectedHeader = mapping[canonicalField] ?? "";
                return (
                  <div key={`${batchId ?? "preview"}-${canonicalField}`}>
                    <label
                      htmlFor={`map-${canonicalField}`}
                      className="block text-xs font-medium text-neutral-600"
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
                      className="mt-1 w-full rounded-md border border-neutral-300 bg-white px-2.5 py-1.5 text-sm text-neutral-900"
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
              <h3 className="text-sm font-semibold text-red-800">
                Invalid rows ({preview.invalidRows.length})
              </h3>
              <ul className="mt-2 max-h-48 space-y-1 overflow-y-auto rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-900">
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
              <h3 className="text-sm font-semibold text-amber-800">
                Warnings ({preview.warnings.length})
              </h3>
              <ul className="mt-2 max-h-40 space-y-1 overflow-y-auto rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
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
              <h3 className="text-sm font-semibold text-neutral-900">
                Valid rows preview (showing up to 25 of {preview.validRows.length})
              </h3>
              <div className="mt-2 overflow-x-auto rounded-lg border border-neutral-200">
                <table className="min-w-full divide-y divide-neutral-200 text-left text-xs">
                  <thead className="bg-neutral-50 text-neutral-600">
                    <tr>
                      <th className="px-3 py-2 font-medium">Row</th>
                      <th className="px-3 py-2 font-medium">Details</th>
                      <th className="px-3 py-2 font-medium">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-200 bg-white text-neutral-800">
                    {preview.validRows.slice(0, 25).map((row) => (
                      <tr key={row.rowNumber}>
                        <td className="px-3 py-2 font-mono">{row.rowNumber}</td>
                        <td className="px-3 py-2">
                          {"invoiceNumber" in row && "issueDate" in row
                            ? `${row.invoiceNumber} • ${row.customerRefOrName} • ${row.issueDate} → ${row.dueDate}`
                            : "paymentDate" in row
                              ? `${row.customerRefOrName} • ${row.paymentDate}${row.invoiceNumber ? ` • ${row.invoiceNumber}` : " • On-account"}`
                              : "vendorName" in row
                                ? `${row.vendorName} • Due ${row.dueDate}`
                                : `${row.name} • Terms ${row.creditTermsDays}d`}
                        </td>
                        <td className="px-3 py-2 font-mono">
                          {"amountPaise" in row ? formatPaiseAsInr(row.amountPaise) : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : null}

          <div className="rounded-lg border border-neutral-200 bg-neutral-50 p-4">
            <h3 className="text-sm font-semibold text-neutral-900">3. Confirm & Commit</h3>
            <p className="mt-1 text-xs text-neutral-600">
              Only valid rows are committed atomically. Manually edited records are never
              overwritten, and on-account payments are FIFO-allocated as estimated allocations.
            </p>
            <label className="mt-3 flex items-center gap-2 text-sm text-neutral-800">
              <input
                type="checkbox"
                checked={confirmed}
                disabled={isBusy || preview.validRows.length === 0 || commitResult !== null}
                onChange={(e) => setConfirmed(e.target.checked)}
                className="h-4 w-4 rounded border-neutral-300"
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
                className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {busyStep === "committing" ? "Committing..." : "Commit Import"}
              </button>
            </div>
          </div>

          {commitResult ? (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
              <p className="font-semibold">
                Import{" "}
                {commitResult.idempotentReplay ? "already committed (idempotent)" : "committed"}
              </p>
              <p className="mt-1 text-xs">
                Applied rows: {commitResult.appliedCount} • Skipped: {commitResult.skippedCount} •
                Estimated allocations: {commitResult.estimatedAllocations}
              </p>
            </div>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
