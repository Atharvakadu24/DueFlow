import { BEHAVIOUR_KINDS, BEHAVIOUR_PROFILES } from "./profiles.js";
import { deriveRng } from "./random.js";
import type {
  BehaviourProfile,
  Customer,
  CustomerBehaviourKind,
  CustomerOverride,
  Invoice,
  InvoiceStatus,
  PaymentAllocation,
  PaymentReceipt,
  SynthConfig,
  SyntheticLedger,
} from "./types.js";
import { dayNumberToIsoDate, parseIsoDateToDayNumber, validateSynthConfig } from "./validate.js";

const DEFAULT_INVOICE_COUNT_RANGE = { min: 4, max: 14 } as const;
const DEFAULT_CREDIT_TERMS_DAYS: readonly number[] = [15, 30, 45];

const COMPANY_PREFIXES: readonly string[] = [
  "Apex",
  "Bharat",
  "Crest",
  "Delta",
  "Eastern",
  "Forge",
  "Global",
  "Horizon",
  "Indo",
  "Kaveri",
  "Lumen",
  "Metro",
  "Nova",
  "Omega",
  "Prime",
  "Reliant",
  "Sigma",
  "Titan",
  "United",
  "Vanguard",
  "Western",
  "Zenith",
];

const COMPANY_SUFFIXES: readonly string[] = [
  "Manufacturing",
  "Distributors",
  "Industries",
  "Components",
  "Metals",
  "Logistics",
  "Supplies",
  "Works",
  "Trading",
  "Engineering",
  "Polymers",
  "Fasteners",
];

interface CandidatePayment {
  readonly invoiceIndex: number;
  readonly paymentDay: number;
  readonly amountPaise: number;
}

function buildCustomerBehaviours(config: SynthConfig): CustomerBehaviourKind[] {
  if (config.customers.mode === "counts") {
    const result: CustomerBehaviourKind[] = [];
    for (const kind of BEHAVIOUR_KINDS) {
      const count = config.customers.counts[kind] ?? 0;
      for (let i = 0; i < count; i++) {
        result.push(kind);
      }
    }
    return result;
  }

  const { totalCustomers, weights } = config.customers;
  const weightedItems = BEHAVIOUR_KINDS.map((kind) => ({
    value: kind,
    weight: weights[kind] ?? 0,
  })).filter((item) => item.weight > 0);

  const result: CustomerBehaviourKind[] = [];
  for (let i = 0; i < totalCustomers; i++) {
    const rng = deriveRng(config.seed, "customer-behaviour", i);
    result.push(rng.pickWeighted(weightedItems));
  }
  return result;
}

function sampleInvoiceAmount(
  minPaise: number,
  maxPaise: number,
  rng: ReturnType<typeof deriveRng>,
): number {
  const raw = rng.int(minPaise, maxPaise);
  if (maxPaise - minPaise >= 500) {
    const rounded = Math.round(raw / 100) * 100;
    if (rounded >= minPaise && rounded <= maxPaise) {
      return rounded;
    }
  }
  return raw;
}

function splitIntoPartialAmounts(
  totalPaise: number,
  partsCount: number,
  rng: ReturnType<typeof deriveRng>,
): number[] {
  if (partsCount <= 1 || totalPaise < partsCount) {
    return [totalPaise];
  }
  const weights: number[] = [];
  let sumWeights = 0;
  for (let i = 0; i < partsCount; i++) {
    const w = rng.float(0.2, 1.0);
    weights.push(w);
    sumWeights += w;
  }

  const parts: number[] = [];
  let allocated = 0;
  for (let i = 0; i < partsCount - 1; i++) {
    const weight = weights[i] ?? 1;
    const maxAllowed = totalPaise - allocated - (partsCount - 1 - i);
    const rawPart = Math.max(1, Math.round((totalPaise * weight) / sumWeights));
    const part = Math.min(rawPart, maxAllowed);
    parts.push(part);
    allocated += part;
  }
  parts.push(totalPaise - allocated);
  return parts;
}

