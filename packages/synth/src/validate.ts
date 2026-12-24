import { BEHAVIOUR_KINDS } from "./profiles.js";
import {
  SynthValidationError,
  type CustomerBehaviourKind,
  type InvoiceStatus,
  type IsoDateString,
  type LedgerInvariantViolation,
  type LedgerValidationResult,
  type SynthConfig,
  type SyntheticLedger,
} from "./types.js";

const ISO_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_PER_DAY = 86_400_000;
const VALID_BEHAVIOUR_SET = new Set<string>(BEHAVIOUR_KINDS);

/**
 * Parses a strict YYYY-MM-DD calendar date into an integer UTC day number.
 * Throws SynthValidationError if the format or calendar date is invalid.
 */
export function parseIsoDateToDayNumber(date: string, fieldName = "date"): number {
  const match = ISO_DATE_PATTERN.exec(date);
  if (!match) {
    throw new SynthValidationError(`${fieldName} must be a valid YYYY-MM-DD date, got "${date}"`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  const utcMs = Date.UTC(year, month - 1, day);
  const check = new Date(utcMs);
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    throw new SynthValidationError(`${fieldName} is not a valid calendar date: "${date}"`);
  }

  return Math.floor(utcMs / MS_PER_DAY);
}

/** Formats an integer UTC day number back to YYYY-MM-DD. */
export function dayNumberToIsoDate(dayNumber: number): IsoDateString {
  const d = new Date(dayNumber * MS_PER_DAY);
  const year = String(d.getUTCFullYear()).padStart(4, "0");
  const month = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/** Returns true if the string is a valid YYYY-MM-DD calendar date. */
export function isValidIsoDate(date: string): boolean {
  try {
    parseIsoDateToDayNumber(date);
    return true;
  } catch {
    return false;
  }
}

function assertSafeInt(value: unknown, fieldName: string, minValue: number): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < minValue) {
    throw new SynthValidationError(
      `${fieldName} must be a safe integer >= ${minValue}, got ${String(value)}`,
    );
  }
  return value;
}

function assertBehaviourKind(value: string, fieldName: string): CustomerBehaviourKind {
  if (!VALID_BEHAVIOUR_SET.has(value)) {
    throw new SynthValidationError(`${fieldName} has unsupported behaviour "${value}"`);
  }
  return value as CustomerBehaviourKind;
}

/**
 * Validates SynthConfig and throws SynthValidationError on any invalid input.
 */
