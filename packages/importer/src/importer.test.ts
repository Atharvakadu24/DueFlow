import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import {
  ImporterError,
  MAX_IMPORT_FILE_BYTES,
  MAX_IMPORT_ROWS,
  parseAndValidateImportFile,
  parseImportDate,
  parsePaiseAmount,
  sanitizeCsvCell,
  validateImportTable,
} from "./index";

describe("@dueflow/importer currency, dates, and CSV formula protection", () => {
  it("parses Indian currency formats into integer paise and rejects negative/malformed values", () => {
    expect(parsePaiseAmount("₹1,25,000.50")).toBe(12_500_050);
    expect(parsePaiseAmount("Rs. 500")).toBe(50_000);
    expect(parsePaiseAmount("INR 12,345")).toBe(1_234_500);
    expect(parsePaiseAmount(100.25)).toBe(10_025);

    expect(parsePaiseAmount("-100")).toBeNull();
    expect(parsePaiseAmount("(1,000)")).toBeNull();
    expect(parsePaiseAmount("0")).toBeNull();
    expect(parsePaiseAmount("12.345")).toBeNull();
    expect(parsePaiseAmount("abc")).toBeNull();
  });

  it("parses DD/MM/YYYY, DD-MM-YYYY, YYYY-MM-DD, and UTC Date objects", () => {
    expect(parseImportDate("25/12/2026")).toBe("2026-12-25");
    expect(parseImportDate("05-01-2026")).toBe("2026-01-05");
    expect(parseImportDate("2026-02-28")).toBe("2026-02-28");
    expect(parseImportDate(new Date(Date.UTC(2026, 2, 15)))).toBe("2026-03-15");

    expect(parseImportDate("31/02/2026")).toBeNull();
    expect(parseImportDate("2025-02-29")).toBeNull();
    expect(parseImportDate("not-a-date")).toBeNull();
  });

  it("neutralizes spreadsheet formula injection in exported CSV cells", () => {
    expect(sanitizeCsvCell("=CMD()")).toBe("'=CMD()");
    expect(sanitizeCsvCell("+1+1")).toBe("'+1+1");
    expect(sanitizeCsvCell("-100")).toBe("'-100");
    expect(sanitizeCsvCell("@SUM(A1)")).toBe("'@SUM(A1)");
    expect(sanitizeCsvCell("Apex Industries")).toBe("Apex Industries");
  });
});