function simulateInvoicePayments(
  invoiceIndex: number,
  issueDay: number,
  dueDay: number,
  amountPaise: number,
  obsDay: number,
  profile: BehaviourProfile,
  rng: ReturnType<typeof deriveRng>,
): CandidatePayment[] {
  if (rng.chance(profile.nonPaymentProbability)) {
    return [];
  }

  let delayDays = Math.round(rng.normal(profile.delayMeanDays, profile.delayStdDays));
  if (rng.chance(profile.lateTailProbability)) {
    delayDays += rng.int(5, profile.lateTailExtraDays);
  }
  const firstPayDay = Math.max(issueDay, dueDay + delayDays);

  const isPartial = amountPaise >= 200 && rng.chance(profile.partialPaymentProbability);
  if (!isPartial) {
    return firstPayDay <= obsDay ? [{ invoiceIndex, paymentDay: firstPayDay, amountPaise }] : [];
  }

  const trancheCount = rng.int(2, 3);
  const trancheAmounts = splitIntoPartialAmounts(amountPaise, trancheCount, rng);
  const observed: CandidatePayment[] = [];

  let currentDay = firstPayDay;
  for (let t = 0; t < trancheAmounts.length; t++) {
    const partAmount = trancheAmounts[t];
    if (partAmount === undefined || partAmount <= 0) {
      continue;
    }
    if (t > 0) {
      currentDay += rng.int(7, 25);
    }
    if (currentDay <= obsDay) {
      observed.push({ invoiceIndex, paymentDay: currentDay, amountPaise: partAmount });
    }
  }
  return observed;
}

function deriveInvoiceStatus(paidPaise: number, amountPaise: number): InvoiceStatus {
  if (paidPaise === 0) {
    return "unpaid";
  }
  if (paidPaise < amountPaise) {
    return "partially_paid";
  }
  return "paid";
}

/**
 * Generates a deterministic, right-censored synthetic financial ledger.
 * Pure TypeScript, zero runtime dependencies, independent of @dueflow/engine.
 */
