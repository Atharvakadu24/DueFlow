import { describe, expect, it } from "vitest";
import {
  matchBankTransaction,
  prioritiseInvoiceChases,
  runCashFlowForecast,
} from "@dueflow/engine";
import { parseAndValidateBankStatementFile, parseAndValidateImportFile } from "@dueflow/importer";
import { generateSyntheticLedger } from "@dueflow/synth";
import { evaluateForecastAccuracy } from "@/lib/accuracy/validation";
import {
  buildMinimumLlmPromptPayload,
  validateDraftNumericClaims,
  type DraftMessageContext,
} from "@/lib/chase/drafting";
import { evaluateCreditExposure } from "@/lib/credit/engine";
import { computeCustomerPaymentSnapshot } from "@/lib/customers/payment-snapshot";
import { buildForecastInputs } from "@/lib/forecast/input-builder";
import { runScenarioAgainstBaseline } from "@/lib/scenarios/engine";

describe("Dueflow integrated end-to-end journeys (synthetic data, real packages)", () => {
  it("runs Forecast -> Customer Snapshot -> Chase -> Scenario -> Credit -> Accuracy consistently without mutating baseline", () => {
    const asOfDate = "2026-12-30";
    const openingCashPaise = 18_500_000;
    const cashBufferPaise = 10_000_000;

    const ledger = generateSyntheticLedger({
      seed: 20261230,
      startDate: "2026-06-01",
      observationDate: asOfDate,
      customers: {
        mode: "counts",
        counts: {
          reliable: 3,
          frequently_delayed: 2,
          low_history: 1,
        },
      },
      invoiceAmountRangePaise: { min: 1_000_000, max: 8_000_000 },
    });

    const invoiceBalances = ledger.invoices.map((inv) => ({
      invoice_id: inv.id,
      customer_id: inv.customerId,
      issue_date: inv.issueDate,
      due_date: inv.dueDate,
      amount_paise: inv.amountPaise,
      outstanding_paise: inv.outstandingPaise,
      voided_at: null,
    }));

    const receiptById = new Map(ledger.receipts.map((r) => [r.id, r]));
    const paymentAllocations = ledger.allocations.map((a) => ({
      invoice_id: a.invoiceId,
      amount_paise: a.amountPaise,
      payment_date: receiptById.get(a.receiptId)?.paymentDate ?? a.allocationDate,
    }));

    const built = buildForecastInputs({
      orgId: "synth-org",
      cashBufferPaise,
      latestCashBalance: { as_of_date: asOfDate, balance_paise: openingCashPaise },
      invoiceBalances,
      paymentAllocations,
      bills: [
        {
          id: "bill-1",
          due_date: "2027-01-12",
          amount_paise: 6_000_000,
          status: "open",
        },
      ],
      expectedFlows: [],
      asOfDate,
      horizonDays: 56,
    });

    const fastForecastInput = {
      ...built.forecastInput,
      options: { ...built.forecastInput.options, simulations: 500 },
    };

    // Journey 5: Forecast determinism
    const baseline1 = runCashFlowForecast(fastForecastInput);
    const baseline2 = runCashFlowForecast(fastForecastInput);
    expect(baseline1.expectedShortfallPaise).toBe(baseline2.expectedShortfallPaise);
    expect(baseline1.weeklyForecast).toEqual(baseline2.weeklyForecast);

    // Journey 2: Customer Payment Snapshot consistency
    const firstCustomer = ledger.customers[0];
    expect(firstCustomer).toBeDefined();
    if (!firstCustomer) return;

    const allocMap = new Map<
      string,
      { invoiceId: string; amountPaise: number; paymentDate: string }[]
    >();
    for (const a of paymentAllocations) {
      const list = allocMap.get(a.invoice_id) ?? [];
      list.push({
        invoiceId: a.invoice_id,
        amountPaise: a.amount_paise,
        paymentDate: a.payment_date,
      });
      allocMap.set(a.invoice_id, list);
    }

    const custInvoices = invoiceBalances.filter((i) => i.customer_id === firstCustomer.id);
    const snapshot = computeCustomerPaymentSnapshot({
      customerId: firstCustomer.id,
      asOfDate,
      invoices: custInvoices.map((i) => ({
        invoiceId: i.invoice_id,
        customerId: i.customer_id,
        invoiceNumber: i.invoice_id,
        issueDate: i.issue_date,
        dueDate: i.due_date,
        amountPaise: i.amount_paise,
        outstandingPaise: i.outstanding_paise,
        voidedAt: i.voided_at,
      })),
      allocationsByInvoice: allocMap,
    });
    expect(snapshot.totalOutstandingPaise).toBe(snapshot.overduePaise + snapshot.notYetDuePaise);

    // Journey 6: Chase Queue + AI Draft Privacy & Numeric Guardrails
    const openCandidates = built.forecastInput.openInvoices.slice(0, 5).map((inv) => ({
      invoiceId: inv.invoiceId,
      outstandingPaise: inv.outstandingPaise,
      daysOverdue: 5,
    }));
    const chaseResult = prioritiseInvoiceChases({
      forecast: baseline1,
      candidates: openCandidates,
      options: { maxSelections: 3 },
    });
    expect(chaseResult.baselineExpectedShortfallPaise).toBe(baseline1.expectedShortfallPaise);

    const draftCtx: DraftMessageContext = {
      organisationName: "Synthetic Mfg",
      customerName: firstCustomer.name,
      invoiceNumber: "INV-SYN-01",
      dueDate: "2026-12-20",
      outstandingPaise: 1500000,
      outstandingInrFormatted: "₹15,000",
      daysOverdue: 10,
      channel: "email",
      tone: "professional",
      followUpCount: 0,
      lastFollowUpOutcome: null,
      activePromise: null,
    };
    const promptPayload = buildMinimumLlmPromptPayload(draftCtx);
    expect(JSON.stringify(promptPayload)).not.toContain("+91");

    const numericOk = validateDraftNumericClaims(
      "Please settle INV-SYN-01 for ₹15,000 due 2026-12-20 (10 days overdue).",
      draftCtx,
    );
    expect(numericOk).toBe(true);

    // Journey 7: Scenario Studio isolation
    const baselineOpenCount = fastForecastInput.openInvoices.length;
    const scenarioComparison = runScenarioAgainstBaseline(
      fastForecastInput,
      [
        {
          type: "one_time_expense",
          label: "Materials",
          date: "2027-01-10",
          amountPaise: 2_000_000,
        },
      ],
      {
        customerNamesById: new Map(ledger.customers.map((c) => [c.id, c.name])),
        invoiceNumbersById: new Map(),
      },
    );
    expect(fastForecastInput.openInvoices).toHaveLength(baselineOpenCount);
    expect(scenarioComparison.baseline.expectedEndingCashPaise).toBe(
      baseline1.weeklyForecast[baseline1.weeklyForecast.length - 1]?.p50BalancePaise,
    );

    // Journey 8: Credit Decision Intelligence without immediate cash inflation
    const creditEval = evaluateCreditExposure({
      baselineInput: fastForecastInput,
      observations: built.observations,
      customerId: firstCustomer.id,
      customerName: firstCustomer.name,
      proposedAmountPaise: 5_000_000,
      proposedIssueDate: asOfDate,
      proposedDueDate: "2027-01-29",
    });
    expect(creditEval.openingCashPaise).toBe(openingCashPaise);
    expect(creditEval.weeklyComparison[0]?.deltaP50Paise).toBe(0);

    // Journey 9: Forecast Accuracy evaluation
    const accuracy = evaluateForecastAccuracy({
      forecastRuns: [
        {
          id: "run-synth-1",
          asOfDate,
          horizonDays: 56,
          simulations: baseline1.simulations,
          horizonBreachProbability: baseline1.horizonBreachProbability,
          expectedShortfallPaise: baseline1.expectedShortfallPaise,
          dataVersion: 1,
          createdAt: "2026-12-30T00:00:00Z",
          weeklyForecast: baseline1.weeklyForecast,
        },
      ],
      cashBalances: [
        {
          asOfDate: baseline1.weeklyForecast[0]?.date ?? "2027-01-06",
          balancePaise: (baseline1.weeklyForecast[0]?.p50BalancePaise ?? 0) - 100000,
        },
      ],
      todayIso: baseline1.weeklyForecast[0]?.date ?? "2027-01-06",
    });
    expect(accuracy.evaluatedObservations).toBe(1);
    expect(accuracy.maePaise).toBe(100000);
    expect(accuracy.biasPaise).toBe(100000);
    expect(accuracy.pendingHorizonsCount).toBe(7);
  });

  it("runs CSV import + Bank Statement parsing + deterministic matching end-to-end", async () => {
    const invCsv = Buffer.from(
      [
        "customer_ref,invoice_number,issue_date,due_date,amount",
        "CUST-01,INV-2026-01,01/12/2026,15/12/2026,25000.00",
      ].join("\n"),
      "utf8",
    );
    const invPreview = await parseAndValidateImportFile({
      buffer: invCsv,
      fileName: "invoices.csv",
      entityType: "invoices",
    });
    expect(invPreview.validRows).toHaveLength(1);

    const bankCsv = Buffer.from(
      [
        "txn_date,description,reference,debit,credit,balance",
        "21/12/2026,NEFT APEX TRADERS INV-2026-01,UTR9988,,25000.00,125000.00",
        "22/12/2026,NEFT RENT OUTFLOW,UTR9989,15000.00,,110000.00",
      ].join("\n"),
      "utf8",
    );
    const bankPreview = await parseAndValidateBankStatementFile({
      buffer: bankCsv,
      fileName: "statement.csv",
    });
    expect(bankPreview.validRows).toHaveLength(2);

    const creditRow = bankPreview.validRows[0];
    const debitRow = bankPreview.validRows[1];
    expect(creditRow).toBeDefined();
    expect(debitRow).toBeDefined();
    if (!creditRow || !debitRow) return;

    const creditMatch = matchBankTransaction({
      transaction: {
        id: "row-1",
        txnDate: creditRow.txnDate,
        description: creditRow.description,
        reference: creditRow.reference,
        direction: creditRow.direction,
        amountPaise: creditRow.amountPaise,
      },
      customers: [{ customerId: "c1", name: "Apex Traders", externalRef: "CUST-01" }],
      openInvoices: [
        {
          invoiceId: "inv-1",
          invoiceNumber: "INV-2026-01",
          customerId: "c1",
          issueDate: "2026-12-01",
          dueDate: "2026-12-15",
          outstandingPaise: 2500000,
        },
      ],
      existingPayments: [],
    });
    expect(creditMatch.candidates[0]?.kind).toBe("exact_invoice");
    expect(creditMatch.candidates[0]?.allocations[0]?.amountPaise).toBe(2500000);

    const debitMatch = matchBankTransaction({
      transaction: {
        id: "row-2",
        txnDate: debitRow.txnDate,
        description: debitRow.description,
        reference: debitRow.reference,
        direction: debitRow.direction,
        amountPaise: debitRow.amountPaise,
      },
      customers: [{ customerId: "c1", name: "Apex Traders", externalRef: "CUST-01" }],
      openInvoices: [],
      existingPayments: [],
    });
    expect(debitMatch.candidates).toHaveLength(0);
  });
});
