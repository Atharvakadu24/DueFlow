import { describe, expect, it } from "vitest";
import {
  DEFAULT_SCENARIO_PRESETS,
  SynthValidationError,
  generateSyntheticLedger,
  parseIsoDateToDayNumber,
  validateLedgerInvariants,
  validateSynthConfig,
  type SynthConfig,
} from "./index.js";

function makeBaseConfig(overrides: Partial<SynthConfig> = {}): SynthConfig {
  return {
    seed: "dueflow-test-seed-2026",
    startDate: "2026-01-01",
    observationDate: "2026-06-30",
    customers: {
      mode: "counts",
      counts: {
        reliable: 8,
        frequently_delayed: 8,
        highly_variable: 6,
        low_history: 4,
      },
    },
    invoiceAmountRangePaise: { min: 100_000, max: 2_500_000 },
    invoiceCountRange: { min: 6, max: 12 },
    creditTermsDays: [15, 30, 45],
    ...overrides,
  };
}

describe("@dueflow/synth determinism", () => {
  it("produces deeply identical output for the same seed and config", () => {
    const config = makeBaseConfig();
    const first = generateSyntheticLedger(config);
    const second = generateSyntheticLedger(config);

    expect(first).toEqual(second);
  });

  it("produces different ledgers for different seeds", () => {
    const a = generateSyntheticLedger(makeBaseConfig({ seed: "seed-alpha" }));
    const b = generateSyntheticLedger(makeBaseConfig({ seed: "seed-beta" }));

    expect(a.invoices).not.toEqual(b.invoices);
    expect(a.receipts).not.toEqual(b.receipts);
  });

  it("does not mutate existing customer histories when appending new customers", () => {
    const baseConfig = makeBaseConfig({
      customers: {
        mode: "weighted",
        totalCustomers: 10,
        weights: {
          reliable: 0.5,
          frequently_delayed: 0.3,
          highly_variable: 0.2,
        },
      },
    });
    const expandedConfig = makeBaseConfig({
      customers: {
        mode: "weighted",
        totalCustomers: 15,
        weights: {
          reliable: 0.5,
          frequently_delayed: 0.3,
          highly_variable: 0.2,
        },
      },
    });

    const baseLedger = generateSyntheticLedger(baseConfig);
    const expandedLedger = generateSyntheticLedger(expandedConfig);

    expect(expandedLedger.customers.slice(0, 10)).toEqual(baseLedger.customers);

    const baseCustomerIds = new Set(baseLedger.customers.map((c) => c.id));
    expect(expandedLedger.invoices.filter((inv) => baseCustomerIds.has(inv.customerId))).toEqual(
      baseLedger.invoices,
    );
    expect(expandedLedger.receipts.filter((r) => baseCustomerIds.has(r.customerId))).toEqual(
      baseLedger.receipts,
    );
    const baseReceiptIds = new Set(baseLedger.receipts.map((r) => r.id));
    expect(expandedLedger.allocations.filter((a) => baseReceiptIds.has(a.receiptId))).toEqual(
      baseLedger.allocations,
    );
  });
});

