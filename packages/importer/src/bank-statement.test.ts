import { describe, expect, it } from "vitest";
import {
  ImporterError,
  MAX_IMPORT_FILE_BYTES,
  MAX_IMPORT_ROWS,
  parseAndValidateBankStatementFile,
  suggestBankStatementMapping,
  validateBankStatementTable,
} from "./index";

describe("@dueflow/importer bank statement CSV parser & validator", () => {
  it("parses Indian dates/currency, debit-only & credit-only rows, blank/zero cells, and optional balance", async () => {
    const csv = [
      "txn_date,description,utr,debit,credit,balance",
      '15/12/2026,"NEFT-APEX INDUSTRIES",UTR001,,"₹1,25,000.50","₹5,40,000.00"',
      '16-12-2026,"POWER UTILITY BILL",UTR002,"Rs. 18,500",0.00,"₹5,21,500.00"',
      '2026-12-17,"STEEL SUPPLIER",UTR003,INR 40000,-,"₹4,81,500.00"',
    ].join("\n");

    const preview = await parseAndValidateBankStatementFile({
      buffer: new TextEncoder().encode(csv),
      fileName: "statement.csv",
    });

    expect(preview.format).toBe("csv");
    expect(preview.invalidRows).toHaveLength(0);
    expect(preview.validRows).toHaveLength(3);

    expect(preview.validRows[0]).toMatchObject({
      rowNumber: 2,
      txnDate: "2026-12-15",
      description: "NEFT-APEX INDUSTRIES",
      reference: "UTR001",
      direction: "credit",
      amountPaise: 12_500_050,
      balancePaise: 54_000_000,
      occurrenceIndex: 1,
      isPotentialDuplicateInFile: false,
    });
    expect(preview.validRows[1]).toMatchObject({
      rowNumber: 3,
      txnDate: "2026-12-16",
      direction: "debit",
      amountPaise: 1_850_000,
    });
    expect(preview.validRows[2]).toMatchObject({
      rowNumber: 4,
      txnDate: "2026-12-17",
      direction: "debit",
      amountPaise: 4_000_000,
    });
  });

  it("supports signed amounts only when an explicit signedAmountConvention is provided", async () => {
    const csv = [
      "date,narration,ref,amount",
      "20/12/2026,CUSTOMER RECEIPT,REF1,+25000",
      "21/12/2026,SUPPLIER DEBIT,REF2,-10000",
    ].join("\n");
    const buffer = new TextEncoder().encode(csv);

    await expect(
      parseAndValidateBankStatementFile({
        buffer,
        fileName: "signed.csv",
      }),
    ).rejects.toThrowError(ImporterError);

    const creditPos = await parseAndValidateBankStatementFile({
      buffer,
      fileName: "signed.csv",
      signedAmountConvention: "positive_credit_negative_debit",
    });
    expect(creditPos.validRows[0]?.direction).toBe("credit");
    expect(creditPos.validRows[1]?.direction).toBe("debit");

    const debitPos = await parseAndValidateBankStatementFile({
      buffer,
      fileName: "signed.csv",
      signedAmountConvention: "positive_debit_negative_credit",
    });
    expect(debitPos.validRows[0]?.direction).toBe("debit");
    expect(debitPos.validRows[1]?.direction).toBe("credit");
  });

  it("rejects both debit & credit populated, negative debit/credit, invalid dates, and zero-only rows", async () => {
    const csv = [
      "txn_date,description,debit,credit",
      "15/12/2026,BOTH POPULATED,1000,2000",
      "15/12/2026,NEGATIVE DEBIT,-500,",
      "15/12/2026,ZERO BOTH,0,0.00",
      "31/02/2026,BAD DATE,,5000",
      "15/12/2026,MALFORMED,abc,",
    ].join("\n");

    const preview = await parseAndValidateBankStatementFile({
      buffer: new TextEncoder().encode(csv),
      fileName: "errors.csv",
    });

    expect(preview.validRows).toHaveLength(0);
    expect(preview.invalidRows).toHaveLength(5);
    expect(preview.invalidRows.map((r) => r.rowNumber)).toEqual([2, 3, 4, 5, 6]);
  });

  it("preserves duplicate-looking rows with occurrenceIndex and flags them in warnings", async () => {
    const csv = [
      "txn_date,description,utr,credit",
      "20/12/2026,UPI/CUST-01,,10000",
      "20/12/2026,UPI/CUST-01,,10000",
    ].join("\n");

    const preview = await parseAndValidateBankStatementFile({
      buffer: new TextEncoder().encode(csv),
      fileName: "dups.csv",
    });

    expect(preview.validRows).toHaveLength(2);
    expect(preview.validRows[0]?.occurrenceIndex).toBe(1);
    expect(preview.validRows[0]?.isPotentialDuplicateInFile).toBe(false);
    expect(preview.validRows[1]?.occurrenceIndex).toBe(2);
    expect(preview.validRows[1]?.isPotentialDuplicateInFile).toBe(true);
    expect(preview.duplicateRowNumbers).toEqual([3]);
    expect(preview.warnings).toHaveLength(1);
  });

  it("supports custom explicit column mapping and enforces 5 MB and 10,000 row limits", async () => {
    const customCsv = [
      "Posted On,Memo,Chq,Paid Out,Paid In",
      "01/01/2027,Custom Header Receipt,UTR99,,7500",
    ].join("\n");

    const autoMap = suggestBankStatementMapping([
      "Posted On",
      "Memo",
      "Chq",
      "Paid Out",
      "Paid In",
    ]);
    expect(autoMap.txnDate).toBeUndefined();

    const preview = await parseAndValidateBankStatementFile({
      buffer: new TextEncoder().encode(customCsv),
      fileName: "custom.csv",
      mapping: {
        txnDate: "Posted On",
        description: "Memo",
        reference: "Chq",
        debit: "Paid Out",
        credit: "Paid In",
      },
    });
    expect(preview.validRows).toHaveLength(1);
    expect(preview.validRows[0]).toMatchObject({
      txnDate: "2027-01-01",
      direction: "credit",
      amountPaise: 750_000,
      reference: "UTR99",
    });

    await expect(
      parseAndValidateBankStatementFile({
        buffer: new Uint8Array(MAX_IMPORT_FILE_BYTES + 1),
        fileName: "huge.csv",
      }),
    ).rejects.toThrowError(ImporterError);

    const tooManyRows = Array.from({ length: MAX_IMPORT_ROWS + 1 }, () => ({
      txn_date: "2027-01-01",
      credit: "100",
    }));
    expect(() =>
      validateBankStatementTable(
        { headers: ["txn_date", "credit"], rows: tooManyRows },
        { format: "csv" },
      ),
    ).toThrowError(ImporterError);

    expect(() =>
      validateBankStatementTable(
        {
          headers: ["txn_date", "credit", "amount"],
          rows: [{ txn_date: "2027-01-01", credit: "100", amount: "100" }],
        },
        {
          format: "csv",
          mapping: { txnDate: "txn_date", credit: "credit", signedAmount: "amount" },
          signedAmountConvention: "positive_credit_negative_debit",
        },
      ),
    ).toThrowError(ImporterError);
  });
});