describe("@dueflow/importer CSV, XLSX, limits, and duplicate detection", () => {
  it("parses CSV invoices, flags invalid/duplicate rows, and emits on-account payment warnings", async () => {
    const csv = [
      "customer_name,invoice_number,issue_date,due_date,amount",
      '"Apex, Ltd",INV-001,01/01/2026,31/01/2026,"₹1,25,000.00"',
      '"Apex, Ltd",INV-001,01/01/2026,31/01/2026,5000',
      "Beta Corp,INV-002,15/02/2026,10/02/2026,1000",
      "Gamma Corp,INV-003,01/02/2026,03/03/2026,-500",
    ].join("\n");

    const preview = await parseAndValidateImportFile({
      buffer: new TextEncoder().encode(csv),
      fileName: "invoices.csv",
      entityType: "invoices",
    });

    expect(preview.format).toBe("csv");
    expect(preview.totalRows).toBe(4);
    expect(preview.validRows).toHaveLength(1);
    expect(preview.invalidRows).toHaveLength(3);
    expect(preview.duplicateRowNumbers).toEqual([3]);

    const paymentCsv = [
      "customer_name,payment_date,amount,invoice_number",
      "Apex Ltd,15/02/2026,25000,",
    ].join("\n");
    const paymentPreview = await parseAndValidateImportFile({
      buffer: new TextEncoder().encode(paymentCsv),
      fileName: "payments.csv",
      entityType: "payments",
    });
    expect(paymentPreview.validRows).toHaveLength(1);
    expect(paymentPreview.warnings).toHaveLength(1);
  });

  it("parses .xlsx workbooks and enforces 5 MB and 10,000 row limits", async () => {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("Customers");
    sheet.addRow(["customer_name", "external_ref", "credit_terms_days"]);
    sheet.addRow(["Kaveri Metals", "CUST-01", 45]);
    const xlsxBytes = new Uint8Array(await workbook.xlsx.writeBuffer());

    const preview = await parseAndValidateImportFile({
      buffer: xlsxBytes,
      fileName: "customers.xlsx",
      entityType: "customers",
    });

    expect(preview.format).toBe("xlsx");
    expect(preview.validRows).toEqual([
      {
        rowNumber: 2,
        externalRef: "CUST-01",
        name: "Kaveri Metals",
        email: null,
        phone: null,
        creditTermsDays: 45,
      },
    ]);

    await expect(
      parseAndValidateImportFile({
        buffer: new Uint8Array(MAX_IMPORT_FILE_BYTES + 1),
        fileName: "too-big.csv",
        entityType: "customers",
      }),
    ).rejects.toThrowError(ImporterError);

    const tooManyRows = Array.from({ length: MAX_IMPORT_ROWS + 1 }, (_, i) => ({
      customer_name: `Customer ${i}`,
    }));
    expect(() =>
      validateImportTable(
        { headers: ["customer_name"], rows: tooManyRows },
        { entityType: "customers", format: "csv" },
      ),
    ).toThrowError(ImporterError);
  });

  it("rejects unclosed CSV quotes and duplicate normalized headers", async () => {
    const unclosedCsv = new TextEncoder().encode('name,email\n"Acme Corp,billing@acme.in');
    await expect(
      parseAndValidateImportFile({
        buffer: unclosedCsv,
        fileName: "broken.csv",
        entityType: "customers",
      }),
    ).rejects.toThrowError(/unclosed quoted field/i);

    const dupHeadersCsv = new TextEncoder().encode("Customer Name,customer_name\nApex,Other\n");
    await expect(
      parseAndValidateImportFile({
        buffer: dupHeadersCsv,
        fileName: "dup-headers.csv",
        entityType: "customers",
      }),
    ).rejects.toThrowError(/Duplicate column header/i);
  });

  it("rejects XLSX formula error cells and preserves imported text faithfully", async () => {
    const wb = new ExcelJS.Workbook();
    const sheet = wb.addWorksheet("Customers");
    sheet.addRow(["name", "credit_terms_days"]);
    sheet.addRow([{ formula: "1/0", result: { error: "#DIV/0!" } }, 30]);
    const buf = new Uint8Array(await wb.xlsx.writeBuffer());

    await expect(
      parseAndValidateImportFile({
        buffer: buf,
        fileName: "err.xlsx",
        entityType: "customers",
      }),
    ).rejects.toThrowError(/formula error cell/i);

    const formulaCsv = new TextEncoder().encode("name,credit_terms_days\n=SUM(A1:A2),30\n");
    const preview = await parseAndValidateImportFile({
      buffer: formulaCsv,
      fileName: "literal.csv",
      entityType: "customers",
    });
    expect(preview.validRows).toHaveLength(1);
    expect((preview.validRows[0] as { name: string }).name).toBe("=SUM(A1:A2)");
  });

  it("preserves payments without external reference on same date and amount", async () => {
    const csv = new TextEncoder().encode(
      ["customer_name,payment_date,amount", "Apex,2026-04-01,5000", "Apex,2026-04-01,5000"].join(
        "\n",
      ),
    );

    const preview = await parseAndValidateImportFile({
      buffer: csv,
      fileName: "payments.csv",
      entityType: "payments",
    });

    expect(preview.validRows).toHaveLength(2);
    expect(preview.duplicateRowNumbers).toHaveLength(0);
  });

  it("maps all six payment CSV headers and customer_ref on customer CSVs", async () => {
    const paymentsCsv = new TextEncoder().encode(
      [
        "customer_ref,payment_date,amount,invoice_number,reference,notes",
        "CUST-SYN-01,2026-12-20,50000,,UTR-SYN-01,On-account test",
      ].join("\n"),
    );

    const paymentPreview = await parseAndValidateImportFile({
      buffer: paymentsCsv,
      fileName: "payments.csv",
      entityType: "payments",
    });

    expect(paymentPreview.mapping).toEqual({
      customerRefOrName: "customer_ref",
      paymentDate: "payment_date",
      amount: "amount",
      invoiceNumber: "invoice_number",
      reference: "reference",
      notes: "notes",
    });
    expect(paymentPreview.validRows).toEqual([
      {
        rowNumber: 2,
        customerRefOrName: "CUST-SYN-01",
        paymentDate: "2026-12-20",
        amountPaise: 5_000_000,
        invoiceNumber: null,
        reference: "UTR-SYN-01",
        notes: "On-account test",
      },
    ]);
    expect(paymentPreview.warnings).toHaveLength(1);

    const customersCsv = new TextEncoder().encode(
      ["customer_ref,name,credit_terms_days", "CUST-SYN-01,Synthetic One,30"].join("\n"),
    );
    const customerPreview = await parseAndValidateImportFile({
      buffer: customersCsv,
      fileName: "customers.csv",
      entityType: "customers",
    });
    expect(customerPreview.mapping.externalRef).toBe("customer_ref");
    expect(customerPreview.validRows[0]).toMatchObject({
      externalRef: "CUST-SYN-01",
      name: "Synthetic One",
    });
  });
});
