import { diffCalendarDays } from "./dates";
import { EngineValidationError, type IsoDateString } from "./types";

export type BankTransactionClassification =
  | "customer_receipt_candidate"
  | "supplier_payment_candidate"
  | "transfer_or_internal"
  | "refund_or_other"
  | "unclassified";

export type BankMatchCandidateKind =
  | "link_existing_payment"
  | "exact_invoice"
  | "partial_invoice"
  | "combined_invoices"
  | "on_account";

export type BankMatchConfidence = "high" | "medium" | "low";

export interface ReconcileBankTransactionInput {
  readonly id: string;
  readonly txnDate: IsoDateString;
  readonly description: string;
  readonly reference: string | null;
  readonly direction: "credit" | "debit";
  readonly amountPaise: number;
  readonly classification?: BankTransactionClassification;
}

export interface ReconcileCustomerInput {
  readonly customerId: string;
  readonly name: string;
  readonly externalRef: string | null;
}

export interface ReconcileOpenInvoiceInput {
  readonly invoiceId: string;
  readonly invoiceNumber: string;
  readonly customerId: string;
  readonly issueDate: IsoDateString;
  readonly dueDate: IsoDateString;
  readonly outstandingPaise: number;
}

export interface ReconcileExistingPaymentInput {
  readonly paymentId: string;
  readonly customerId: string;
  readonly paymentDate: IsoDateString;
  readonly amountPaise: number;
  readonly reference: string | null;
  readonly alreadyLinked?: boolean;
}

export interface SuggestedInvoiceAllocation {
  readonly invoiceId: string;
  readonly invoiceNumber: string;
  readonly amountPaise: number;
}

export interface BankMatchCandidate {
  readonly kind: BankMatchCandidateKind;
  readonly customerId: string;
  readonly customerName: string;
  readonly existingPaymentId: string | null;
  /** Deterministic ranking score (0..100). Not a probability. */
  readonly score: number;
  readonly confidence: BankMatchConfidence;
  readonly reasons: readonly string[];
  readonly allocations: readonly SuggestedInvoiceAllocation[];
  readonly unallocatedPaise: number;
}

export interface BankClassificationResult {
  readonly classification: BankTransactionClassification;
  readonly reasons: readonly string[];
}

export interface BankTransactionMatchResult {
  readonly classification: BankTransactionClassification;
  readonly classificationReasons: readonly string[];
  readonly candidates: readonly BankMatchCandidate[];
  readonly unmatchedReason: string | null;
}

const TRANSFER_KEYWORDS = [
  "self transfer",
  "internal transfer",
  "inter-account",
  "inter account",
  "own account",
  "contra",
  "sweep",
  "fund transfer between",
  "neft self",
  "imps self",
  "rtgs self",
];

const REFUND_OR_OTHER_KEYWORDS = [
  "refund",
  "reversal",
  "reversed",
  "chargeback",
  "cashback",
  "interest credit",
  "int.pd",
  "int paid",
  "interest paid",
  "fd maturity",
  "dividend",
  "gst refund",
  "tax refund",
  "bank charges",
];

const AMBIGUOUS_DESCRIPTIONS = new Set([
  "",
  "misc",
  "miscellaneous",
  "adjustment",
  "adj",
  "credit",
  "debit",
  "unknown",
  "n/a",
  "na",
  "neft cr",
  "neft credit",
  "imps cr",
  "imps credit",
  "upi cr",
  "upi credit",
  "rtgs cr",
  "rtgs credit",
  "by transfer",
  "to transfer",
  "credit entry",
  "debit entry",
]);

const CUSTOMER_STOP_WORDS = new Set([
  "pvt",
  "ltd",
  "limited",
  "private",
  "llp",
  "inc",
  "corp",
  "co",
  "company",
  "enterprises",
  "industries",
  "traders",
  "india",
  "and",
  "the",
]);

function normalizeAlphaNum(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function extractMeaningfulCustomerTokens(name: string): string[] {
  return name
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length >= 4 && !CUSTOMER_STOP_WORDS.has(token));
}

function matchesCustomerInText(
  customer: ReconcileCustomerInput,
  haystackRaw: string,
): { matched: boolean; reason: string | null } {
  const haystackLower = haystackRaw.toLowerCase();
  const haystackNorm = normalizeAlphaNum(haystackRaw);

  if (customer.externalRef && customer.externalRef.trim().length >= 3) {
    const refNorm = normalizeAlphaNum(customer.externalRef);
    if (refNorm.length >= 3 && haystackNorm.includes(refNorm)) {
      return {
        matched: true,
        reason: `Customer reference "${customer.externalRef.trim()}" found in transaction text`,
      };
    }
  }

  const tokens = extractMeaningfulCustomerTokens(customer.name);
  if (tokens.length > 0) {
    const matchedTokens = tokens.filter((t) => haystackLower.includes(t));
    if (matchedTokens.length > 0) {
      return {
        matched: true,
        reason: `Customer name token "${matchedTokens[0]}" found in description`,
      };
    }
  }

  return { matched: false, reason: null };
}

