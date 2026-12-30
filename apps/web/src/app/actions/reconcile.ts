"use server";

import { createHash, randomUUID } from "node:crypto";
import {
  ImporterError,
  parseAndValidateBankStatementFile,
  type BankStatementPreviewResult,
} from "@dueflow/importer";
import { OrgAuthorizationError, requireOrgContext } from "@/lib/auth/org-context";
import {
  buildOrgStoragePath,
  isOrgOwnedStoragePath,
  resolveNormalizedUploadContentType,
} from "@/lib/imports/schemas";
import {
  confirmBankReconciliationSchema,
  createBankStatementUploadSchema,
  listBankTransactionsSchema,
  previewBankStatementSchema,
  stageBankStatementSchema,
  type BankReconciliationAction,
  type SignedAmountConvention,
} from "@/lib/reconcile/schemas";
import {
  buildStagedBankTransactions,
  listBankStatements,
  listBankTransactionsWithDuplicateFlags,
  loadReconciliationMatchingContext,
  type BankStatementSummary,
  type BankTransactionRecord,
} from "@/lib/reconcile/service";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { mapDatabaseError } from "@/lib/supabase/errors";
import type { ActionResult } from "./imports";

export interface CreatedBankStatementUpload {
  readonly statementId: string;
  readonly storagePath: string;
  readonly signedUrl: string;
  readonly token: string;
}

export interface PreviewBankStatementResponse {
  readonly statementId: string;
  readonly fileName: string;
  readonly sourceType: "csv" | "xlsx";
  readonly preview: BankStatementPreviewResult;
}

export interface StagedBankStatementResponse {
  readonly statementId: string;
  readonly rowCount: number;
  readonly duplicateFingerprintCount: number;
  readonly invalidRowCount: number;
  readonly warningCount: number;
}

export interface ConfirmBankReconciliationResponse {
  readonly status: "confirmed" | "ignored";
  readonly replayed: boolean;
  readonly transactionId: string;
  readonly paymentId: string | null;
  readonly actionTaken: BankReconciliationAction;
  readonly allocatedPaise: number;
  readonly unallocatedPaise: number;
  readonly matchedInvoiceIds: readonly string[];
}

function formatError(error: unknown, context: string, fallback: string): string {
  if (error instanceof OrgAuthorizationError) {
    return error.message;
  }
  if (error instanceof ImporterError) {
    return error.message;
  }
  return mapDatabaseError(error, context, fallback);
}

export async function createBankStatementUploadAction(input: {
  fileName: string;
  fileSizeBytes: number;
  contentType?: string;
  fileHashSha256: string;
}): Promise<ActionResult<CreatedBankStatementUpload>> {
  try {
    const orgContext = await requireOrgContext({ allowedRoles: ["owner", "accounts"] });
    const parsed = createBankStatementUploadSchema.safeParse(input);
    if (!parsed.success) {
      return {
        ok: false,
        error: parsed.error.issues[0]?.message ?? "Invalid bank statement upload request",
      };
    }

    const normalizedContentType = resolveNormalizedUploadContentType(parsed.data.fileName);
    if (!normalizedContentType) {
      return {
        ok: false,
        error: "Unsupported file type. Upload a .csv or .xlsx bank statement.",
      };
    }

    const supabase = await createSupabaseServerClient();

    const { data: existingStmt, error: dupCheckError } = await supabase
      .from("bank_statements")
      .select("id, file_name")
      .eq("org_id", orgContext.activeOrg.orgId)
      .eq("file_hash_sha256", parsed.data.fileHashSha256)
      .maybeSingle();

    if (dupCheckError) {
      return {
        ok: false,
        error: mapDatabaseError(
          dupCheckError,
          "reconcile.checkDuplicateStatement",
          "Failed to check duplicate statements.",
        ),
      };
    }

    if (existingStmt) {
      return {
        ok: false,
        error: `This bank statement file was already uploaded (${String(existingStmt.file_name)}).`,
      };
    }

    const statementId = randomUUID();
    const storagePath = buildOrgStoragePath(
      orgContext.activeOrg.orgId,
      statementId,
      parsed.data.fileName,
    );

    const { data: signedUpload, error: signError } = await supabase.storage
      .from("imports")
      .createSignedUploadUrl(storagePath);

    if (signError || !signedUpload) {
      return {
        ok: false,
        error: "Failed to generate signed upload URL",
      };
    }

    return {
      ok: true,
      data: {
        statementId,
        storagePath,
        signedUrl: signedUpload.signedUrl,
        token: signedUpload.token,
      },
    };
  } catch (error) {
    return {
      ok: false,
      error: formatError(
        error,
        "reconcile.createUpload",
        "Unable to initialize bank statement upload",
      ),
    };
  }
}

