import { beforeEach, describe, expect, it, vi } from "vitest";
import { OrgAuthorizationError } from "@/lib/auth/org-context";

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
  generateChaseDraftAction,
  recordFollowUpAction,
  runChaseWhatIfAction,
} from "@/app/actions/chase";
import { MAX_DAILY_AI_DRAFTS_PER_ORG } from "@/lib/chase/drafting";

describe("chase server actions", () => {
  const orgId = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
  const userId = "11111111-1111-1111-1111-111111111111";
  const invoiceId = "d1111111-1111-1111-1111-111111111111";

  beforeEach(() => {
    vi.clearAllMocks();
  });

  function buildDraftSupabaseMock(opts: {
    reservedCount?: number;
    reserveError?: { message: string } | null;
    finalizeError?: { message: string } | null;
    auditError?: { message: string } | null;
  }) {
    let count = opts.reservedCount ?? 0;
    const selectCalls: Record<string, string> = {};
    const finalizeCalls: Array<Record<string, unknown>> = [];
    const auditInsert = vi.fn().mockResolvedValue({ error: opts.auditError ?? null });
    const ledgerMutateSpy = vi.fn();

    const rpcMock = vi.fn(async (fnName: string, args: Record<string, unknown>) => {
      if (fnName === "reserve_ai_draft_quota") {
        if (opts.reserveError) {
          return { data: null, error: opts.reserveError };
        }
        if (count >= MAX_DAILY_AI_DRAFTS_PER_ORG) {
          return {
            data: null,
            error: {
              message: `Daily AI drafting limit (${MAX_DAILY_AI_DRAFTS_PER_ORG} per 24h) reached for organisation ${orgId}`,
            },
          };
        }
        count += 1;
        return { data: `usage-${count}`, error: null };
      }
      if (fnName === "finalize_ai_draft_usage") {
        finalizeCalls.push(args);
        return { data: null, error: opts.finalizeError ?? null };
      }
      throw new Error(`Unexpected RPC ${fnName}`);
    });

    const client = {
      rpc: rpcMock,
      from: vi.fn((table: string) => {
        if (table === "invoice_balances") {
          return {
            select: vi.fn((cols: string) => {
              selectCalls[table] = cols;
              return {
                eq: vi.fn(() => ({
                  eq: vi.fn(() => ({
                    maybeSingle: vi.fn().mockResolvedValue({
                      data: {
                        invoice_id: invoiceId,
                        customer_id: "cust-1",
                        invoice_number: "INV-1001",
                        due_date: "2026-04-01",
                        outstanding_paise: 4_500_000,
                        voided_at: null,
                      },
                      error: null,
                    }),
                  })),
                })),
              };
            }),
          };
        }
        if (table === "customers") {
          return {
            select: vi.fn((cols: string) => {
              selectCalls[table] = cols;
              return {
                eq: vi.fn(() => ({
                  eq: vi.fn(() => ({
                    maybeSingle: vi.fn().mockResolvedValue({
                      data: { name: "Bharat Fasteners" },
                      error: null,
                    }),
                  })),
                })),
              };
            }),
          };
        }
        if (table === "follow_ups") {
          return {
            select: vi.fn((cols: string) => {
              selectCalls[table] = cols;
              return {
                eq: vi.fn(() => ({
                  eq: vi.fn(() => ({
                    order: vi.fn().mockResolvedValue({ data: [], error: null }),
                  })),
                })),
              };
            }),
          };
        }
        if (table === "promises") {
          return {
            select: vi.fn((cols: string) => {
              selectCalls[table] = cols;
              return {
                eq: vi.fn(() => ({
                  eq: vi.fn(() => ({
                    eq: vi.fn(() => ({
                      order: vi.fn(() => ({
                        limit: vi.fn(() => ({
                          maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
                        })),
                      })),
                    })),
                  })),
                })),
              };
            }),
          };
        }
        if (table === "audit_log") {
          return { insert: auditInsert };
        }
        return { insert: ledgerMutateSpy, update: ledgerMutateSpy };
      }),
    };

    return { client, selectCalls, finalizeCalls, auditInsert, ledgerMutateSpy };
  }

  it("validates promisedDate and promisedAmountInr when outcome is 'promised'", async () => {
    const res = await recordFollowUpAction({
      invoiceId,
      channel: "phone",
      outcome: "promised",
      notes: "Promised next week",
    });

    expect(res.ok).toBe(false);
    expect(mockCreateSupabaseServerClient).not.toHaveBeenCalled();
  });

  it("blocks viewer role from recording follow-ups or generating drafts", async () => {
    mockRequireOrgContext.mockRejectedValue(
      new OrgAuthorizationError("Insufficient organisation permissions for this action."),
    );

    const followRes = await recordFollowUpAction({
      invoiceId,
      channel: "email",
      outcome: "sent",
    });
    expect(followRes.ok).toBe(false);

    const draftRes = await generateChaseDraftAction({
      invoiceId,
      channel: "email",
      tone: "professional",
    });
    expect(draftRes.ok).toBe(false);
    expect(mockCreateSupabaseServerClient).not.toHaveBeenCalled();
  });

  it("records follow-up, promise, and audit_log for authorised accounts/owner user", async () => {
    mockRequireOrgContext.mockResolvedValue({
      user: { id: userId, email: "accounts@example.test" },
      activeOrg: {
        orgId,
        name: "Acme Mfg",
        slug: "acme-mfg",
        role: "accounts",
        currencyCode: "INR",
        cashBufferPaise: 500_000,
      },
      memberships: [],
    });

    const followInsert = vi.fn().mockResolvedValue({ error: null });
    const promiseInsert = vi.fn().mockResolvedValue({ error: null });
    const auditInsert = vi.fn().mockResolvedValue({ error: null });

    mockCreateSupabaseServerClient.mockResolvedValue({
      from: vi.fn((table: string) => {
        if (table === "invoices") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                eq: vi.fn(() => ({
                  maybeSingle: vi.fn().mockResolvedValue({
                    data: { id: invoiceId, voided_at: null },
                    error: null,
                  }),
                })),
              })),
            })),
          };
        }
        if (table === "follow_ups") return { insert: followInsert };
        if (table === "promises") return { insert: promiseInsert };
        if (table === "audit_log") return { insert: auditInsert };
        throw new Error(`Unexpected table ${table}`);
      }),
    });

    const res = await recordFollowUpAction({
      invoiceId,
      channel: "whatsapp",
      outcome: "promised",
      notes: "Confirmed NEFT",
      promisedDate: "2026-04-18",
      promisedAmountInr: "50000.00",
    });

    expect(res).toEqual({ ok: true });
    expect(followInsert).toHaveBeenCalledTimes(1);
    expect(promiseInsert).toHaveBeenCalledTimes(1);
    expect(auditInsert).toHaveBeenCalledTimes(1);
  });

  it("rejects invalid what-if inputs via Zod", async () => {
    const res = await runChaseWhatIfAction({
      invoiceId: "not-a-uuid",
      chaseSuccessProbability: 0.5,
      chasePaymentDays: 7,
    });
    expect(res.ok).toBe(false);
    expect(mockCreateSupabaseServerClient).not.toHaveBeenCalled();
  });

  it("enforces atomic quota across concurrent requests and counts fallbacks without external token telemetry", async () => {
    mockRequireOrgContext.mockResolvedValue({
      user: { id: userId, email: "owner@example.test" },
      activeOrg: {
        orgId,
        name: "Acme Mfg",
        slug: "acme-mfg",
        role: "owner",
        currencyCode: "INR",
        cashBufferPaise: 500_000,
      },
      memberships: [],
    });

    const { client, finalizeCalls } = buildDraftSupabaseMock({ reservedCount: 48 });
    mockCreateSupabaseServerClient.mockResolvedValue(client);

    const results = await Promise.all(
      Array.from({ length: 4 }, () =>
        generateChaseDraftAction({
          invoiceId,
          channel: "whatsapp",
          tone: "firm",
        }),
      ),
    );

    const succeeded = results.filter((r) => r.ok);
    const rejected = results.filter((r) => !r.ok);
    expect(succeeded).toHaveLength(2);
    expect(rejected).toHaveLength(2);
    expect(finalizeCalls[0]).toEqual(
      expect.objectContaining({
        p_org_id: orgId,
        p_model: "deterministic-template",
        p_input_tokens: 0,
        p_output_tokens: 0,
      }),
    );
  });

  it("fails closed if finalize_ai_draft_usage or audit_log persistence fails", async () => {
    mockRequireOrgContext.mockResolvedValue({
      user: { id: userId, email: "accounts@example.test" },
      activeOrg: {
        orgId,
        name: "Acme Mfg",
        slug: "acme-mfg",
        role: "accounts",
        currencyCode: "INR",
        cashBufferPaise: 500_000,
      },
      memberships: [],
    });

    const mock1 = buildDraftSupabaseMock({ finalizeError: { message: "db error" } });
    mockCreateSupabaseServerClient.mockResolvedValue(mock1.client);
    const failFinalize = await generateChaseDraftAction({
      invoiceId,
      channel: "email",
      tone: "friendly",
    });
    expect(failFinalize.ok).toBe(false);

    const mock2 = buildDraftSupabaseMock({ auditError: { message: "audit error" } });
    mockCreateSupabaseServerClient.mockResolvedValue(mock2.client);
    const failAudit = await generateChaseDraftAction({
      invoiceId,
      channel: "email",
      tone: "friendly",
    });
    expect(failAudit.ok).toBe(false);
  });

  it("excludes phone/notes from queries, records telemetry, and never mutates ledger", async () => {
    mockRequireOrgContext.mockResolvedValue({
      user: { id: userId, email: "accounts@example.test" },
      activeOrg: {
        orgId,
        name: "Acme Mfg",
        slug: "acme-mfg",
        role: "accounts",
        currencyCode: "INR",
        cashBufferPaise: 500_000,
      },
      memberships: [],
    });

    const { client, selectCalls, auditInsert, ledgerMutateSpy } = buildDraftSupabaseMock({});
    mockCreateSupabaseServerClient.mockResolvedValue(client);

    const res = await generateChaseDraftAction({
      invoiceId,
      channel: "email",
      tone: "friendly",
    });

    expect(res.ok).toBe(true);
    expect(selectCalls.customers).toBe("name");
    expect(selectCalls.follow_ups).not.toContain("notes");
    expect(selectCalls.promises).not.toContain("notes");
    expect(auditInsert).toHaveBeenCalledWith(
      expect.objectContaining({
        org_id: orgId,
        actor_user_id: userId,
        action: "chase.message_drafted",
        entity_id: invoiceId,
      }),
    );
    expect(ledgerMutateSpy).not.toHaveBeenCalled();
  });
});