function confidenceForScore(score: number): BankMatchConfidence {
  if (score >= 75) return "high";
  if (score >= 45) return "medium";
  return "low";
}

function kindPriority(kind: BankMatchCandidateKind): number {
  switch (kind) {
    case "link_existing_payment":
      return 0;
    case "exact_invoice":
      return 1;
    case "combined_invoices":
      return 2;
    case "partial_invoice":
      return 3;
    case "on_account":
      return 4;
  }
}

/**
 * Classifies a bank statement transaction using conservative, deterministic keyword rules.
 */
export function classifyBankTransaction(input: {
  readonly direction: "credit" | "debit";
  readonly description: string;
  readonly reference?: string | null;
}): BankClassificationResult {
  const descLower = input.description.trim().toLowerCase();
  const refLower = (input.reference ?? "").trim().toLowerCase();
  const combined = `${descLower} ${refLower}`.trim();

  for (const kw of TRANSFER_KEYWORDS) {
    if (combined.includes(kw)) {
      return {
        classification: "transfer_or_internal",
        reasons: [`Matched internal-transfer keyword "${kw}"`],
      };
    }
  }

  for (const kw of REFUND_OR_OTHER_KEYWORDS) {
    if (combined.includes(kw)) {
      return {
        classification: "refund_or_other",
        reasons: [`Matched refund/other keyword "${kw}"`],
      };
    }
  }

  if (AMBIGUOUS_DESCRIPTIONS.has(descLower)) {
    return {
      classification: "unclassified",
      reasons: ["Description is blank or too generic for confident classification"],
    };
  }

  if (input.direction === "credit") {
    return {
      classification: "customer_receipt_candidate",
      reasons: ["Incoming credit without transfer, refund, or interest keywords"],
    };
  }

  return {
    classification: "supplier_payment_candidate",
    reasons: ["Outgoing debit without internal-transfer or reversal keywords"],
  };
}

/**
 * Finds 2- or 3-invoice combinations for a single customer whose outstanding amounts sum
 * to targetPaise, ordered deterministically by dueDate asc, issueDate asc, invoiceId asc.
 */
function findCombinedInvoiceAllocation(
  invoices: readonly ReconcileOpenInvoiceInput[],
  targetPaise: number,
): SuggestedInvoiceAllocation[] | null {
  const ordered = [...invoices].sort(
    (a, b) =>
      a.dueDate.localeCompare(b.dueDate) ||
      a.issueDate.localeCompare(b.issueDate) ||
      a.invoiceId.localeCompare(b.invoiceId),
  );
  const limit = Math.min(ordered.length, 25);

  for (let i = 0; i < limit; i++) {
    const a = ordered[i];
    if (!a || a.outstandingPaise >= targetPaise) continue;
    for (let j = i + 1; j < limit; j++) {
      const b = ordered[j];
      if (!b) continue;
      const sum2 = a.outstandingPaise + b.outstandingPaise;
      if (sum2 === targetPaise) {
        return [
          {
            invoiceId: a.invoiceId,
            invoiceNumber: a.invoiceNumber,
            amountPaise: a.outstandingPaise,
          },
          {
            invoiceId: b.invoiceId,
            invoiceNumber: b.invoiceNumber,
            amountPaise: b.outstandingPaise,
          },
        ];
      }
      if (sum2 < targetPaise) {
        for (let k = j + 1; k < limit; k++) {
          const c = ordered[k];
          if (!c) continue;
          if (sum2 + c.outstandingPaise === targetPaise) {
            return [
              {
                invoiceId: a.invoiceId,
                invoiceNumber: a.invoiceNumber,
                amountPaise: a.outstandingPaise,
              },
              {
                invoiceId: b.invoiceId,
                invoiceNumber: b.invoiceNumber,
                amountPaise: b.outstandingPaise,
              },
              {
                invoiceId: c.invoiceId,
                invoiceNumber: c.invoiceNumber,
                amountPaise: c.outstandingPaise,
              },
            ];
          }
        }
      }
    }
  }

  return null;
}

