import { MAX_IMPORT_FILE_BYTES } from "@dueflow/importer";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildOrgStoragePath,
  commitImportSchema,
  createImportUploadSchema,
  isOrgOwnedStoragePath,
  previewImportSchema,
  resolveNormalizedUploadContentType,
  sanitizeStorageFileName,
} from "@/lib/imports/schemas";
import { OrgAuthorizationError, assertAllowedRole } from "@/lib/auth/org-context";

const mockRequireOrgContext = vi.fn();
const mockCreateSupabaseServerClient = vi.fn();

vi.mock("@/lib/auth/org-context", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/auth/org-context")>();
  return {
    ...actual,
    requireOrgContext: (...args: unknown[]) => mockRequireOrgContext(...args),
  };
});

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: (...args: unknown[]) => mockCreateSupabaseServerClient(...args),
}));

import {
  commitImportAction,
  createImportUploadAction,
  previewImportAction,
} from "@/app/actions/imports";

describe("import Zod schemas and storage helpers", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("accepts valid csv/xlsx upload requests within 5 MB", () => {
    const parsed = createImportUploadSchema.safeParse({
      fileName: "invoices-apr.csv",
      fileSizeBytes: 2048,
      entityType: "invoices",
    });
    expect(parsed.success).toBe(true);
  });

  it("rejects unsupported extensions and oversized files", () => {
    expect(
      createImportUploadSchema.safeParse({
        fileName: "invoices.pdf",
        fileSizeBytes: 1024,
        entityType: "invoices",
      }).success,
    ).toBe(false);

    expect(
      createImportUploadSchema.safeParse({
        fileName: "huge.xlsx",
        fileSizeBytes: MAX_IMPORT_FILE_BYTES + 1,
        entityType: "invoices",
      }).success,
    ).toBe(false);
  });

  it("normalizes upload MIME types by validated extension", () => {
    expect(resolveNormalizedUploadContentType("ledger.csv")).toBe("text/csv");
    expect(resolveNormalizedUploadContentType("LEDGER.CSV")).toBe("text/csv");
    expect(resolveNormalizedUploadContentType("ledger.xlsx")).toBe(
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    );
    expect(resolveNormalizedUploadContentType("LEDGER.XLSX")).toBe(
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    );
    expect(() => resolveNormalizedUploadContentType("ledger.txt")).toThrow();
  });

  it("requires explicit confirmation and valid UUIDs for commit and preview", () => {
    const validUuid = "11111111-1111-4111-8111-111111111111";
    expect(
      previewImportSchema.safeParse({
        batchId: validUuid,
      }).success,
    ).toBe(true);

    expect(
      commitImportSchema.safeParse({
        batchId: validUuid,
        confirm: false,
        idempotencyKey: "idem-key-1234",
      }).success,
    ).toBe(false);

    expect(
      commitImportSchema.safeParse({
        batchId: validUuid,
        confirm: true,
        idempotencyKey: "idem-key-1234",
      }).success,
    ).toBe(true);
  });

  it("sanitizes filenames and enforces org-scoped storage paths", () => {
    expect(sanitizeStorageFileName("../../evil/my file (1).csv")).toBe("my_file__1_.csv");

    const path = buildOrgStoragePath("org-1111", "batch-2222", "../March Ledger.xlsx");
    expect(path).toBe("org-1111/batch-2222/March_Ledger.xlsx");
    expect(isOrgOwnedStoragePath("org-1111", path)).toBe(true);
    expect(isOrgOwnedStoragePath("org-9999", path)).toBe(false);
    expect(isOrgOwnedStoragePath("org-1111", "org-1111/../org-9999/file.csv")).toBe(false);
  });

  it("rejects viewer role for import mutations", () => {
    expect(() => assertAllowedRole("viewer", ["owner", "accounts"])).toThrowError(
      OrgAuthorizationError,
    );
    expect(() => assertAllowedRole("accounts", ["owner", "accounts"])).not.toThrow();
    expect(() => assertAllowedRole("owner", ["owner", "accounts"])).not.toThrow();
  });
});

