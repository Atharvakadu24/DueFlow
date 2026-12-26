"use server";

import {
  ImporterError,
  parseAndValidateImportFile,
  type ImportEntityType,
  type ImportPreviewResult,
} from "@dueflow/importer";
import { OrgAuthorizationError, requireOrgContext } from "@/lib/auth/org-context";
import {
  buildOrgStoragePath,
  commitImportSchema,
  createImportUploadSchema,
  isOrgOwnedStoragePath,
  previewImportSchema,
} from "@/lib/imports/schemas";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export type ActionResult<T> =
  { readonly ok: true; readonly data: T } | { readonly ok: false; readonly error: string };

export interface CreatedImportUpload {
  readonly batchId: string;
  readonly storagePath: string;
  readonly signedUrl: string;
  readonly token: string;
}

export interface PreviewImportResponse {
  readonly batchId: string;
  readonly fileName: string;
  readonly preview: ImportPreviewResult;
}

export interface CommitImportResponse {
  readonly batchId: string;
  readonly status: string;
  readonly appliedCount: number;
  readonly skippedCount: number;
  readonly estimatedAllocations: number;
  readonly idempotentReplay: boolean;
}

const ALLOWED_IMPORT_ROLES = ["owner", "accounts"] as const;

function mapOrgError(err: unknown, fallback: string): string {
  if (err instanceof OrgAuthorizationError) {
    return err.message;
  }
  if (err instanceof ImporterError) {
    return err.message;
  }
  return fallback;
}

export async function createImportUploadAction(input: {
  readonly fileName: string;
  readonly fileSizeBytes: number;
  readonly entityType: ImportEntityType;
}): Promise<ActionResult<CreatedImportUpload>> {
  const parsed = createImportUploadSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid upload request.",
    };
  }

  let orgContext;
  try {
    orgContext = await requireOrgContext({ allowedRoles: ALLOWED_IMPORT_ROLES });
  } catch (err) {
    return { ok: false, error: mapOrgError(err, "Not authorized to upload imports.") };
  }

  const supabase = await createSupabaseServerClient();
  const batchId = crypto.randomUUID();
  const storagePath = buildOrgStoragePath(
    orgContext.activeOrg.orgId,
    batchId,
    parsed.data.fileName,
  );

  const { error: insertError } = await supabase.from("import_batches").insert({
    id: batchId,
    org_id: orgContext.activeOrg.orgId,
    source_type: "csv",
    entity_type: parsed.data.entityType,
    file_name: parsed.data.fileName,
    file_size_bytes: parsed.data.fileSizeBytes,
    storage_path: storagePath,
    status: "pending",
    created_by: orgContext.user.id,
  });

  if (insertError) {
    return { ok: false, error: "Could not initialize import batch." };
  }

  const { data: signedData, error: signedError } = await supabase.storage
    .from("imports")
    .createSignedUploadUrl(storagePath);

  if (signedError || !signedData) {
    return { ok: false, error: "Could not create signed upload URL." };
  }

  return {
    ok: true,
    data: {
      batchId,
      storagePath,
      signedUrl: signedData.signedUrl,
      token: signedData.token,
    },
  };
}

export async function previewImportAction(input: {
  readonly batchId: string;
  readonly mapping?: Readonly<Record<string, string>>;
}): Promise<ActionResult<PreviewImportResponse>> {
  const parsed = previewImportSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid preview request.",
    };
  }

  let orgContext;
  try {
    orgContext = await requireOrgContext({ allowedRoles: ALLOWED_IMPORT_ROLES });
  } catch (err) {
    return { ok: false, error: mapOrgError(err, "Not authorized to preview imports.") };
  }

  const supabase = await createSupabaseServerClient();
  const { data: batch, error: batchError } = await supabase
    .from("import_batches")
    .select("id, org_id, entity_type, file_name, storage_path, status")
    .eq("id", parsed.data.batchId)
    .eq("org_id", orgContext.activeOrg.orgId)
    .maybeSingle();

  if (batchError || !batch) {
    return { ok: false, error: "Import batch not found for active organisation." };
  }

  const storagePath = typeof batch.storage_path === "string" ? batch.storage_path : "";
  if (!isOrgOwnedStoragePath(orgContext.activeOrg.orgId, storagePath)) {
    return { ok: false, error: "Import file path does not match active organisation." };
  }

  const { data: fileBlob, error: downloadError } = await supabase.storage
    .from("imports")
    .download(storagePath);

  if (downloadError || !fileBlob) {
    return { ok: false, error: "Uploaded file could not be retrieved from private storage." };
  }

  let preview: ImportPreviewResult;
  try {
    const buffer = new Uint8Array(await fileBlob.arrayBuffer());
    preview = await parseAndValidateImportFile({
      buffer,
      fileName: String(batch.file_name),
      entityType: batch.entity_type as ImportEntityType,
      mapping: parsed.data.mapping,
    });
  } catch (err) {
    return { ok: false, error: mapOrgError(err, "Failed to parse uploaded file.") };
  }

  const { error: stageError } = await supabase.rpc("stage_import_preview", {
    p_org_id: orgContext.activeOrg.orgId,
    p_batch_id: parsed.data.batchId,
    p_total_rows: preview.totalRows,
    p_valid_rows: preview.validRows.length,
    p_error_rows: preview.invalidRows.length,
    p_rows: preview.validRows,
  });

  if (stageError) {
    return { ok: false, error: "Could not stage validated import rows." };
  }

  return {
    ok: true,
    data: {
      batchId: parsed.data.batchId,
      fileName: String(batch.file_name),
      preview,
    },
  };
}

export async function commitImportAction(input: {
  readonly batchId: string;
  readonly confirm: boolean;
  readonly idempotencyKey: string;
}): Promise<ActionResult<CommitImportResponse>> {
  const parsed = commitImportSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid commit request.",
    };
  }

  let orgContext;
  try {
    orgContext = await requireOrgContext({ allowedRoles: ALLOWED_IMPORT_ROLES });
  } catch (err) {
    return { ok: false, error: mapOrgError(err, "Not authorized to commit imports.") };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("commit_import_batch", {
    p_org_id: orgContext.activeOrg.orgId,
    p_batch_id: parsed.data.batchId,
    p_idempotency_key: parsed.data.idempotencyKey,
  });

  if (error || !data || typeof data !== "object") {
    return {
      ok: false,
      error: error?.message ? `Import commit failed: ${error.message}` : "Import commit failed.",
    };
  }

  const record = data as Record<string, unknown>;
  return {
    ok: true,
    data: {
      batchId: String(record.batch_id ?? parsed.data.batchId),
      status: String(record.status ?? "committed"),
      appliedCount: Number(record.applied_count ?? 0),
      skippedCount: Number(record.skipped_count ?? 0),
      estimatedAllocations: Number(record.estimated_allocations ?? 0),
      idempotentReplay: Boolean(record.idempotent_replay ?? false),
    },
  };
}