describe("@dueflow/synth financial correctness & invariants", () => {
  it("passes all ledger invariants across preset and mixed configurations", () => {
    const preset = DEFAULT_SCENARIO_PRESETS.balanced_sme;
    expect(preset).toBeDefined();
    if (!preset) {
      return;
    }

    const ledger = generateSyntheticLedger({
      ...preset.config,
      seed: "preset-check",
      startDate: "2026-01-01",
      observationDate: "2026-06-30",
    });

    const result = validateLedgerInvariants(ledger);
    expect(result.violations).toEqual([]);
    expect(result.valid).toBe(true);
  });

  it("enforces receipt conservation, invoice conservation, and status consistency", () => {
    const ledger = generateSyntheticLedger(makeBaseConfig());
    expect(validateLedgerInvariants(ledger).valid).toBe(true);

    const allocByReceipt = new Map<string, number>();
    const allocByInvoice = new Map<string, number>();
    for (const alloc of ledger.allocations) {
      allocByReceipt.set(
        alloc.receiptId,
        (allocByReceipt.get(alloc.receiptId) ?? 0) + alloc.amountPaise,
      );
      allocByInvoice.set(
        alloc.invoiceId,
        (allocByInvoice.get(alloc.invoiceId) ?? 0) + alloc.amountPaise,
      );
    }

    for (const receipt of ledger.receipts) {
      expect((allocByReceipt.get(receipt.id) ?? 0) + receipt.unallocatedPaise).toBe(
        receipt.amountPaise,
      );
    }

    for (const invoice of ledger.invoices) {
      expect(allocByInvoice.get(invoice.id) ?? 0).toBe(invoice.paidPaise);
      expect(invoice.paidPaise + invoice.outstandingPaise).toBe(invoice.amountPaise);
    }
  });

  it("detects tampered over-allocations and future payment dates", () => {
    const ledger = generateSyntheticLedger(
      makeBaseConfig({
        customers: { mode: "counts", counts: { reliable: 3 } },
      }),
    );

    const firstReceipt = ledger.receipts[0];
    expect(firstReceipt).toBeDefined();
    if (!firstReceipt) {
      return;
    }

    const tampered = {
      ...ledger,
      receipts: [
        {
          ...firstReceipt,
          paymentDate: "2026-07-15",
          unallocatedPaise: firstReceipt.unallocatedPaise + 500,
        },
        ...ledger.receipts.slice(1),
      ],
    };

    const result = validateLedgerInvariants(tampered);
    expect(result.valid).toBe(false);
    expect(result.violations.some((v) => v.invariant === "observation_boundary")).toBe(true);
    expect(result.violations.some((v) => v.invariant === "receipt_conservation")).toBe(true);
  });
});

describe("@dueflow/synth payment behaviour and censoring", () => {
  it("represents paid, partially_paid, and unpaid invoices without future events", () => {
    const ledger = generateSyntheticLedger(
      makeBaseConfig({
        customers: {
          mode: "counts",
          counts: {
            reliable: 10,
            frequently_delayed: 15,
            highly_variable: 15,
            low_history: 10,
          },
        },
      }),
    );

    const statuses = new Set(ledger.invoices.map((inv) => inv.status));
    expect(statuses.has("paid")).toBe(true);
    expect(statuses.has("partially_paid")).toBe(true);
    expect(statuses.has("unpaid")).toBe(true);

    const obsDay = parseIsoDateToDayNumber(ledger.observationDate);
    for (const receipt of ledger.receipts) {
      expect(parseIsoDateToDayNumber(receipt.paymentDate)).toBeLessThanOrEqual(obsDay);
    }
    for (const alloc of ledger.allocations) {
      expect(parseIsoDateToDayNumber(alloc.allocationDate)).toBeLessThanOrEqual(obsDay);
    }

    const partialInvoices = ledger.invoices.filter((i) => i.status === "partially_paid");
    for (const inv of partialInvoices) {
      expect(inv.paidPaise).toBeGreaterThan(0);
      expect(inv.outstandingPaise).toBeGreaterThan(0);
      expect(inv.paidPaise + inv.outstandingPaise).toBe(inv.amountPaise);
    }
  });

  it("produces measurably higher payment delays for frequently_delayed than reliable customers", () => {
    const ledger = generateSyntheticLedger(
      makeBaseConfig({
        seed: "behaviour-separation",
        startDate: "2025-01-01",
        observationDate: "2026-06-30",
        customers: {
          mode: "counts",
          counts: {
            reliable: 40,
            frequently_delayed: 40,
          },
        },
        invoiceCountRange: { min: 10, max: 10 },
      }),
    );

    const customerBehaviour = new Map(ledger.customers.map((c) => [c.id, c.behaviour]));
    const invoiceById = new Map(ledger.invoices.map((inv) => [inv.id, inv]));

    const delaysByBehaviour: Record<string, number[]> = {
      reliable: [],
      frequently_delayed: [],
    };

    for (const alloc of ledger.allocations) {
      const inv = invoiceById.get(alloc.invoiceId);
      if (!inv) {
        continue;
      }
      const behaviour = customerBehaviour.get(inv.customerId);
      if (behaviour === "reliable" || behaviour === "frequently_delayed") {
        const delay =
          parseIsoDateToDayNumber(alloc.allocationDate) - parseIsoDateToDayNumber(inv.dueDate);
        delaysByBehaviour[behaviour]?.push(delay);
      }
    }

    const mean = (nums: number[]): number =>
      nums.reduce((sum, n) => sum + n, 0) / Math.max(1, nums.length);

    const reliableMean = mean(delaysByBehaviour.reliable ?? []);
    const delayedMean = mean(delaysByBehaviour.frequently_delayed ?? []);

    expect(delayedMean).toBeGreaterThan(reliableMean + 10);
  });

  it("bounds low_history customers to limited recent invoices", () => {
    const ledger = generateSyntheticLedger(
      makeBaseConfig({
        startDate: "2025-01-01",
        observationDate: "2026-06-30",
        customers: {
          mode: "counts",
          counts: { low_history: 20 },
        },
        invoiceCountRange: { min: 10, max: 20 },
      }),
    );

    const obsDay = parseIsoDateToDayNumber(ledger.observationDate);
    for (const customer of ledger.customers) {
      const custInvoices = ledger.invoices.filter((i) => i.customerId === customer.id);
      expect(custInvoices.length).toBeLessThanOrEqual(3);
      expect(parseIsoDateToDayNumber(customer.createdAt)).toBeGreaterThanOrEqual(obsDay - 45);
    }
  });
});