/**
 * Pure deterministic matching engine for bank statement transactions.
 * Produces ranked, explainable match suggestions without side effects or probabilities.
 */
export function matchBankTransaction(params: {
  readonly transaction: ReconcileBankTransactionInput;
  readonly customers: readonly ReconcileCustomerInput[];
  readonly openInvoices: readonly ReconcileOpenInvoiceInput[];
  readonly existingPayments: readonly ReconcileExistingPaymentInput[];
}): BankTransactionMatchResult {
  const { transaction, customers, openInvoices, existingPayments } = params;

  if (!Number.isSafeInteger(transaction.amountPaise) || transaction.amountPaise <= 0) {
    throw new EngineValidationError("transaction.amountPaise must be a positive safe integer");
  }

  const classified = transaction.classification
    ? {
        classification: transaction.classification,
        reasons: ["Classification supplied by caller"],
      }
    : classifyBankTransaction({
        direction: transaction.direction,
        description: transaction.description,
        reference: transaction.reference,
      });

  if (transaction.direction !== "credit") {
    return {
      classification: classified.classification,
      classificationReasons: classified.reasons,
      candidates: [],
      unmatchedReason:
        "Outgoing debit transactions are not matched to customer invoices in reconciliation.",
    };
  }

  if (classified.classification !== "customer_receipt_candidate") {
    return {
      classification: classified.classification,
      classificationReasons: classified.reasons,
      candidates: [],
      unmatchedReason: `Transaction classified as ${classified.classification}; excluded from automatic customer receipt suggestions.`,
    };
  }

  const customerById = new Map(customers.map((c) => [c.customerId, c]));
  const haystackRaw = `${transaction.description} ${transaction.reference ?? ""}`;
  const haystackNorm = normalizeAlphaNum(haystackRaw);
  const txnRefNorm = transaction.reference ? normalizeAlphaNum(transaction.reference) : "";

  const candidates: BankMatchCandidate[] = [];

  // 1. Existing payment linking suggestions (prevents duplicate payment recording)
  for (const pay of existingPayments) {
    if (pay.alreadyLinked || pay.amountPaise !== transaction.amountPaise) {
      continue;
    }
    const customer = customerById.get(pay.customerId);
    if (!customer) {
      continue;
    }
    const payRefNorm = pay.reference ? normalizeAlphaNum(pay.reference) : "";

    // Never link two records with conflicting non-empty references/UTRs.
    if (txnRefNorm.length >= 3 && payRefNorm.length >= 3 && txnRefNorm !== payRefNorm) {
      continue;
    }

    const refMatched =
      txnRefNorm.length >= 4 && payRefNorm.length >= 4 && txnRefNorm === payRefNorm;
    const daysApart = Math.abs(diffCalendarDays(transaction.txnDate, pay.paymentDate));
    const custText = matchesCustomerInText(customer, haystackRaw);

    if (!refMatched && !(daysApart <= 3 && custText.matched)) {
      continue;
    }

    let score = 45;
    const reasons: string[] = ["Exact match with existing recorded payment amount"];
    if (refMatched) {
      score += 50;
      reasons.push(`Reference "${transaction.reference}" matches existing payment`);
    } else if (custText.reason) {
      score += 15;
      reasons.push(custText.reason);
      reasons.push(
        "No matching UTR/reference; verify before linking to avoid merging distinct payments",
      );
    }
    if (daysApart <= 3) {
      score += 5;
      reasons.push(`Payment date within ${daysApart} day(s) of statement date`);
    }
    const clampedScore = Math.min(100, score);

    candidates.push({
      kind: "link_existing_payment",
      customerId: customer.customerId,
      customerName: customer.name,
      existingPaymentId: pay.paymentId,
      score: clampedScore,
      confidence: confidenceForScore(clampedScore),
      reasons,
      allocations: [],
      unallocatedPaise: 0,
    });
  }

  // Group eligible open invoices by customer (enforcing txnDate >= issueDate and outstanding > 0)
  const eligibleByCustomer = new Map<string, ReconcileOpenInvoiceInput[]>();
  for (const inv of openInvoices) {
    if (inv.outstandingPaise <= 0) {
      continue;
    }
    if (diffCalendarDays(transaction.txnDate, inv.issueDate) < 0) {
      continue;
    }
    const list = eligibleByCustomer.get(inv.customerId) ?? [];
    list.push(inv);
    eligibleByCustomer.set(inv.customerId, list);
  }

  // 2. Invoice & customer matches
  for (const customer of customers) {
    const custInvoices = eligibleByCustomer.get(customer.customerId) ?? [];
    const custText = matchesCustomerInText(customer, haystackRaw);

    let hasInvoiceMatchForCustomer = false;

    for (const inv of custInvoices) {
      const invNorm = normalizeAlphaNum(inv.invoiceNumber);
      const invRefMatch = invNorm.length >= 3 && haystackNorm.includes(invNorm);
      const exactAmount = inv.outstandingPaise === transaction.amountPaise;
      const partialAmount = transaction.amountPaise < inv.outstandingPaise;

      if (!invRefMatch && !custText.matched && !exactAmount) {
        continue;
      }

      let score = 0;
      const reasons: string[] = [];

      if (invRefMatch) {
        score += 45;
        reasons.push(`Invoice number "${inv.invoiceNumber}" found in transaction text`);
      }
      if (custText.matched && custText.reason) {
        score += 25;
        reasons.push(custText.reason);
      }

      let kind: BankMatchCandidateKind;
      let allocAmount: number;
      if (exactAmount) {
        score += 25;
        kind = "exact_invoice";
        allocAmount = inv.outstandingPaise;
        reasons.push("Transaction amount equals invoice outstanding balance");
      } else if (partialAmount) {
        score += 15;
        kind = "partial_invoice";
        allocAmount = transaction.amountPaise;
        reasons.push("Transaction amount is a valid partial payment against invoice balance");
      } else {
        // txn > inv.outstandingPaise: cap single-invoice allocation at outstandingPaise
        if (!invRefMatch) {
          continue;
        }
        score += 10;
        kind = "partial_invoice";
        allocAmount = inv.outstandingPaise;
        reasons.push(
          "Invoice referenced in text; remaining receipt amount stays unallocated/on-account",
        );
      }

      if (diffCalendarDays(transaction.txnDate, inv.dueDate) >= -7) {
        score += 5;
        reasons.push("Transaction date aligns with invoice billing/due window");
      }

      const clampedScore = Math.min(100, score);
      if (clampedScore < 25) {
        continue;
      }

      hasInvoiceMatchForCustomer = true;
      candidates.push({
        kind,
        customerId: customer.customerId,
        customerName: customer.name,
        existingPaymentId: null,
        score: clampedScore,
        confidence: confidenceForScore(clampedScore),
        reasons,
        allocations: [
          {
            invoiceId: inv.invoiceId,
            invoiceNumber: inv.invoiceNumber,
            amountPaise: allocAmount,
          },
        ],
        unallocatedPaise: transaction.amountPaise - allocAmount,
      });
    }

    // Combined multi-invoice suggestion for same customer
    if (custInvoices.length >= 2 && custText.matched) {
      const combinedAllocs = findCombinedInvoiceAllocation(custInvoices, transaction.amountPaise);
      if (combinedAllocs) {
        const score = Math.min(100, 25 + 20 + 5);
        hasInvoiceMatchForCustomer = true;
        candidates.push({
          kind: "combined_invoices",
          customerId: customer.customerId,
          customerName: customer.name,
          existingPaymentId: null,
          score,
          confidence: confidenceForScore(score),
          reasons: [
            custText.reason ?? "Customer identified in transaction text",
            `Combined outstanding balances of ${combinedAllocs.map((a) => a.invoiceNumber).join(" + ")} equal transaction amount`,
          ],
          allocations: combinedAllocs,
          unallocatedPaise: 0,
        });
      }
    }

    // On-account suggestion when customer is identified
    if (custText.matched && !hasInvoiceMatchForCustomer) {
      const score = 35;
      candidates.push({
        kind: "on_account",
        customerId: customer.customerId,
        customerName: customer.name,
        existingPaymentId: null,
        score,
        confidence: confidenceForScore(score),
        reasons: [
          custText.reason ?? "Customer identified in transaction text",
          "No specific invoice matched; can be recorded as an on-account receipt (FIFO upon confirmation)",
        ],
        allocations: [],
        unallocatedPaise: transaction.amountPaise,
      });
    }
  }

  candidates.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    const kp = kindPriority(a.kind) - kindPriority(b.kind);
    if (kp !== 0) return kp;
    const custCmp = a.customerId.localeCompare(b.customerId);
    if (custCmp !== 0) return custCmp;
    const aKey = a.allocations.map((x) => x.invoiceId).join(",");
    const bKey = b.allocations.map((x) => x.invoiceId).join(",");
    return aKey.localeCompare(bKey);
  });

  return {
    classification: classified.classification,
    classificationReasons: classified.reasons,
    candidates,
    unmatchedReason:
      candidates.length === 0
        ? "No customer reference, invoice number, or eligible open invoice balance matched this credit."
        : null,
  };
}
