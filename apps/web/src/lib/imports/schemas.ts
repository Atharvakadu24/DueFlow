import type { ImportEntityType } from "@dueflow/importer";
import { z } from "zod";

export const MAX_IMPORT_FILE_BYTES = 5 * 1024 * 1024;

const CANONICAL_FIELDS_BY_ENTITY: Readonly<Record<ImportEntityType, readonly string[]>> = {
  customers: ["externalRef", "name", "email", "phone", "creditTermsDays"],
  invoices: ["customerRefOrName", "invoiceNumber", "issueDate", "dueDate", "amount"],
  payments: ["customerRefOrName", "paymentDate", "amount", "invoiceNumber", "reference", "notes"],
  bills: ["externalRef", "vendorName", "dueDate", "amount"],
};

export function getCanonicalFieldsForEntity(entityType: ImportEntityType): readonly string[] {
  return CANONICAL_FIELDS_BY_ENTITY[entityType];
}

export const IMPORT_ENTITY_TYPES = [
  "customers",
  "invoices",
  "payments",
  "bills",
] as const satisfies readonly ImportEntityType[];

const UUID_LIKE_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const importUuidSchema = z
  .string()
  .trim()
  .regex(UUID_LIKE_REGEX, "Invalid identifier format.");

export const createImportUploadSchema = z.object({
  fileName: z
    .string()
    .trim()
    .min(1, "Select a file to upload.")
    .max(255, "File name is too long.")
    .refine((name) => /\.(csv|xlsx)$/i.test(name), "Only .csv and .xlsx files are supported."),
  fileSizeBytes: z
    .number()
    .int("File size must be an integer number of bytes.")
    .positive("File cannot be empty.")
    .max(
      MAX_IMPORT_FILE_BYTES,
      `File exceeds maximum allowed size of ${MAX_IMPORT_FILE_BYTES} bytes (5 MB).`,
    ),
  entityType: z.enum(IMPORT_ENTITY_TYPES),
});

export const previewImportSchema = z.object({
  batchId: importUuidSchema,
  mapping: z.record(z.string().trim().min(1), z.string().trim()).optional(),
});

export const commitImportSchema = z.object({
  batchId: importUuidSchema,
  confirm: z.literal(true, {
    error: "Explicit confirmation is required before committing an import.",
  }),
  idempotencyKey: z
    .string()
    .trim()
    .min(8, "Idempotency key must be at least 8 characters.")
    .max(128, "Idempotency key is too long."),
});

export function sanitizeStorageFileName(fileName: string): string {
  const baseName = fileName.split(/[\\/]/).pop()?.trim() ?? "import.csv";
  const cleaned = baseName.replace(/[^a-zA-Z0-9._-]/g, "_");
  if (!cleaned || cleaned === "." || cleaned === "..") {
    return "import.csv";
  }
  return cleaned.slice(0, 120);
}

export function buildOrgStoragePath(orgId: string, batchId: string, fileName: string): string {
  const safeName = sanitizeStorageFileName(fileName);
  return `${orgId}/${batchId}/${safeName}`;
}

export function isOrgOwnedStoragePath(orgId: string, storagePath: string): boolean {
  if (!storagePath || storagePath.includes("..")) {
    return false;
  }
  return storagePath.startsWith(`${orgId}/`);
}

export function resolveNormalizedUploadContentType(fileName: string): string {
  const lower = fileName.trim().toLowerCase();
  if (lower.endsWith(".csv")) {
    return "text/csv";
  }
  if (lower.endsWith(".xlsx")) {
    return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
  }
  throw new Error("Unsupported file extension. Only .csv and .xlsx are supported.");
}