export function validateSynthConfig(config: SynthConfig): void {
  if (typeof config !== "object" || config === null) {
    throw new SynthValidationError("config must be a non-null object");
  }

  if (typeof config.seed === "string") {
    if (config.seed.trim().length === 0) {
      throw new SynthValidationError("seed string must not be empty");
    }
  } else if (typeof config.seed === "number") {
    if (!Number.isFinite(config.seed)) {
      throw new SynthValidationError("seed number must be finite");
    }
  } else {
    throw new SynthValidationError("seed must be a non-empty string or finite number");
  }

  const startDay = parseIsoDateToDayNumber(config.startDate, "startDate");
  const obsDay = parseIsoDateToDayNumber(config.observationDate, "observationDate");
  if (startDay > obsDay) {
    throw new SynthValidationError(
      `startDate (${config.startDate}) must be <= observationDate (${config.observationDate})`,
    );
  }

  if (typeof config.customers !== "object" || config.customers === null) {
    throw new SynthValidationError("customers configuration is required");
  }

  let effectiveCustomerCount = 0;
  if (config.customers.mode === "counts") {
    if (typeof config.customers.counts !== "object" || config.customers.counts === null) {
      throw new SynthValidationError("customers.counts must be an object");
    }
    for (const [key, count] of Object.entries(config.customers.counts)) {
      assertBehaviourKind(key, `customers.counts.${key}`);
      if (count !== undefined) {
        effectiveCustomerCount += assertSafeInt(count, `customers.counts.${key}`, 0);
      }
    }
  } else if (config.customers.mode === "weighted") {
    const total = assertSafeInt(config.customers.totalCustomers, "customers.totalCustomers", 0);
    effectiveCustomerCount = total;
    if (typeof config.customers.weights !== "object" || config.customers.weights === null) {
      throw new SynthValidationError("customers.weights must be an object");
    }
    let totalWeight = 0;
    for (const [key, weight] of Object.entries(config.customers.weights)) {
      assertBehaviourKind(key, `customers.weights.${key}`);
      if (weight !== undefined) {
        if (typeof weight !== "number" || !Number.isFinite(weight) || weight < 0) {
          throw new SynthValidationError(`customers.weights.${key} must be a finite number >= 0`);
        }
        totalWeight += weight;
      }
    }
    if (total > 0 && totalWeight <= 0) {
      throw new SynthValidationError(
        "customers.weights must have a positive total weight when totalCustomers > 0",
      );
    }
  } else {
    throw new SynthValidationError('customers.mode must be "counts" or "weighted"');
  }

  if (
    typeof config.invoiceAmountRangePaise !== "object" ||
    config.invoiceAmountRangePaise === null
  ) {
    throw new SynthValidationError("invoiceAmountRangePaise is required");
  }
  const minAmt = assertSafeInt(
    config.invoiceAmountRangePaise.min,
    "invoiceAmountRangePaise.min",
    1,
  );
  const maxAmt = assertSafeInt(
    config.invoiceAmountRangePaise.max,
    "invoiceAmountRangePaise.max",
    1,
  );
  if (minAmt > maxAmt) {
    throw new SynthValidationError(
      `invoiceAmountRangePaise.min (${minAmt}) must be <= max (${maxAmt})`,
    );
  }

  if (config.invoiceCountRange !== undefined) {
    const minCnt = assertSafeInt(config.invoiceCountRange.min, "invoiceCountRange.min", 0);
    const maxCnt = assertSafeInt(config.invoiceCountRange.max, "invoiceCountRange.max", 0);
    if (minCnt > maxCnt) {
      throw new SynthValidationError(
        `invoiceCountRange.min (${minCnt}) must be <= max (${maxCnt})`,
      );
    }
  }

  if (config.creditTermsDays !== undefined) {
    if (!Array.isArray(config.creditTermsDays) || config.creditTermsDays.length === 0) {
      throw new SynthValidationError("creditTermsDays must be a non-empty array");
    }
    config.creditTermsDays.forEach((days, idx) => {
      assertSafeInt(days, `creditTermsDays[${idx}]`, 0);
    });
  }

  if (config.customerOverrides !== undefined) {
    if (!Array.isArray(config.customerOverrides)) {
      throw new SynthValidationError("customerOverrides must be an array");
    }
    const seenIndices = new Set<number>();
    config.customerOverrides.forEach((override, idx) => {
      const custIdx = assertSafeInt(
        override.customerIndex,
        `customerOverrides[${idx}].customerIndex`,
        0,
      );
      if (custIdx >= effectiveCustomerCount) {
        throw new SynthValidationError(
          `customerOverrides[${idx}].customerIndex (${custIdx}) must be < effective customer count (${effectiveCustomerCount})`,
        );
      }
      if (seenIndices.has(custIdx)) {
        throw new SynthValidationError(
          `Duplicate customerOverrides entry for customerIndex ${custIdx}`,
        );
      }
      seenIndices.add(custIdx);

      if (override.name !== undefined) {
        if (typeof override.name !== "string" || override.name.trim().length === 0) {
          throw new SynthValidationError(
            `customerOverrides[${idx}].name must be a non-empty string`,
          );
        }
      }

      if (override.behaviour !== undefined) {
        assertBehaviourKind(override.behaviour, `customerOverrides[${idx}].behaviour`);
      }
      if (override.creditTermsDays !== undefined) {
        assertSafeInt(override.creditTermsDays, `customerOverrides[${idx}].creditTermsDays`, 0);
      }
      if (override.invoiceCount !== undefined) {
        assertSafeInt(override.invoiceCount, `customerOverrides[${idx}].invoiceCount`, 0);
      }
    });
  }
}