export async function previewBankStatementAction(input: {
  statementId: string;
  storagePath: string;
  fileName: string;
  fileHashSha256: string;
  columnMapping?: Record<string, string>;
  signedAmountConvention?: SignedAmountConvention;
}): Promise<ActionResult<PreviewBankStatementResponse>> {
  try {
    const orgContext = await requireOrgContext({ allowedRoles: ["owner", "accounts"] });
    const parsed = previewBankStatementSchema.safeParse(input);
    if (!parsed.success) {
      return {
        ok: false,
        error: parsed.error.issues[0]?.message ?? "Invalid bank statement preview request",
      };
    }

    if (!isOrgOwnedStoragePath(orgContext.activeOrg.orgId, parsed.data.storagePath)) {
      return { ok: false, error: "Invalid organisation storage path" };
    }

    const expectedPrefix = `${orgContext.activeOrg.orgId}/${parsed.data.statementId}/`;
    if (!parsed.data.storagePath.startsWith(expectedPrefix)) {
      return { ok: false, error: "Storage path does not match statement ID" };
    }

    const supabase = await createSupabaseServerClient();
    const { data: fileBlob, error: downloadError } = await supabase.storage
      .from("imports")
      .download(parsed.data.storagePath);

    if (downloadError || !fileBlob) {
      return {
        ok: false,
        error: "Unable to download uploaded bank statement",
      };
    }

    const buffer = new Uint8Array(await fileBlob.arrayBuffer());
    const actualHash = createHash("sha256").update(buffer).digest("hex");
    if (actualHash !== parsed.data.fileHashSha256) {
      return {
        ok: false,
        error: "Uploaded bank statement file hash does not match expected SHA-256 digest",
      };
    }

    const preview = await parseAndValidateBankStatementFile({
      buffer,
      fileName: parsed.data.fileName,
      mapping: parsed.data.columnMapping,
      signedAmountConvention: parsed.data.signedAmountConvention,
    });

    return {
      ok: true,
      data: {
        statementId: parsed.data.statementId,
        fileName: parsed.data.fileName,
        sourceType: preview.format,
        preview,
      },
    };
  } catch (error) {
    return {
      ok: false,
      error: formatError(error, "reconcile.preview", "Unable to preview bank statement"),
    };
  }
}

export async function stageBankStatementAction(input: {
  statementId: string;
  storagePath: string;
  fileName: string;
  fileHashSha256: string;
  sourceType: "csv" | "xlsx";
  columnMapping?: Record<string, string>;
  signedAmountConvention?: SignedAmountConvention;
}): Promise<ActionResult<StagedBankStatementResponse>> {
  try {
    const orgContext = await requireOrgContext({ allowedRoles: ["owner", "accounts"] });
    const parsed = stageBankStatementSchema.safeParse(input);
    if (!parsed.success) {
      return {
        ok: false,
        error: parsed.error.issues[0]?.message ?? "Invalid bank statement staging request",
      };
    }

    if (!isOrgOwnedStoragePath(orgContext.activeOrg.orgId, parsed.data.storagePath)) {
      return { ok: false, error: "Invalid organisation storage path" };
    }

    const expectedPrefix = `${orgContext.activeOrg.orgId}/${parsed.data.statementId}/`;
    if (!parsed.data.storagePath.startsWith(expectedPrefix)) {
      return { ok: false, error: "Storage path does not match statement ID" };
    }

    const supabase = await createSupabaseServerClient();
    const { data: fileBlob, error: downloadError } = await supabase.storage
      .from("imports")
      .download(parsed.data.storagePath);

    if (downloadError || !fileBlob) {
      return {
        ok: false,
        error: "Unable to download uploaded bank statement",
      };
    }

    const buffer = new Uint8Array(await fileBlob.arrayBuffer());
    const actualHash = createHash("sha256").update(buffer).digest("hex");
    if (actualHash !== parsed.data.fileHashSha256) {
      return {
        ok: false,
        error: "Uploaded bank statement file hash does not match expected SHA-256 digest",
      };
    }

    const preview = await parseAndValidateBankStatementFile({
      buffer,
      fileName: parsed.data.fileName,
      mapping: parsed.data.columnMapping,
      signedAmountConvention: parsed.data.signedAmountConvention,
    });

    if (preview.validRows.length === 0) {
      return {
        ok: false,
        error:
          preview.invalidRows[0]?.message ??
          "No valid bank transactions were found in this statement.",
      };
    }

    const matchingContext = await loadReconciliationMatchingContext(
      supabase,
      orgContext.activeOrg.orgId,
    );
    const stagedRows = buildStagedBankTransactions(preview.validRows, matchingContext);

    const { data: rpcResult, error: rpcError } = await supabase.rpc("stage_bank_statement", {
      p_org_id: orgContext.activeOrg.orgId,
      p_statement_id: parsed.data.statementId,
      p_file_name: parsed.data.fileName,
      p_file_hash_sha256: parsed.data.fileHashSha256,
      p_storage_path: parsed.data.storagePath,
      p_source_type: parsed.data.sourceType,
      p_rows: stagedRows,
    });

    if (rpcError || !rpcResult) {
      return {
        ok: false,
        error: mapDatabaseError(
          rpcError,
          "reconcile.stageStatement",
          "Failed to stage bank statement",
        ),
      };
    }

    const payload = rpcResult as Record<string, unknown>;
    return {
      ok: true,
      data: {
        statementId: String(payload.statement_id ?? parsed.data.statementId),
        rowCount: Number(payload.row_count ?? stagedRows.length),
        duplicateFingerprintCount: Number(payload.duplicate_fingerprint_count ?? 0),
        invalidRowCount: preview.invalidRows.length,
        warningCount: preview.warnings.length,
      },
    };
  } catch (error) {
    return {
      ok: false,
      error: formatError(error, "reconcile.stageStatement", "Unable to stage bank statement"),
    };
  }
}