export function generateSyntheticLedger(config: SynthConfig): SyntheticLedger {
  validateSynthConfig(config);

  const startDay = parseIsoDateToDayNumber(config.startDate, "startDate");
  const obsDay = parseIsoDateToDayNumber(config.observationDate, "observationDate");
  const invoiceCountRange = config.invoiceCountRange ?? DEFAULT_INVOICE_COUNT_RANGE;
  const creditTermsOptions = config.creditTermsDays ?? DEFAULT_CREDIT_TERMS_DAYS;

  const overrideMap = new Map<number, CustomerOverride>();
  if (config.customerOverrides) {
    for (const override of config.customerOverrides) {
      overrideMap.set(override.customerIndex, override);
    }
  }

  const behaviours = buildCustomerBehaviours(config);
  const customers: Customer[] = [];
  const invoices: Invoice[] = [];
  const receipts: PaymentReceipt[] = [];
  const allocations: PaymentAllocation[] = [];

  for (let custIdx = 0; custIdx < behaviours.length; custIdx++) {
    const override = overrideMap.get(custIdx);
    const behaviour = override?.behaviour ?? behaviours[custIdx] ?? "reliable";
    const profile = BEHAVIOUR_PROFILES[behaviour];
    const custRng = deriveRng(config.seed, "customer", custIdx);

    const customerId = `cust_${String(custIdx + 1).padStart(4, "0")}`;
    const prefix = custRng.pick(COMPANY_PREFIXES);
    const suffix = custRng.pick(COMPANY_SUFFIXES);
    const name = override?.name ?? `${prefix} ${suffix} #${custIdx + 1}`;
    const creditTermsDays = override?.creditTermsDays ?? custRng.pick(creditTermsOptions);

    const spanDays = obsDay - startDay;
    let createdDay: number;
    if (profile.recentWindowDays !== undefined) {
      const windowStart = Math.max(startDay, obsDay - profile.recentWindowDays);
      const windowMid = windowStart + Math.floor((obsDay - windowStart) * 0.4);
      createdDay = custRng.int(windowStart, windowMid);
    } else {
      const maxCreated = startDay + Math.floor(spanDays * 0.25);
      createdDay = custRng.int(startDay, maxCreated);
    }

    customers.push({
      id: customerId,
      name,
      behaviour,
      creditTermsDays,
      createdAt: dayNumberToIsoDate(createdDay),
    });

    let invoiceCount =
      override?.invoiceCount ?? custRng.int(invoiceCountRange.min, invoiceCountRange.max);
    if (override?.invoiceCount === undefined && profile.maxInvoices !== undefined) {
      invoiceCount = Math.min(invoiceCount, profile.maxInvoices);
    }

    const customerInvoicesDraft: Array<{
      id: string;
      issueDay: number;
      dueDay: number;
      amountPaise: number;
    }> = [];
    const candidatePayments: CandidatePayment[] = [];

    for (let invIdx = 0; invIdx < invoiceCount; invIdx++) {
      const invRng = deriveRng(config.seed, "invoice", custIdx, invIdx);
      const issueDay = invRng.int(createdDay, obsDay);
      const dueDay = issueDay + creditTermsDays;
      const amountPaise = sampleInvoiceAmount(
        config.invoiceAmountRangePaise.min,
        config.invoiceAmountRangePaise.max,
        invRng,
      );

      customerInvoicesDraft.push({
        id: `inv_${custIdx + 1}_${invIdx + 1}`,
        issueDay,
        dueDay,
        amountPaise,
      });

      const invPayments = simulateInvoicePayments(
        invIdx,
        issueDay,
        dueDay,
        amountPaise,
        obsDay,
        profile,
        invRng,
      );
      candidatePayments.push(...invPayments);
    }

    // Group payments strictly by their exact simulated payment date for this customer.
    const groupedByDay = new Map<number, Map<number, number>>();
    for (const payment of candidatePayments) {
      let byInvoice = groupedByDay.get(payment.paymentDay);
      if (!byInvoice) {
        byInvoice = new Map<number, number>();
        groupedByDay.set(payment.paymentDay, byInvoice);
      }
      byInvoice.set(
        payment.invoiceIndex,
        (byInvoice.get(payment.invoiceIndex) ?? 0) + payment.amountPaise,
      );
    }

    const sortedDays = [...groupedByDay.keys()].sort((a, b) => a - b);
    const paidByInvoiceIndex = new Map<number, number>();
    let receiptSeq = 0;
    let allocSeq = 0;

    for (const payDay of sortedDays) {
      const byInvoice = groupedByDay.get(payDay);
      if (!byInvoice || byInvoice.size === 0) {
        continue;
      }

      receiptSeq += 1;
      const receiptId = `rcpt_${custIdx + 1}_${receiptSeq}`;
      const paymentDate = dayNumberToIsoDate(payDay);

      let allocatedTotal = 0;
      const sortedInvoiceIndices = [...byInvoice.keys()].sort((a, b) => a - b);
      for (const invoiceIndex of sortedInvoiceIndices) {
        const amountPaise = byInvoice.get(invoiceIndex);
        const targetInvoice = customerInvoicesDraft[invoiceIndex];
        if (!targetInvoice || amountPaise === undefined || amountPaise <= 0) {
          continue;
        }
        allocSeq += 1;
        allocations.push({
          id: `alloc_${custIdx + 1}_${allocSeq}`,
          receiptId,
          invoiceId: targetInvoice.id,
          amountPaise,
          allocationDate: paymentDate,
        });
        allocatedTotal += amountPaise;
        paidByInvoiceIndex.set(
          invoiceIndex,
          (paidByInvoiceIndex.get(invoiceIndex) ?? 0) + amountPaise,
        );
      }

      const receiptRng = deriveRng(config.seed, "receipt", custIdx, receiptSeq);
      const unallocatedPaise = receiptRng.chance(profile.unallocatedReceiptProbability)
        ? receiptRng.int(100, Math.max(100, Math.min(50_000, Math.floor(allocatedTotal * 0.1))))
        : 0;

      receipts.push({
        id: receiptId,
        customerId,
        paymentDate,
        amountPaise: allocatedTotal + unallocatedPaise,
        unallocatedPaise,
      });
    }

    for (let invIdx = 0; invIdx < customerInvoicesDraft.length; invIdx++) {
      const draft = customerInvoicesDraft[invIdx];
      if (!draft) {
        continue;
      }
      const paidPaise = paidByInvoiceIndex.get(invIdx) ?? 0;
      const outstandingPaise = draft.amountPaise - paidPaise;
      invoices.push({
        id: draft.id,
        customerId,
        issueDate: dayNumberToIsoDate(draft.issueDay),
        dueDate: dayNumberToIsoDate(draft.dueDay),
        amountPaise: draft.amountPaise,
        paidPaise,
        outstandingPaise,
        status: deriveInvoiceStatus(paidPaise, draft.amountPaise),
      });
    }
  }

  return {
    seed: config.seed,
    startDate: config.startDate,
    observationDate: config.observationDate,
    customers,
    invoices,
    receipts,
    allocations,
  };
}
