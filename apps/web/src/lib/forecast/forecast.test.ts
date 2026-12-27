import { describe, expect, it, vi } from "vitest";
import { ENGINE_VERSION } from "@dueflow/engine";
import { buildForecastInputs, getKolkataTodayIsoDate } from "@/lib/forecast/input-builder";
import {
  loadAndRunOrgForecastWithClient,
  type ForecastSupabaseClient,
} from "@/lib/forecast/service";

describe("Phase 5D forecast input builder", () => {
  const orgId = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";

  it("computes Asia/Kolkata YYYY-MM-DD date reliably across UTC day boundaries", () => {
    // 2026-04-01T19:00:00Z is 2026-04-02T00:30:00+05:30 in Asia/Kolkata
    const date = new Date("2026-04-01T19:00:00.000Z");
    expect(getKolkataTodayIsoDate(date)).toBe("2026-04-02");
  });

  it("flags missing opening cash and stale cash balances (> 7 days old)", () => {
    const missing = buildForecastInputs({
      orgId,
      cashBufferPaise: 100_000,
      latestCashBalance: null,
      invoiceBalances: [],
      paymentAllocations: [],
      bills: [],
      expectedFlows: [],
      asOfDate: "2026-04-10",
    });

    expect(missing.missingOpeningCash).toBe(true);
    expect(missing.forecastInput.openingCashPaise).toBe(0);
    expect(missing.warnings.some((w) => /no opening cash balance/i.test(w))).toBe(true);

    const stale = buildForecastInputs({
      orgId,
      cashBufferPaise: 100_000,
      latestCashBalance: { as_of_date: "2026-04-01", balance_paise: 500_000 },
      invoiceBalances: [],
      paymentAllocations: [],
      bills: [],
      expectedFlows: [],
      asOfDate: "2026-04-10",
    });

    expect(stale.missingOpeningCash).toBe(false);
    expect(stale.isCashBalanceStale).toBe(true);
    expect(stale.cashBalanceAgeDays).toBe(9);
    expect(stale.warnings.some((w) => /9 days old/i.test(w))).toBe(true);
  });

  it("excludes fully-paid invoices, uses remaining outstanding on partially-paid invoices, and prevents double-counting past flows", () => {
    const built = buildForecastInputs({
      orgId,
      cashBufferPaise: 50_000,
      latestCashBalance: { as_of_date: "2026-04-10", balance_paise: 200_000 },
      invoiceBalances: [
        {
          invoice_id: "inv-paid",
          customer_id: "cust-1",
          issue_date: "2026-03-01",
          due_date: "2026-03-31",
          amount_paise: 100_000,
          outstanding_paise: 0,
          voided_at: null,
        },
        {
          invoice_id: "inv-partial",
          customer_id: "cust-1",
          issue_date: "2026-04-01",
          due_date: "2026-04-20",
          amount_paise: 100_000,
          outstanding_paise: 40_000,
          voided_at: null,
        },
        {
          invoice_id: "inv-void",
          customer_id: "cust-1",
          issue_date: "2026-04-01",
          due_date: "2026-04-20",
          amount_paise: 50_000,
          outstanding_paise: 0,
          voided_at: "2026-04-05T00:00:00Z",
        },
      ],
      paymentAllocations: [
        { invoice_id: "inv-paid", amount_paise: 100_000, payment_date: "2026-03-25" },
        { invoice_id: "inv-partial", amount_paise: 60_000, payment_date: "2026-04-08" },
      ],
      bills: [
        { id: "bill-past", due_date: "2026-04-10", amount_paise: 25_000, status: "open" },
        { id: "bill-future", due_date: "2026-04-25", amount_paise: 30_000, status: "open" },
      ],
      expectedFlows: [
        {
          id: "flow-past",
          direction: "inflow",
          expected_date: "2026-04-09",
          amount_paise: 10_000,
          is_active: true,
        },
        {
          id: "flow-future",
          direction: "inflow",
          expected_date: "2026-04-22",
          amount_paise: 15_000,
          is_active: true,
        },
      ],
      asOfDate: "2026-04-10",
    });

    expect(built.openInvoiceCount).toBe(1);
    expect(built.openReceivablesPaise).toBe(40_000);
    expect(built.forecastInput.openInvoices[0]?.invoiceId).toBe("inv-partial");
    expect(built.forecastInput.openInvoices[0]?.outstandingPaise).toBe(40_000);
    expect(built.forecastInput.expectedOutflows).toEqual([
      { id: "bill:bill-future", date: "2026-04-25", amountPaise: 30_000 },
    ]);
    expect(built.forecastInput.expectedInflows).toEqual([
      { id: "flow:flow-future", date: "2026-04-22", amountPaise: 15_000 },
    ]);
  });

  it("produces deterministic input hashes and invalidates when cash or invoices change", () => {
    const base = buildForecastInputs({
      orgId,
      cashBufferPaise: 50_000,
      latestCashBalance: { as_of_date: "2026-04-10", balance_paise: 200_000 },
      invoiceBalances: [],
      paymentAllocations: [],
      bills: [],
      expectedFlows: [],
      asOfDate: "2026-04-10",
    });
    const same = buildForecastInputs({
      orgId,
      cashBufferPaise: 50_000,
      latestCashBalance: { as_of_date: "2026-04-10", balance_paise: 200_000 },
      invoiceBalances: [],
      paymentAllocations: [],
      bills: [],
      expectedFlows: [],
      asOfDate: "2026-04-10",
    });
    const changed = buildForecastInputs({
      orgId,
      cashBufferPaise: 50_000,
      latestCashBalance: { as_of_date: "2026-04-10", balance_paise: 250_000 },
      invoiceBalances: [],
      paymentAllocations: [],
      bills: [],
      expectedFlows: [],
      asOfDate: "2026-04-10",
    });

    expect(base.inputHash).toBe(same.inputHash);
    expect(base.inputHash).not.toBe(changed.inputHash);
  });

  it("produces identical inputHash and deterministic clamping regardless of payment allocation order", () => {
    const invoice = {
      invoice_id: "inv-1",
      customer_id: "cust-1",
      issue_date: "2026-03-01",
      due_date: "2026-03-31",
      amount_paise: 100_000,
      outstanding_paise: 30_000, // max allowed paid = 70_000
      voided_at: null,
    };

    const allocA = { invoice_id: "inv-1", amount_paise: 40_000, payment_date: "2026-03-10" };
    const allocB = { invoice_id: "inv-1", amount_paise: 50_000, payment_date: "2026-03-20" };

    const first = buildForecastInputs({
      orgId,
      cashBufferPaise: 50_000,
      latestCashBalance: { as_of_date: "2026-04-10", balance_paise: 200_000 },
      invoiceBalances: [invoice],
      paymentAllocations: [allocA, allocB],
      bills: [],
      expectedFlows: [],
      asOfDate: "2026-04-10",
    });

    const second = buildForecastInputs({
      orgId,
      cashBufferPaise: 50_000,
      latestCashBalance: { as_of_date: "2026-04-10", balance_paise: 200_000 },
      invoiceBalances: [invoice],
      paymentAllocations: [allocB, allocA],
      bills: [],
      expectedFlows: [],
      asOfDate: "2026-04-10",
    });

    expect(first.inputHash).toBe(second.inputHash);
    expect(first.forecastInput.openInvoices[0]?.survivalCurve.points).toEqual(
      second.forecastInput.openInvoices[0]?.survivalCurve.points,
    );

    const dueDateChanged = buildForecastInputs({
      orgId,
      cashBufferPaise: 50_000,
      latestCashBalance: { as_of_date: "2026-04-10", balance_paise: 200_000 },
      invoiceBalances: [{ ...invoice, due_date: "2026-04-05" }],
      paymentAllocations: [allocA, allocB],
      bills: [],
      expectedFlows: [],
      asOfDate: "2026-04-10",
    });

    expect(first.inputHash).not.toBe(dueDateChanged.inputHash);
  });
});