describe("import server actions", () => {
  const orgId = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
  const userId = "11111111-1111-1111-1111-111111111111";
  const batchId = "f1111111-1111-1111-1111-111111111111";

  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireOrgContext.mockResolvedValue({
      user: { id: userId, email: "accounts@example.test" },
      activeOrg: {
        orgId,
        name: "Acme Mfg",
        slug: "acme-mfg",
        role: "accounts",
        currencyCode: "INR",
        cashBufferPaise: 0,
      },
      memberships: [],
    });
  });

  it("createImportUploadAction inserts source_type='csv' and file_size_bytes and returns signed URL", async () => {
    const insertMock = vi.fn().mockResolvedValue({ error: null });
    const createSignedUploadUrlMock = vi.fn().mockResolvedValue({
      data: { signedUrl: "https://example.test/signed", token: "tok-123" },
      error: null,
    });

    mockCreateSupabaseServerClient.mockResolvedValue({
      from: vi.fn(() => ({ insert: insertMock })),
      storage: {
        from: vi.fn(() => ({ createSignedUploadUrl: createSignedUploadUrlMock })),
      },
    });

    const result = await createImportUploadAction({
      fileName: "customers.xlsx",
      fileSizeBytes: 4096,
      entityType: "customers",
    });

    expect(result.ok).toBe(true);
    expect(insertMock).toHaveBeenCalledWith(
      expect.objectContaining({
        org_id: orgId,
        source_type: "csv",
        entity_type: "customers",
        file_name: "customers.xlsx",
        file_size_bytes: 4096,
        status: "pending",
        created_by: userId,
      }),
    );
    expect(createSignedUploadUrlMock).toHaveBeenCalledTimes(1);
  });

  it("previewImportAction stages validated rows atomically via stage_import_preview RPC", async () => {
    const csvBlob = new Blob(["name,credit_terms_days\nApex Industries,30\n"], {
      type: "text/csv",
    });
    const maybeSingleMock = vi.fn().mockResolvedValue({
      data: {
        id: batchId,
        org_id: orgId,
        entity_type: "customers",
        file_name: "customers.csv",
        storage_path: `${orgId}/${batchId}/customers.csv`,
        status: "pending",
      },
      error: null,
    });
    const downloadMock = vi.fn().mockResolvedValue({ data: csvBlob, error: null });
    const rpcMock = vi.fn().mockResolvedValue({ error: null });

    mockCreateSupabaseServerClient.mockResolvedValue({
      from: vi.fn(() => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            eq: vi.fn(() => ({ maybeSingle: maybeSingleMock })),
          })),
        })),
      })),
      storage: {
        from: vi.fn(() => ({ download: downloadMock })),
      },
      rpc: rpcMock,
    });

    const result = await previewImportAction({ batchId });
    expect(result.ok).toBe(true);
    expect(rpcMock).toHaveBeenCalledWith(
      "stage_import_preview",
      expect.objectContaining({
        p_org_id: orgId,
        p_batch_id: batchId,
        p_total_rows: 1,
        p_valid_rows: 1,
        p_error_rows: 0,
      }),
    );
  });

  it("commitImportAction maps applied_count, skipped_count, estimated_allocations, and replay accurately", async () => {
    const rpcMock = vi.fn().mockResolvedValue({
      data: {
        batch_id: batchId,
        status: "committed",
        idempotent_replay: false,
        applied_count: 12,
        skipped_count: 2,
        estimated_allocations: 5,
      },
      error: null,
    });

    mockCreateSupabaseServerClient.mockResolvedValue({ rpc: rpcMock });

    const result = await commitImportAction({
      batchId,
      confirm: true,
      idempotencyKey: "idem-key-abcd1234",
    });

    expect(result).toEqual({
      ok: true,
      data: {
        batchId,
        status: "committed",
        appliedCount: 12,
        skippedCount: 2,
        estimatedAllocations: 5,
        idempotentReplay: false,
      },
    });
  });

  it("previewImportAction resolves payment customer_ref against active org customers and flags missing ones", async () => {
    const csvText = [
      "customer_ref,payment_date,amount,invoice_number,reference,notes",
      "CUST-SYN-01,2026-12-20,50000,,UTR-1,On-account",
    ].join("\n");

    const buildClient = (customersData: Array<{ external_ref: string | null; name: string }>) => {
      const rpcMock = vi.fn().mockResolvedValue({ error: null });
      return {
        rpcMock,
        client: {
          from: vi.fn((table: string) => {
            if (table === "import_batches") {
              return {
                select: vi.fn(() => ({
                  eq: vi.fn(() => ({
                    eq: vi.fn(() => ({
                      maybeSingle: vi.fn().mockResolvedValue({
                        data: {
                          id: batchId,
                          org_id: orgId,
                          entity_type: "payments",
                          file_name: "payments.csv",
                          storage_path: `${orgId}/${batchId}/payments.csv`,
                          status: "pending",
                        },
                        error: null,
                      }),
                    })),
                  })),
                })),
              };
            }
            return {
              select: vi.fn(() => ({
                eq: vi.fn().mockResolvedValue({ data: customersData, error: null }),
              })),
            };
          }),
          storage: {
            from: vi.fn(() => ({
              download: vi.fn().mockResolvedValue({
                data: new Blob([csvText], { type: "text/csv" }),
                error: null,
              }),
            })),
          },
          rpc: rpcMock,
        },
      };
    };

    // Case 1: customer exists in active org by external_ref
    const found = buildClient([{ external_ref: "CUST-SYN-01", name: "Synthetic One" }]);
    mockCreateSupabaseServerClient.mockResolvedValueOnce(found.client);
    const okRes = await previewImportAction({ batchId });
    expect(okRes.ok).toBe(true);
    if (okRes.ok) {
      expect(okRes.data.preview.validRows).toHaveLength(1);
      expect(okRes.data.preview.invalidRows).toHaveLength(0);
      expect(okRes.data.preview.mapping.customerRefOrName).toBe("customer_ref");
    }
    expect(found.rpcMock).toHaveBeenCalledWith(
      "stage_import_preview",
      expect.objectContaining({ p_valid_rows: 1, p_error_rows: 0 }),
    );

    // Case 2: customer missing in active org
    const missing = buildClient([]);
    mockCreateSupabaseServerClient.mockResolvedValueOnce(missing.client);
    const missingRes = await previewImportAction({ batchId });
    expect(missingRes.ok).toBe(true);
    if (missingRes.ok) {
      expect(missingRes.data.preview.validRows).toHaveLength(0);
      expect(missingRes.data.preview.invalidRows).toEqual([
        expect.objectContaining({
          rowNumber: 2,
          field: "customerRefOrName",
        }),
      ]);
    }
    expect(missing.rpcMock).toHaveBeenCalledWith(
      "stage_import_preview",
      expect.objectContaining({ p_valid_rows: 0, p_error_rows: 1 }),
    );
  });
});