function tryParseDay(date: string): number | null {
  try {
    return parseIsoDateToDayNumber(date);
  } catch {
    return null;
  }
}

function expectedInvoiceStatus(paidPaise: number, amountPaise: number): InvoiceStatus {
  if (paidPaise === 0) {
    return "unpaid";
  }
  if (paidPaise < amountPaise) {
    return "partially_paid";
  }
  return "paid";
}

/**
 * Validates all financial, referential, and temporal invariants on a SyntheticLedger.
 */
export function validateLedgerInvariants(ledger: SyntheticLedger): LedgerValidationResult {
  const violations: LedgerInvariantViolation[] = [];
  const push = (
    entityType: LedgerInvariantViolation["entityType"],
    entityId: string,
    invariant: string,
    message: string,
  ): void => {
    violations.push({ entityType, entityId, invariant, message });
  };

  const startDay = tryParseDay(ledger.startDate);
  const obsDay = tryParseDay(ledger.observationDate);
  if (startDay === null) {
    push("ledger", "root", "valid_date", `Invalid startDate "${ledger.startDate}"`);
  }
  if (obsDay === null) {
    push("ledger", "root", "valid_date", `Invalid observationDate "${ledger.observationDate}"`);
  }
  if (startDay !== null && obsDay !== null && startDay > obsDay) {
    push(
      "ledger",
      "root",
      "date_order",
      `startDate (${ledger.startDate}) > observationDate (${ledger.observationDate})`,
    );
  }

  const customerMap = new Map<string, (typeof ledger.customers)[number]>();
  for (const customer of ledger.customers) {
    if (customerMap.has(customer.id)) {
      push("customer", customer.id, "unique_id", `Duplicate customer id "${customer.id}"`);
    } else {
      customerMap.set(customer.id, customer);
    }
    if (!VALID_BEHAVIOUR_SET.has(customer.behaviour)) {
      push("customer", customer.id, "valid_behaviour", `Invalid behaviour "${customer.behaviour}"`);
    }
    if (!Number.isSafeInteger(customer.creditTermsDays) || customer.creditTermsDays < 0) {
      push(
        "customer",
        customer.id,
        "valid_credit_terms",
        `Invalid creditTermsDays ${customer.creditTermsDays}`,
      );
    }
    const createdDay = tryParseDay(customer.createdAt);
    if (createdDay === null) {
      push("customer", customer.id, "valid_date", `Invalid createdAt "${customer.createdAt}"`);
    } else {
      if (startDay !== null && createdDay < startDay) {
        push("customer", customer.id, "date_order", "createdAt is before startDate");
      }
      if (obsDay !== null && createdDay > obsDay) {
        push("customer", customer.id, "date_order", "createdAt is after observationDate");
      }
    }
  }

  const invoiceMap = new Map<string, (typeof ledger.invoices)[number]>();
  const invoiceDayMap = new Map<string, number>();
  for (const invoice of ledger.invoices) {
    if (invoiceMap.has(invoice.id)) {
      push("invoice", invoice.id, "unique_id", `Duplicate invoice id "${invoice.id}"`);
    } else {
      invoiceMap.set(invoice.id, invoice);
    }
    if (!customerMap.has(invoice.customerId)) {
      push(
        "invoice",
        invoice.id,
        "referential_integrity",
        `Unknown customerId "${invoice.customerId}"`,
      );
    }

    const issueDay = tryParseDay(invoice.issueDate);
    const dueDay = tryParseDay(invoice.dueDate);
    if (issueDay === null) {
      push("invoice", invoice.id, "valid_date", `Invalid issueDate "${invoice.issueDate}"`);
    } else {
      invoiceDayMap.set(invoice.id, issueDay);
      if (startDay !== null && issueDay < startDay) {
        push("invoice", invoice.id, "date_order", "issueDate is before startDate");
      }
      if (obsDay !== null && issueDay > obsDay) {
        push("invoice", invoice.id, "date_order", "issueDate is after observationDate");
      }
    }
    if (dueDay === null) {
      push("invoice", invoice.id, "valid_date", `Invalid dueDate "${invoice.dueDate}"`);
    } else if (issueDay !== null && dueDay < issueDay) {
      push("invoice", invoice.id, "date_order", "dueDate is before issueDate");
    }

    if (!Number.isSafeInteger(invoice.amountPaise) || invoice.amountPaise <= 0) {
      push(
        "invoice",
        invoice.id,
        "positive_integer_paise",
        `amountPaise must be positive safe integer, got ${invoice.amountPaise}`,
      );
    }
    if (!Number.isSafeInteger(invoice.paidPaise) || invoice.paidPaise < 0) {
      push(
        "invoice",
        invoice.id,
        "non_negative_integer_paise",
        `paidPaise must be non-negative safe integer, got ${invoice.paidPaise}`,
      );
    }
    if (!Number.isSafeInteger(invoice.outstandingPaise) || invoice.outstandingPaise < 0) {
      push(
        "invoice",
        invoice.id,
        "non_negative_integer_paise",
        `outstandingPaise must be non-negative safe integer, got ${invoice.outstandingPaise}`,
      );
    }
    if (invoice.paidPaise > invoice.amountPaise) {
      push("invoice", invoice.id, "paid_lte_amount", "paidPaise exceeds amountPaise");
    }
    if (invoice.paidPaise + invoice.outstandingPaise !== invoice.amountPaise) {
      push(
        "invoice",
        invoice.id,
        "invoice_balance_conservation",
        `paidPaise (${invoice.paidPaise}) + outstandingPaise (${invoice.outstandingPaise}) !== amountPaise (${invoice.amountPaise})`,
      );
    }
    const expectedStatus = expectedInvoiceStatus(invoice.paidPaise, invoice.amountPaise);
    if (invoice.status !== expectedStatus) {
      push(
        "invoice",
        invoice.id,
        "invoice_status_consistency",
        `status "${invoice.status}" does not match expected "${expectedStatus}"`,
      );
    }
  }

  const receiptMap = new Map<string, (typeof ledger.receipts)[number]>();
  for (const receipt of ledger.receipts) {
    if (receiptMap.has(receipt.id)) {
      push("receipt", receipt.id, "unique_id", `Duplicate receipt id "${receipt.id}"`);
    } else {
      receiptMap.set(receipt.id, receipt);
    }
    if (!customerMap.has(receipt.customerId)) {
      push(
        "receipt",
        receipt.id,
        "referential_integrity",
        `Unknown customerId "${receipt.customerId}"`,
      );
    }
    const payDay = tryParseDay(receipt.paymentDate);
    if (payDay === null) {
      push("receipt", receipt.id, "valid_date", `Invalid paymentDate "${receipt.paymentDate}"`);
    } else {
      if (startDay !== null && payDay < startDay) {
        push("receipt", receipt.id, "date_order", "paymentDate is before startDate");
      }
      if (obsDay !== null && payDay > obsDay) {
        push(
          "receipt",
          receipt.id,
          "observation_boundary",
          `paymentDate (${receipt.paymentDate}) exceeds observationDate (${ledger.observationDate})`,
        );
      }
    }
    if (!Number.isSafeInteger(receipt.amountPaise) || receipt.amountPaise <= 0) {
      push(
        "receipt",
        receipt.id,
        "positive_integer_paise",
        `amountPaise must be positive safe integer, got ${receipt.amountPaise}`,
      );
    }
    if (!Number.isSafeInteger(receipt.unallocatedPaise) || receipt.unallocatedPaise < 0) {
      push(
        "receipt",
        receipt.id,
        "non_negative_integer_paise",
        `unallocatedPaise must be non-negative safe integer, got ${receipt.unallocatedPaise}`,
      );
    }
  }

  const allocationIds = new Set<string>();
  const receiptInvoicePairs = new Set<string>();
  const allocatedByReceipt = new Map<string, number>();
  const allocatedByInvoice = new Map<string, number>();

  for (const alloc of ledger.allocations) {
    if (allocationIds.has(alloc.id)) {
      push("allocation", alloc.id, "unique_id", `Duplicate allocation id "${alloc.id}"`);
    } else {
      allocationIds.add(alloc.id);
    }
    const pairKey = `${alloc.receiptId}::${alloc.invoiceId}`;
    if (receiptInvoicePairs.has(pairKey)) {
      push(
        "allocation",
        alloc.id,
        "unique_receipt_invoice_pair",
        `Duplicate allocation for receipt "${alloc.receiptId}" and invoice "${alloc.invoiceId}"`,
      );
    } else {
      receiptInvoicePairs.add(pairKey);
    }
    if (!Number.isSafeInteger(alloc.amountPaise) || alloc.amountPaise <= 0) {
      push(
        "allocation",
        alloc.id,
        "positive_integer_paise",
        `amountPaise must be positive safe integer, got ${alloc.amountPaise}`,
      );
    }

    const receipt = receiptMap.get(alloc.receiptId);
    const invoice = invoiceMap.get(alloc.invoiceId);
    if (!receipt) {
      push(
        "allocation",
        alloc.id,
        "referential_integrity",
        `Unknown receiptId "${alloc.receiptId}"`,
      );
    }
    if (!invoice) {
      push(
        "allocation",
        alloc.id,
        "referential_integrity",
        `Unknown invoiceId "${alloc.invoiceId}"`,
      );
    }
    if (receipt && invoice && receipt.customerId !== invoice.customerId) {
      push(
        "allocation",
        alloc.id,
        "customer_ownership",
        `Receipt customer (${receipt.customerId}) differs from invoice customer (${invoice.customerId})`,
      );
    }

    const allocDay = tryParseDay(alloc.allocationDate);
    if (allocDay === null) {
      push(
        "allocation",
        alloc.id,
        "valid_date",
        `Invalid allocationDate "${alloc.allocationDate}"`,
      );
    } else {
      if (obsDay !== null && allocDay > obsDay) {
        push(
          "allocation",
          alloc.id,
          "observation_boundary",
          `allocationDate (${alloc.allocationDate}) exceeds observationDate`,
        );
      }
      if (receipt && alloc.allocationDate !== receipt.paymentDate) {
        push(
          "allocation",
          alloc.id,
          "allocation_date_matches_receipt",
          `allocationDate (${alloc.allocationDate}) !== receipt.paymentDate (${receipt.paymentDate})`,
        );
      }
      const invoiceIssueDay = invoiceDayMap.get(alloc.invoiceId);
      if (invoiceIssueDay !== undefined && allocDay < invoiceIssueDay) {
        push(
          "allocation",
          alloc.id,
          "date_order",
          `allocationDate (${alloc.allocationDate}) is before invoice.issueDate`,
        );
      }
    }

    allocatedByReceipt.set(
      alloc.receiptId,
      (allocatedByReceipt.get(alloc.receiptId) ?? 0) + alloc.amountPaise,
    );
    allocatedByInvoice.set(
      alloc.invoiceId,
      (allocatedByInvoice.get(alloc.invoiceId) ?? 0) + alloc.amountPaise,
    );
  }

  for (const receipt of ledger.receipts) {
    const sumAlloc = allocatedByReceipt.get(receipt.id) ?? 0;
    if (sumAlloc + receipt.unallocatedPaise !== receipt.amountPaise) {
      push(
        "receipt",
        receipt.id,
        "receipt_conservation",
        `allocations (${sumAlloc}) + unallocatedPaise (${receipt.unallocatedPaise}) !== amountPaise (${receipt.amountPaise})`,
      );
    }
  }

  for (const invoice of ledger.invoices) {
    const sumAlloc = allocatedByInvoice.get(invoice.id) ?? 0;
    if (sumAlloc !== invoice.paidPaise) {
      push(
        "invoice",
        invoice.id,
        "invoice_allocation_conservation",
        `sum(allocations) (${sumAlloc}) !== paidPaise (${invoice.paidPaise})`,
      );
    }
  }

  return {
    valid: violations.length === 0,
    violations,
  };
}