describe("@dueflow/synth validation & edge cases", () => {
  it("accepts a zero-customer configuration and returns a valid empty ledger", () => {
    const ledger = generateSyntheticLedger(
      makeBaseConfig({
        customers: { mode: "counts", counts: {} },
      }),
    );

    expect(ledger.customers).toEqual([]);
    expect(ledger.invoices).toEqual([]);
    expect(ledger.receipts).toEqual([]);
    expect(ledger.allocations).toEqual([]);
    expect(validateLedgerInvariants(ledger).valid).toBe(true);
  });

  it("rejects invalid calendar dates and impossible date ranges", () => {
    expect(() => validateSynthConfig(makeBaseConfig({ startDate: "2026-02-30" }))).toThrowError(
      SynthValidationError,
    );

    expect(() =>
      validateSynthConfig(makeBaseConfig({ observationDate: "2025-02-29" })),
    ).toThrowError(SynthValidationError);

    expect(() =>
      validateSynthConfig(
        makeBaseConfig({ startDate: "2026-07-01", observationDate: "2026-06-30" }),
      ),
    ).toThrowError(SynthValidationError);
  });

  it("rejects negative/non-integer amounts, invalid counts, ranges, and credit terms", () => {
    expect(() =>
      validateSynthConfig(makeBaseConfig({ invoiceAmountRangePaise: { min: -100, max: 1000 } })),
    ).toThrowError(SynthValidationError);

    expect(() =>
      validateSynthConfig(makeBaseConfig({ invoiceAmountRangePaise: { min: 10.5, max: 1000 } })),
    ).toThrowError(SynthValidationError);

    expect(() =>
      validateSynthConfig(makeBaseConfig({ invoiceAmountRangePaise: { min: 5000, max: 1000 } })),
    ).toThrowError(SynthValidationError);

    expect(() =>
      validateSynthConfig(
        makeBaseConfig({
          customers: { mode: "counts", counts: { reliable: -1 } },
        }),
      ),
    ).toThrowError(SynthValidationError);

    expect(() =>
      validateSynthConfig(makeBaseConfig({ invoiceCountRange: { min: 10, max: 2 } })),
    ).toThrowError(SynthValidationError);

    expect(() => validateSynthConfig(makeBaseConfig({ creditTermsDays: [] }))).toThrowError(
      SynthValidationError,
    );

    expect(() => validateSynthConfig(makeBaseConfig({ creditTermsDays: [-15] }))).toThrowError(
      SynthValidationError,
    );
  });

  it("rejects out-of-range customerOverrides indices in both modes and whitespace names", () => {
    expect(() =>
      validateSynthConfig(
        makeBaseConfig({
          customers: { mode: "counts", counts: { reliable: 2, low_history: 1 } },
          customerOverrides: [{ customerIndex: 3, behaviour: "reliable" }],
        }),
      ),
    ).toThrowError(SynthValidationError);

    expect(() =>
      validateSynthConfig(
        makeBaseConfig({
          customers: { mode: "weighted", totalCustomers: 4, weights: { reliable: 1 } },
          customerOverrides: [{ customerIndex: 4, creditTermsDays: 30 }],
        }),
      ),
    ).toThrowError(SynthValidationError);

    expect(() =>
      validateSynthConfig(
        makeBaseConfig({
          customers: { mode: "counts", counts: { reliable: 2 } },
          customerOverrides: [{ customerIndex: -1 }],
        }),
      ),
    ).toThrowError(SynthValidationError);

    expect(() =>
      validateSynthConfig(
        makeBaseConfig({
          customers: { mode: "counts", counts: { reliable: 2 } },
          customerOverrides: [{ customerIndex: 0, name: "   " }],
        }),
      ),
    ).toThrowError(SynthValidationError);
  });
});

