"use client";

import { useState } from "react";
import { AlertTriangle, CheckCircle2, FileUp, Loader2, RefreshCw } from "lucide-react";
import {
  createBankStatementUploadAction,
  previewBankStatementAction,
  stageBankStatementAction,
  type PreviewBankStatementResponse,
  type StagedBankStatementResponse,
} from "@/app/actions/reconcile";
import { resolveNormalizedUploadContentType } from "@/lib/imports/schemas";
import type { SignedAmountConvention } from "@/lib/reconcile/schemas";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

const MAX_BYTES = 5 * 1024 * 1024;

const CANONICAL_BANK_FIELDS: readonly {
  readonly key: string;
  readonly label: string;
  readonly required?: boolean;
}[] = [
  { key: "txnDate", label: "Transaction date", required: true },
  { key: "description", label: "Description / narration", required: true },
  { key: "reference", label: "UTR / reference" },
  { key: "debit", label: "Debit amount" },
  { key: "credit", label: "Credit amount" },
  { key: "signedAmount", label: "Signed amount (if single column)" },
  { key: "balance", label: "Running balance" },
];

async function computeFileSha256Hex(file: File): Promise<string> {
  const buffer = await file.arrayBuffer();
  const digest = await crypto.subtle.digest("SHA-256", buffer);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

interface StatementUploadPanelProps {
  readonly canEdit: boolean;
  readonly onStaged: (result: StagedBankStatementResponse) => void;
}

export function StatementUploadPanel({ canEdit, onStaged }: StatementUploadPanelProps) {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [fileHashSha256, setFileHashSha256] = useState<string>("");
  const [storagePath, setStoragePath] = useState<string>("");
  const [previewData, setPreviewData] = useState<PreviewBankStatementResponse | null>(null);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [signedAmountConvention, setSignedAmountConvention] = useState<SignedAmountConvention>(
    "positive_credit_negative_debit",
  );
  const [confirmed, setConfirmed] = useState(false);
  const [busyStep, setBusyStep] = useState<
    "idle" | "hashing" | "uploading" | "previewing" | "staging"
  >("idle");
  const [error, setError] = useState<string | null>(null);
  const [stagedResult, setStagedResult] = useState<StagedBankStatementResponse | null>(null);

  if (!canEdit) {
    return (
      <div className="rounded-[4px] border border-[#DBD8D0] bg-[#FCFBF8] p-4 text-xs text-[#66625B] dark:border-[#2E2C29] dark:bg-[#1A1918] dark:text-[#9C9890]">
        Viewer access is read-only. Only owner or accounts roles can upload and stage bank
        statements.
      </div>
    );
  }

  async function handleUploadAndPreview() {
    if (!selectedFile) {
      setError("Select a .csv or .xlsx bank statement first.");
      return;
    }
    if (!/\.(csv|xlsx)$/i.test(selectedFile.name)) {
      setError("Only .csv and .xlsx bank statements are supported.");
      return;
    }
    if (selectedFile.size === 0 || selectedFile.size > MAX_BYTES) {
      setError("File must be non-empty and 5 MB or smaller.");
      return;
    }

    setError(null);
    setStagedResult(null);
    setConfirmed(false);
    setBusyStep("hashing");

    let sha256 = "";
    try {
      sha256 = await computeFileSha256Hex(selectedFile);
    } catch {
      setBusyStep("idle");
      setError("Could not compute SHA-256 digest for the selected file.");
      return;
    }

    setBusyStep("uploading");
    const initRes = await createBankStatementUploadAction({
      fileName: selectedFile.name,
      fileSizeBytes: selectedFile.size,
      contentType: selectedFile.type,
      fileHashSha256: sha256,
    });

    if (!initRes.ok) {
      setBusyStep("idle");
      setError(initRes.error);
      return;
    }

    const supabase = createSupabaseBrowserClient();
    const { error: uploadError } = await supabase.storage
      .from("imports")
      .uploadToSignedUrl(initRes.data.storagePath, initRes.data.token, selectedFile, {
        contentType: resolveNormalizedUploadContentType(selectedFile.name),
      });

    if (uploadError) {
      setBusyStep("idle");
      setError("Could not upload bank statement to private storage.");
      return;
    }

    setFileHashSha256(sha256);
    setStoragePath(initRes.data.storagePath);
    setBusyStep("previewing");

    const previewRes = await previewBankStatementAction({
      statementId: initRes.data.statementId,
      storagePath: initRes.data.storagePath,
      fileName: selectedFile.name,
      fileHashSha256: sha256,
      signedAmountConvention,
    });

    setBusyStep("idle");
    if (!previewRes.ok) {
      setError(previewRes.error);
      return;
    }

    setPreviewData(previewRes.data);
    setMapping({ ...previewRes.data.preview.mapping });
  }

  async function handleRevalidateMapping() {
    if (!previewData || !storagePath || !fileHashSha256) return;
    setError(null);
    setConfirmed(false);
    setBusyStep("previewing");

    const res = await previewBankStatementAction({
      statementId: previewData.statementId,
      storagePath,
      fileName: previewData.fileName,
      fileHashSha256,
      columnMapping: mapping,
      signedAmountConvention,
    });

    setBusyStep("idle");
    if (!res.ok) {
      setError(res.error);
      return;
    }
    setPreviewData(res.data);
  }

  async function handleConfirmStage() {
    if (!previewData || !storagePath || !fileHashSha256 || !confirmed) return;
    setError(null);
    setBusyStep("staging");

    const res = await stageBankStatementAction({
      statementId: previewData.statementId,
      storagePath,
      fileName: previewData.fileName,
      fileHashSha256,
      sourceType: previewData.sourceType,
      columnMapping: mapping,
      signedAmountConvention,
    });

    setBusyStep("idle");
    if (!res.ok) {
      setError(res.error);
      return;
    }

    setStagedResult(res.data);
    setPreviewData(null);
    setSelectedFile(null);
    setConfirmed(false);
    onStaged(res.data);
  }

  const isBusy = busyStep !== "idle";
  const usesSignedAmount = Boolean(mapping.signedAmount);

  return (
    <section className="rounded-[4px] border border-[#DBD8D0] bg-[#FCFBF8] p-4 sm:p-5 dark:border-[#2E2C29] dark:bg-[#1A1918]">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-display text-base font-semibold text-[#171614] dark:text-[#EDEBE6]">
            Upload bank statement
          </h2>
          <p className="text-xs text-[#66625B] dark:text-[#9C9890]">
            CSV or Excel (.xlsx) up to 5 MB. Files are hashed (SHA-256) and stored privately per
            organisation.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="cursor-pointer rounded-[4px] border border-[#DBD8D0] bg-[#F4F3EF] px-3 py-1.5 text-xs font-medium text-[#171614] hover:border-[#171614] dark:border-[#2E2C29] dark:bg-[#121110] dark:text-[#EDEBE6] dark:hover:border-[#EDEBE6]">
            <span>{selectedFile ? selectedFile.name : "Choose CSV / XLSX"}</span>
            <input
              type="file"
              accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              className="sr-only"
              disabled={isBusy}
              onChange={(e) => {
                const file = e.target.files?.[0] ?? null;
                setSelectedFile(file);
                setPreviewData(null);
                setStagedResult(null);
                setError(null);
              }}
            />
          </label>

          <button
            type="button"
            disabled={!selectedFile || isBusy}
            onClick={() => void handleUploadAndPreview()}
            className="inline-flex items-center gap-1.5 rounded-[4px] bg-[#171614] px-3 py-1.5 text-xs font-medium text-[#FCFBF8] disabled:opacity-50 dark:bg-[#EDEBE6] dark:text-[#121110]"
          >
            {isBusy ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <FileUp className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>
              {busyStep === "hashing"
                ? "Hashing..."
                : busyStep === "uploading"
                  ? "Uploading..."
                  : busyStep === "previewing"
                    ? "Validating..."
                    : "Upload & preview"}
            </span>
          </button>
        </div>
      </div>

      {error ? (
        <div
          role="alert"
          className="mt-3 flex items-start gap-2 rounded-[4px] border border-[#DC2626]/40 bg-[#DC2626]/5 px-3 py-2 text-xs text-[#DC2626] dark:text-[#EF4444]"
        >
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      ) : null}

      {stagedResult ? (
        <div className="mt-3 flex items-start gap-2 rounded-[4px] border border-[#16A34A]/40 bg-[#16A34A]/5 px-3 py-2 text-xs text-[#16A34A] dark:text-[#22C55E]">
          <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>
            Staged {stagedResult.rowCount} transactions.
            {stagedResult.duplicateFingerprintCount > 0
              ? ` ${stagedResult.duplicateFingerprintCount} matched an existing transaction fingerprint and are flagged for review.`
              : ""}
            {stagedResult.invalidRowCount > 0
              ? ` ${stagedResult.invalidRowCount} invalid rows were skipped during staging.`
              : ""}
          </span>
        </div>
      ) : null}

      {previewData ? (
        <div className="mt-4 space-y-4 border-t border-[#DBD8D0] pt-4 dark:border-[#2E2C29]">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-[4px] border border-[#DBD8D0] bg-[#F4F3EF] p-2.5 dark:border-[#2E2C29] dark:bg-[#121110]">
              <p className="font-mono text-[10px] uppercase tracking-wider text-[#66625B] dark:text-[#9C9890]">
                Total rows
              </p>
              <p className="mt-0.5 font-mono text-base font-semibold tabular-nums">
                {previewData.preview.totalRows}
              </p>
            </div>
            <div className="rounded-[4px] border border-[#DBD8D0] bg-[#F4F3EF] p-2.5 dark:border-[#2E2C29] dark:bg-[#121110]">
              <p className="font-mono text-[10px] uppercase tracking-wider text-[#66625B] dark:text-[#9C9890]">
                Valid rows
              </p>
              <p className="mt-0.5 font-mono text-base font-semibold tabular-nums text-[#16A34A] dark:text-[#22C55E]">
                {previewData.preview.validRows.length}
              </p>
            </div>
            <div className="rounded-[4px] border border-[#DBD8D0] bg-[#F4F3EF] p-2.5 dark:border-[#2E2C29] dark:bg-[#121110]">
              <p className="font-mono text-[10px] uppercase tracking-wider text-[#66625B] dark:text-[#9C9890]">
                Invalid rows
              </p>
              <p className="mt-0.5 font-mono text-base font-semibold tabular-nums text-[#DC2626] dark:text-[#EF4444]">
                {previewData.preview.invalidRows.length}
              </p>
            </div>
            <div className="rounded-[4px] border border-[#DBD8D0] bg-[#F4F3EF] p-2.5 dark:border-[#2E2C29] dark:bg-[#121110]">
              <p className="font-mono text-[10px] uppercase tracking-wider text-[#66625B] dark:text-[#9C9890]">
                Warnings / duplicates
              </p>
              <p className="mt-0.5 font-mono text-base font-semibold tabular-nums text-[#D97706] dark:text-[#F59E0B]">
                {previewData.preview.warnings.length}
              </p>
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="font-mono text-[11px] uppercase tracking-wider text-[#66625B] dark:text-[#9C9890]">
                Column mapping
              </h3>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void handleRevalidateMapping()}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#171614] underline-offset-2 hover:underline dark:text-[#EDEBE6]"
              >
                <RefreshCw className="h-3 w-3" aria-hidden="true" />
                <span>Re-validate mapping</span>
              </button>
            </div>

            <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
              {CANONICAL_BANK_FIELDS.map((field) => (
                <label key={field.key} className="block space-y-1 text-xs">
                  <span className="text-[#66625B] dark:text-[#9C9890]">
                    {field.label}
                    {field.required ? " *" : ""}
                  </span>
                  <select
                    value={mapping[field.key] ?? ""}
                    disabled={isBusy}
                    onChange={(e) => {
                      const val = e.target.value;
                      setMapping((prev) => {
                        if (val) {
                          return { ...prev, [field.key]: val };
                        }
                        return Object.fromEntries(
                          Object.entries(prev).filter(([k]) => k !== field.key),
                        );
                      });
                    }}
                    className="w-full rounded-[4px] border border-[#DBD8D0] bg-[#F4F3EF] px-2 py-1.5 text-xs text-[#171614] dark:border-[#2E2C29] dark:bg-[#121110] dark:text-[#EDEBE6]"
                  >
                    <option value="">Unmapped</option>
                    {previewData.preview.headers.map((header) => (
                      <option key={header} value={header}>
                        {header}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </div>

            {usesSignedAmount ? (
              <div className="rounded-[4px] border border-[#DBD8D0] bg-[#F4F3EF] p-3 dark:border-[#2E2C29] dark:bg-[#121110]">
                <label className="block space-y-1 text-xs">
                  <span className="font-medium text-[#171614] dark:text-[#EDEBE6]">
                    Signed amount convention
                  </span>
                  <select
                    value={signedAmountConvention}
                    disabled={isBusy}
                    onChange={(e) =>
                      setSignedAmountConvention(e.target.value as SignedAmountConvention)
                    }
                    className="w-full max-w-md rounded-[4px] border border-[#DBD8D0] bg-[#FCFBF8] px-2 py-1.5 text-xs dark:border-[#2E2C29] dark:bg-[#1A1918]"
                  >
                    <option value="positive_credit_negative_debit">
                      Positive = Credit (incoming), Negative = Debit (outgoing)
                    </option>
                    <option value="positive_debit_negative_credit">
                      Positive = Debit (outgoing), Negative = Credit (incoming)
                    </option>
                  </select>
                </label>
              </div>
            ) : null}
          </div>

          {previewData.preview.invalidRows.length > 0 ? (
            <div className="rounded-[4px] border border-[#DC2626]/30 bg-[#DC2626]/5 p-3">
              <p className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[#DC2626] dark:text-[#EF4444]">
                Row-level validation errors ({previewData.preview.invalidRows.length})
              </p>
              <ul className="mt-1.5 max-h-32 space-y-1 overflow-y-auto text-xs text-[#171614] dark:text-[#EDEBE6]">
                {previewData.preview.invalidRows.slice(0, 20).map((issue, idx) => (
                  <li key={`${issue.rowNumber}-${idx}`}>
                    <span className="font-mono">Row {issue.rowNumber}:</span> {issue.message}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {previewData.preview.warnings.length > 0 ? (
            <div className="rounded-[4px] border border-[#D97706]/30 bg-[#D97706]/5 p-3">
              <p className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[#D97706] dark:text-[#F59E0B]">
                Warnings &amp; potential duplicates ({previewData.preview.warnings.length})
              </p>
              <ul className="mt-1.5 max-h-32 space-y-1 overflow-y-auto text-xs text-[#171614] dark:text-[#EDEBE6]">
                {previewData.preview.warnings.slice(0, 20).map((issue, idx) => (
                  <li key={`${issue.rowNumber}-${idx}`}>
                    <span className="font-mono">Row {issue.rowNumber}:</span> {issue.message}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          <div className="flex flex-col gap-3 border-t border-[#DBD8D0] pt-3 sm:flex-row sm:items-center sm:justify-between dark:border-[#2E2C29]">
            <label className="flex items-start gap-2 text-xs text-[#171614] dark:text-[#EDEBE6]">
              <input
                type="checkbox"
                checked={confirmed}
                disabled={isBusy || previewData.preview.validRows.length === 0}
                onChange={(e) => setConfirmed(e.target.checked)}
                className="mt-0.5 h-3.5 w-3.5 rounded border-[#DBD8D0]"
              />
              <span>
                I have reviewed the column mapping and validation results and want to stage{" "}
                <strong className="font-mono">{previewData.preview.validRows.length}</strong> valid
                transactions.
              </span>
            </label>

            <button
              type="button"
              disabled={!confirmed || isBusy || previewData.preview.validRows.length === 0}
              onClick={() => void handleConfirmStage()}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-[4px] bg-[#171614] px-3.5 py-2 text-xs font-medium text-[#FCFBF8] disabled:opacity-50 dark:bg-[#EDEBE6] dark:text-[#121110]"
            >
              {busyStep === "staging" ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : null}
              <span>{busyStep === "staging" ? "Staging..." : "Confirm & stage statement"}</span>
            </button>
          </div>
        </div>
      ) : null}
    </section>
  );
}