export async function listBankStatementsAction(): Promise<
  ActionResult<readonly BankStatementSummary[]>
> {
  try {
    const orgContext = await requireOrgContext();
    const supabase = await createSupabaseServerClient();
    const statements = await listBankStatements(supabase, orgContext.activeOrg.orgId);
    return { ok: true, data: statements };
  } catch (error) {
    return {
      ok: false,
      error: formatError(error, "reconcile.listStatements", "Unable to load bank statements"),
    };
  }
}

export async function listBankTransactionsAction(input?: {
  statementId?: string;
  status?: "unmatched" | "suggested" | "confirmed" | "ignored";
  limit?: number;
}): Promise<ActionResult<readonly BankTransactionRecord[]>> {
  try {
    const orgContext = await requireOrgContext();
    const parsed = listBankTransactionsSchema.safeParse(input ?? {});
    if (!parsed.success) {
      return {
        ok: false,
        error: parsed.error.issues[0]?.message ?? "Invalid transaction query parameters",
      };
    }

    const supabase = await createSupabaseServerClient();
    const transactions = await listBankTransactionsWithDuplicateFlags(
      supabase,
      orgContext.activeOrg.orgId,
      parsed.data,
    );
    return { ok: true, data: transactions };
  } catch (error) {
    return {
      ok: false,
      error: formatError(error, "reconcile.listTransactions", "Unable to load bank transactions"),
    };
  }
}

export async function confirmBankReconciliationAction(input: {
  transactionId: string;
  action: BankReconciliationAction;
  customerId?: string | null;
  allocations?: ReadonlyArray<{ invoiceId: string; amountPaise: number }>;
  existingPaymentId?: string | null;
  idempotencyKey?: string | null;
}): Promise<ActionResult<ConfirmBankReconciliationResponse>> {
  try {
    const orgContext = await requireOrgContext({ allowedRoles: ["owner", "accounts"] });
    const parsed = confirmBankReconciliationSchema.safeParse(input);
    if (!parsed.success) {
      return {
        ok: false,
        error: parsed.error.issues[0]?.message ?? "Invalid reconciliation confirmation request",
      };
    }

    const supabase = await createSupabaseServerClient();
    const rpcAllocations = parsed.data.allocations.map((alloc) => ({
      invoice_id: alloc.invoiceId,
      amount_paise: alloc.amountPaise,
    }));

    const { data: rpcResult, error: rpcError } = await supabase.rpc("confirm_bank_reconciliation", {
      p_org_id: orgContext.activeOrg.orgId,
      p_transaction_id: parsed.data.transactionId,
      p_action: parsed.data.action,
      p_customer_id: parsed.data.customerId ?? null,
      p_allocations: rpcAllocations,
      p_existing_payment_id: parsed.data.existingPaymentId ?? null,
      p_idempotency_key: parsed.data.idempotencyKey ?? null,
    });

    if (rpcError || !rpcResult) {
      return {
        ok: false,
        error: mapDatabaseError(
          rpcError,
          "reconcile.confirm",
          "Failed to confirm bank reconciliation",
        ),
      };
    }

    const payload = rpcResult as Record<string, unknown>;
    const matchedIds = Array.isArray(payload.matched_invoice_ids)
      ? payload.matched_invoice_ids.filter((id): id is string => typeof id === "string")
      : [];

    return {
      ok: true,
      data: {
        status: payload.status === "ignored" ? "ignored" : "confirmed",
        replayed: Boolean(payload.replayed),
        transactionId: String(payload.transaction_id ?? parsed.data.transactionId),
        paymentId: typeof payload.payment_id === "string" ? payload.payment_id : null,
        actionTaken: (typeof payload.action_taken === "string"
          ? payload.action_taken
          : parsed.data.action) as BankReconciliationAction,
        allocatedPaise: Number(payload.allocated_paise ?? 0),
        unallocatedPaise: Number(payload.unallocated_paise ?? 0),
        matchedInvoiceIds: matchedIds,
      },
    };
  } catch (error) {
    return {
      ok: false,
      error: formatError(error, "reconcile.confirm", "Unable to confirm bank reconciliation"),
    };
  }
}