describe("@dueflow/synth receipt grouping & allocation regressions", () => {
  it("preserves distinct simulated payment dates across invoices instead of collapsing them", () => {
    const ledger = generateSyntheticLedger(
      makeBaseConfig({
        seed: "distinct-dates-regression",
        startDate: "2025-01-01",
        observationDate: "2026-06-30",
        customers: { mode: "counts", counts: { reliable: 1 } },
        invoiceCountRange: { min: 12, max: 12 },
        creditTermsDays: [30],
      }),
    );

    const uniqueReceiptDates = new Set(ledger.receipts.map((r) => r.paymentDate));
    expect(uniqueReceiptDates.size).toBeGreaterThan(5);
    expect(ledger.receipts.length).toBe(uniqueReceiptDates.size);

    const invoiceById = new Map(ledger.invoices.map((inv) => [inv.id, inv]));
    for (const alloc of ledger.allocations) {
      const inv = invoiceById.get(alloc.invoiceId);
      expect(inv).toBeDefined();
      if (!inv) {
        continue;
      }
      const delayFromDue =
        parseIsoDateToDayNumber(alloc.allocationDate) - parseIsoDateToDayNumber(inv.dueDate);
      // Reliable invoices should stay near dueDate, never pulled back to an unrelated earlier invoice
      expect(delayFromDue).toBeGreaterThanOrEqual(-15);
    }
  });

  it("groups same-customer same-day payments into one receipt allocating across multiple invoices, without mixing customers", () => {
    const ledger = generateSyntheticLedger(
      makeBaseConfig({
        seed: "same-day-multi-invoice",
        startDate: "2026-06-30",
        observationDate: "2026-06-30",
        customers: { mode: "counts", counts: { reliable: 2 } },
        invoiceCountRange: { min: 8, max: 8 },
        creditTermsDays: [0],
      }),
    );

    expect(validateLedgerInvariants(ledger).valid).toBe(true);

    // Each customer has at most 1 receipt on 2026-06-30, and customers are never grouped together
    for (const customer of ledger.customers) {
      const custReceipts = ledger.receipts.filter((r) => r.customerId === customer.id);
      expect(custReceipts.length).toBe(1);
      const receipt = custReceipts[0];
      expect(receipt).toBeDefined();
      if (!receipt) {
        continue;
      }
      const receiptAllocs = ledger.allocations.filter((a) => a.receiptId === receipt.id);
      expect(receiptAllocs.length).toBeGreaterThan(1);

      const allocatedInvoices = new Set(receiptAllocs.map((a) => a.invoiceId));
      expect(allocatedInvoices.size).toBe(receiptAllocs.length);

      const sumAllocated = receiptAllocs.reduce((sum, a) => sum + a.amountPaise, 0);
      expect(sumAllocated + receipt.unallocatedPaise).toBe(receipt.amountPaise);
    }
  });

  it("allows different receipts on the same invoice and rejects duplicate (receiptId, invoiceId) pairs", () => {
    const validLedger = {
      seed: "manual",
      startDate: "2026-01-01",
      observationDate: "2026-06-30",
      customers: [
        {
          id: "cust_1",
          name: "Test Customer",
          behaviour: "reliable" as const,
          creditTermsDays: 30,
          createdAt: "2026-01-01",
        },
      ],
      invoices: [
        {
          id: "inv_1",
          customerId: "cust_1",
          issueDate: "2026-01-10",
          dueDate: "2026-02-09",
          amountPaise: 10_000,
          paidPaise: 10_000,
          outstandingPaise: 0,
          status: "paid" as const,
        },
      ],
      receipts: [
        {
          id: "rcpt_1",
          customerId: "cust_1",
          paymentDate: "2026-02-05",
          amountPaise: 4_000,
          unallocatedPaise: 0,
        },
        {
          id: "rcpt_2",
          customerId: "cust_1",
          paymentDate: "2026-02-15",
          amountPaise: 6_000,
          unallocatedPaise: 0,
        },
      ],
      allocations: [
        {
          id: "alloc_1",
          receiptId: "rcpt_1",
          invoiceId: "inv_1",
          amountPaise: 4_000,
          allocationDate: "2026-02-05",
        },
        {
          id: "alloc_2",
          receiptId: "rcpt_2",
          invoiceId: "inv_1",
          amountPaise: 6_000,
          allocationDate: "2026-02-15",
        },
      ],
    };

    expect(validateLedgerInvariants(validLedger).valid).toBe(true);

    const duplicatePairLedger = {
      ...validLedger,
      receipts: [
        {
          id: "rcpt_1",
          customerId: "cust_1",
          paymentDate: "2026-02-05",
          amountPaise: 10_000,
          unallocatedPaise: 0,
        },
      ],
      allocations: [
        {
          id: "alloc_1",
          receiptId: "rcpt_1",
          invoiceId: "inv_1",
          amountPaise: 4_000,
          allocationDate: "2026-02-05",
        },
        {
          id: "alloc_2",
          receiptId: "rcpt_1",
          invoiceId: "inv_1",
          amountPaise: 6_000,
          allocationDate: "2026-02-05",
        },
      ],
    };

    const result = validateLedgerInvariants(duplicatePairLedger);
    expect(result.valid).toBe(false);
    expect(result.violations.some((v) => v.invariant === "unique_receipt_invoice_pair")).toBe(true);
  });
});

describe("@dueflow/synth scale", () => {
  it("generates and validates 5,000+ invoices efficiently", () => {
    const ledger = generateSyntheticLedger(
      makeBaseConfig({
        seed: "scale-5000",
        startDate: "2025-01-01",
        observationDate: "2026-06-30",
        customers: {
          mode: "counts",
          counts: {
            reliable: 200,
            frequently_delayed: 150,
            highly_variable: 100,
            low_history: 50,
          },
        },
        invoiceCountRange: { min: 11, max: 13 },
      }),
    );

    expect(ledger.invoices.length).toBeGreaterThanOrEqual(5000);
    const validation = validateLedgerInvariants(ledger);
    expect(validation.violations).toEqual([]);
    expect(validation.valid).toBe(true);
  });
});
