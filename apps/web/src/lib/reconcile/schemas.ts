import { createHash } from "node:crypto";
import { MAX_IMPORT_FILE_BYTES } from "@dueflow/importer";
import { z } from "zod";
import { importUuidSchema } from "@/lib/imports/schemas";

export const sha256HexSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[0-9a-f]{64}$/, "Invalid SHA-256 hash");

export const bankReconciliationActionSchema = z.enum([
  "record_payment_allocate",
  "record_payment_on_account",
  "link_existing_payment",
  "mark_ignored",
]);

export type BankReconciliationAction = z.infer<typeof bankReconciliationActionSchema>;

export const bankTransactionStatusSchema = z.enum([
  "unmatched",
  "suggested",
  "confirmed",
  "ignored",
]);

export type BankTransactionStatus = z.infer<typeof bankTransactionStatusSchema>;

export const signedAmountConventionSchema = z.enum([
  "positive_credit_negative_debit",
  "positive_debit_negative_credit",
]);

export type SignedAmountConvention = z.infer<typeof signedAmountConventionSchema>;

export const createBankStatementUploadSchema = z.object({
  fileName: z.string().trim().min(1, "File name is required").max(255, "File name is too long"),
  fileSizeBytes: z
    .number()
    .int()
    .positive("File cannot be empty")
    .max(MAX_IMPORT_FILE_BYTES, "Bank statement file must be 5 MB or smaller"),
  contentType: z.string().trim().max(255).optional().default(""),
  fileHashSha256: sha256HexSchema,
});

export const previewBankStatementSchema = z.object({
  statementId: importUuidSchema,
  storagePath: z.string().trim().min(1, "Storage path is required"),
  fileName: z.string().trim().min(1).max(255),
  fileHashSha256: sha256HexSchema,
  columnMapping: z.record(z.string(), z.string()).optional(),
  signedAmountConvention: signedAmountConventionSchema.optional(),
});

export const stageBankStatementSchema = z.object({
  statementId: importUuidSchema,
  storagePath: z.string().trim().min(1, "Storage path is required"),
  fileName: z.string().trim().min(1).max(255),
  fileHashSha256: sha256HexSchema,
  sourceType: z.enum(["csv", "xlsx"]),
  columnMapping: z.record(z.string(), z.string()).optional(),
  signedAmountConvention: signedAmountConventionSchema.optional(),
});

export const bankAllocationItemSchema = z.object({
  invoiceId: importUuidSchema,
  amountPaise: z.number().int().positive("Allocation amount must be positive"),
});

export const confirmBankReconciliationSchema = z
  .object({
    transactionId: importUuidSchema,
    action: bankReconciliationActionSchema,
    customerId: importUuidSchema.nullable().optional(),
    allocations: z.array(bankAllocationItemSchema).optional().default([]),
    existingPaymentId: importUuidSchema.nullable().optional(),
    idempotencyKey: z.string().trim().min(1).max(120).nullable().optional(),
  })
  .superRefine((value, ctx) => {
    if (value.action === "record_payment_allocate") {
      if (!value.customerId) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Customer ID is required to record and allocate a payment",
          path: ["customerId"],
        });
      }
      if (value.allocations.length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "At least one invoice allocation is required",
          path: ["allocations"],
        });
      }
    } else if (value.action === "record_payment_on_account") {
      if (!value.customerId) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Customer ID is required for an on-account payment",
          path: ["customerId"],
        });
      }
    } else if (value.action === "link_existing_payment") {
      if (!value.existingPaymentId) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Existing payment ID is required to link an existing payment",
          path: ["existingPaymentId"],
        });
      }
    }
  });

export const listBankTransactionsSchema = z.object({
  statementId: importUuidSchema.optional(),
  status: bankTransactionStatusSchema.optional(),
  limit: z.number().int().min(1).max(500).optional().default(100),
});

export function computeBankTransactionFingerprint(input: {
  readonly txnDate: string;
  readonly direction: "credit" | "debit";
  readonly amountPaise: number;
  readonly reference: string | null;
  readonly description: string;
}): string {
  const normalizedRef = (input.reference ?? "").trim().toLowerCase().replace(/\s+/g, " ");
  const normalizedDesc = input.description.trim().toLowerCase().replace(/\s+/g, " ");
  const canonical = [
    input.txnDate,
    input.direction,
    String(input.amountPaise),
    normalizedRef,
    normalizedDesc,
  ].join("|");

  return createHash("sha256").update(canonical, "utf8").digest("hex");
}