describe("Phase 5D forecast orchestrator", () => {
  const orgId = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
  const userId = "11111111-1111-1111-1111-111111111111";

  function buildMockSupabase(opts: {
    dataVersions: number[];
    cachedRun?: Record<string, unknown> | null;
    cashBalance?: { as_of_date: string; balance_paise: number } | null;
    insertResult?: { id: string; created_at: string };
  }): {
    client: ForecastSupabaseClient;
    insertSpy: ReturnType<typeof vi.fn>;
    cashLteSpy: ReturnType<typeof vi.fn>;
  } {
    let versionCall = 0;
    const cashLteSpy = vi.fn(() => ({
      order: vi.fn(() => ({
        limit: vi.fn(() => ({
          maybeSingle: vi.fn().mockResolvedValue({
            data:
              opts.cashBalance === undefined
                ? { as_of_date: "2026-04-10", balance_paise: 300_000 }
                : opts.cashBalance,
            error: null,
          }),
        })),
      })),
    }));
    const insertSpy = vi.fn(() => ({
      select: vi.fn(() => ({
        single: vi.fn().mockResolvedValue({
          data: opts.insertResult ?? { id: "run-new", created_at: "2026-04-10T00:00:00Z" },
          error: null,
        }),
      })),
    }));

    const client = {
      from: vi.fn((table: string) => {
        if (table === "organisations") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                maybeSingle: vi.fn().mockImplementation(async () => {
                  const v =
                    opts.dataVersions[Math.min(versionCall++, opts.dataVersions.length - 1)];
                  return { data: { data_version: v }, error: null };
                }),
              })),
            })),
          };
        }
        if (table === "cash_balances") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                lte: cashLteSpy,
              })),
            })),
          };
        }
        if (table === "invoice_balances" || table === "payment_allocations") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn().mockResolvedValue({ data: [], error: null }),
            })),
          };
        }
        if (table === "bills" || table === "expected_flows") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                eq: vi.fn().mockResolvedValue({ data: [], error: null }),
              })),
            })),
          };
        }
        if (table === "forecast_runs") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                eq: vi.fn(() => ({
                  eq: vi.fn(() => ({
                    order: vi.fn(() => ({
                      limit: vi.fn(() => ({
                        maybeSingle: vi.fn().mockResolvedValue({
                          data: opts.cachedRun ?? null,
                          error: null,
                        }),
                      })),
                    })),
                  })),
                })),
              })),
            })),
            insert: insertSpy,
          };
        }
        throw new Error(`Unexpected table ${table}`);
      }),
    } as unknown as ForecastSupabaseClient;

    return { client, insertSpy, cashLteSpy };
  }

  it("reuses a cached forecast run when input_hash and engine_version match", async () => {
    const built = buildForecastInputs({
      orgId,
      cashBufferPaise: 50_000,
      latestCashBalance: { as_of_date: "2026-04-10", balance_paise: 300_000 },
      invoiceBalances: [],
      paymentAllocations: [],
      bills: [],
      expectedFlows: [],
      asOfDate: "2026-04-10",
    });

    const { client, insertSpy } = buildMockSupabase({
      dataVersions: [3, 3],
      cachedRun: {
        id: "run-cached",
        as_of_date: "2026-04-10",
        horizon_days: 56,
        simulations: 5000,
        seed: built.forecastInput.options.seed,
        rho: 0.5,
        opening_cash_paise: 300_000,
        cash_buffer_paise: 50_000,
        horizon_breach_probability: 0,
        expected_shortfall_paise: 0,
        summary_payload: { weeklyForecast: [] },
        data_version: 3,
        created_at: "2026-04-10T01:00:00Z",
      },
    });

    const outcome = await loadAndRunOrgForecastWithClient({
      supabase: client,
      orgId,
      userId,
      role: "owner",
      cashBufferPaise: 50_000,
      asOfDate: "2026-04-10",
    });

    expect(outcome.status).toBe("ready");
    if (outcome.status === "ready") {
      expect(outcome.forecast.runId).toBe("run-cached");
      expect(outcome.forecast.reusedFromCache).toBe(true);
      expect(outcome.forecast.engineVersion).toBe(ENGINE_VERSION);
    }
    expect(insertSpy).not.toHaveBeenCalled();
  });

  it("persists a new forecast run for accounts/owner when cache misses", async () => {
    const { client, insertSpy } = buildMockSupabase({
      dataVersions: [2, 2],
      cachedRun: null,
    });

    const outcome = await loadAndRunOrgForecastWithClient({
      supabase: client,
      orgId,
      userId,
      role: "accounts",
      cashBufferPaise: 50_000,
      asOfDate: "2026-04-10",
    });

    expect(outcome.status).toBe("ready");
    if (outcome.status === "ready") {
      expect(outcome.forecast.reusedFromCache).toBe(false);
      expect(outcome.forecast.persisted).toBe(true);
      expect(outcome.forecast.weeklyForecast).toHaveLength(8);
    }
    expect(insertSpy).toHaveBeenCalledTimes(1);
  });

  it("returns stale_data when organisation data_version keeps changing during load", async () => {
    const { client } = buildMockSupabase({
      dataVersions: [1, 2, 3, 4],
    });

    const outcome = await loadAndRunOrgForecastWithClient({
      supabase: client,
      orgId,
      userId,
      role: "owner",
      cashBufferPaise: 50_000,
      asOfDate: "2026-04-10",
    });

    expect(outcome.status).toBe("stale_data");
  });

  it("filters cash_balances with as_of_date <= asOfDate and handles no eligible balance", async () => {
    const { client, cashLteSpy } = buildMockSupabase({
      dataVersions: [1, 1],
      cachedRun: null,
      cashBalance: null,
    });

    const outcome = await loadAndRunOrgForecastWithClient({
      supabase: client,
      orgId,
      userId,
      role: "owner",
      cashBufferPaise: 50_000,
      asOfDate: "2026-04-10",
    });

    expect(cashLteSpy).toHaveBeenCalledWith("as_of_date", "2026-04-10");
    expect(outcome.status).toBe("ready");
    if (outcome.status === "ready") {
      expect(outcome.forecast.missingOpeningCash).toBe(true);
      expect(outcome.forecast.openingCashPaise).toBe(0);
    }
  });

  it("returns in-memory forecast without DB insert when viewer hits a cache miss", async () => {
    const { client, insertSpy } = buildMockSupabase({
      dataVersions: [1, 1],
      cachedRun: null,
    });

    const outcome = await loadAndRunOrgForecastWithClient({
      supabase: client,
      orgId,
      userId,
      role: "viewer",
      cashBufferPaise: 50_000,
      asOfDate: "2026-04-10",
    });

    expect(outcome.status).toBe("ready");
    if (outcome.status === "ready") {
      expect(outcome.forecast.persisted).toBe(false);
      expect(outcome.forecast.runId).toBeNull();
    }
    expect(insertSpy).not.toHaveBeenCalled();
  });
});
