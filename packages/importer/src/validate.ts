import { parseCsvBuffer } from "./csv";
import { parseImportDate, parseNonNegativeInt, parsePaiseAmount } from "./parsers";
import {
  ImporterError,
  type BillImportRow,
  type ColumnMapping,
  type CustomerImportRow,
  type ImportEntityType,
  type ImportFileFormat,
  type ImportPreviewResult,
  type ImportRowIssue,
  type InvoiceImportRow,
  type NormalizedImportRow,
  type PaymentImportRow,
  type RawImportTable,
} from "./types";
import { parseXlsxBuffer } from "./xlsx";

export const MAX_IMPORT_FILE_BYTES = 5 * 1024 * 1024;
export const MAX_IMPORT_ROWS = 10_000;

const FIELD_ALIASES: Readonly<
  Record<ImportEntityType, Readonly<Record<string, readonly string[]>>>
> = {
  customers: {
    externalRef: ["external_ref", "customer_ref", "customer_code", "code", "ref", "id"],
    name: ["name", "customer_name", "party_name", "company", "customer"],
    email: ["email", "email_address"],
    phone: ["phone", "mobile", "phone_number"],
    creditTermsDays: ["credit_terms_days", "credit_terms", "terms_days", "payment_terms"],
  },
  invoices: {
    customerRefOrName: ["customer_ref", "customer_name", "customer", "party_name", "customer_code"],
    invoiceNumber: ["invoice_number", "invoice_no", "inv_no", "bill_no", "number"],
    issueDate: ["issue_date", "invoice_date", "date"],
    dueDate: ["due_date", "maturity_date"],
    amount: ["amount", "amount_inr", "total", "invoice_amount"],
  },
  payments: {
    customerRefOrName: ["customer_ref", "customer_name", "customer", "party_name", "customer_code"],
    paymentDate: ["payment_date", "receipt_date", "date"],
    amount: ["amount", "amount_inr", "receipt_amount", "paid_amount"],
    invoiceNumber: ["invoice_number", "invoice_no", "inv_no"],
    reference: ["reference", "utr", "cheque_no", "ref"],
    notes: ["notes", "remarks"],
  },
  bills: {
    externalRef: ["external_ref", "bill_no", "bill_number", "ref"],
    vendorName: ["vendor_name", "vendor", "supplier_name", "supplier"],
    dueDate: ["due_date", "payment_due_date"],
    amount: ["amount", "amount_inr", "bill_amount", "total"],
  },
};

function normalizeHeaderKey(header: string): string {
  return header
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

function buildNormalizedHeaderMap(headers: readonly string[]): Map<string, string> {
  const normalizedToOriginal = new Map<string, string>();
  for (const h of headers) {
    const trimmed = h.trim();
    if (!trimmed) {
      continue;
    }
    const normalized = normalizeHeaderKey(trimmed);
    const existing = normalizedToOriginal.get(normalized);
    if (existing !== undefined) {
      throw new ImporterError(`Duplicate column header "${trimmed}" conflicts with "${existing}".`);
    }
    normalizedToOriginal.set(normalized, trimmed);
  }
  return normalizedToOriginal;
}

export function getCanonicalFieldsForEntity(entityType: ImportEntityType): readonly string[] {
  return Object.keys(FIELD_ALIASES[entityType]);
}

export function suggestColumnMapping(
  headers: readonly string[],
  entityType: ImportEntityType,
): ColumnMapping {
  const aliases = FIELD_ALIASES[entityType];
  const normalizedToOriginal = buildNormalizedHeaderMap(headers);

  const mapping: Record<string, string> = {};
  for (const [targetField, candidateAliases] of Object.entries(aliases)) {
    for (const alias of candidateAliases) {
      const match = normalizedToOriginal.get(alias);
      if (match) {
        mapping[targetField] = match;
        break;
      }
    }
  }
  return mapping;
}

function readMappedString(
  row: Readonly<Record<string, unknown>>,
  mapping: ColumnMapping,
  field: string,
): string {
  const col = mapping[field];
  if (!col) {
    return "";
  }
  const val = row[col];
  if (val === null || val === undefined) {
    return "";
  }
  return String(val).trim();
}

function readMappedRaw(
  row: Readonly<Record<string, unknown>>,
  mapping: ColumnMapping,
  field: string,
): unknown {
  const col = mapping[field];
  return col ? row[col] : undefined;
}

export function validateImportTable(
  table: RawImportTable,
  options: {
    readonly entityType: ImportEntityType;
    readonly format: ImportFileFormat;
    readonly mapping?: ColumnMapping;
  },
): ImportPreviewResult {
  if (table.rows.length > MAX_IMPORT_ROWS) {
    throw new ImporterError(
      `Import exceeds the maximum limit of ${MAX_IMPORT_ROWS} rows (found ${table.rows.length}).`,
    );
  }

  buildNormalizedHeaderMap(table.headers);
  const mapping = options.mapping ?? suggestColumnMapping(table.headers, options.entityType);
  const validRows: NormalizedImportRow[] = [];
  const invalidRows: ImportRowIssue[] = [];
  const warnings: ImportRowIssue[] = [];
  const duplicateRowNumbers: number[] = [];
  const seenKeys = new Set<string>();

  for (let i = 0; i < table.rows.length; i++) {
    const rawRow = table.rows[i];
    if (!rawRow) {
      continue;
    }
    const rowNumber = i + 2; // 1-indexed spreadsheet row (header = row 1)

    if (options.entityType === "customers") {
      const name = readMappedString(rawRow, mapping, "name");
      if (!name) {
        invalidRows.push({ rowNumber, field: "name", message: "Customer name is required." });
        continue;
      }
      const externalRef = readMappedString(rawRow, mapping, "externalRef") || null;
      const email = readMappedString(rawRow, mapping, "email") || null;
      const phone = readMappedString(rawRow, mapping, "phone") || null;
      const rawTerms = readMappedRaw(rawRow, mapping, "creditTermsDays");
      let creditTermsDays = 30;
      if (rawTerms !== undefined && String(rawTerms).trim() !== "") {
        const parsedTerms = parseNonNegativeInt(rawTerms);
        if (parsedTerms === null) {
          invalidRows.push({
            rowNumber,
            field: "creditTermsDays",
            message: "Credit terms must be a non-negative integer.",
          });
          continue;
        }
        creditTermsDays = parsedTerms;
      }

      const dedupKey = externalRef
        ? `ref:${externalRef.toLowerCase()}`
        : `name:${name.toLowerCase()}`;
      if (seenKeys.has(dedupKey)) {
        duplicateRowNumbers.push(rowNumber);
        invalidRows.push({
          rowNumber,
          message: `Duplicate customer entry (${externalRef ?? name}).`,
        });
        continue;
      }
      seenKeys.add(dedupKey);

      const normalized: CustomerImportRow = {
        rowNumber,
        externalRef,
        name,
        email,
        phone,
        creditTermsDays,
      };
      validRows.push(normalized);
      continue;
    }

    if (options.entityType === "invoices") {
      const customerRefOrName = readMappedString(rawRow, mapping, "customerRefOrName");
      const invoiceNumber = readMappedString(rawRow, mapping, "invoiceNumber");
      const issueDate = parseImportDate(readMappedRaw(rawRow, mapping, "issueDate"));
      const dueDate = parseImportDate(readMappedRaw(rawRow, mapping, "dueDate"));
      const amountPaise = parsePaiseAmount(readMappedRaw(rawRow, mapping, "amount"));

      if (!customerRefOrName) {
        invalidRows.push({
          rowNumber,
          field: "customerRefOrName",
          message: "Customer name or reference is required.",
        });
        continue;
      }
      if (!invoiceNumber) {
        invalidRows.push({
          rowNumber,
          field: "invoiceNumber",
          message: "Invoice number is required.",
        });
        continue;
      }
      if (!issueDate) {
        invalidRows.push({ rowNumber, field: "issueDate", message: "Invalid issue date." });
        continue;
      }
      if (!dueDate) {
        invalidRows.push({ rowNumber, field: "dueDate", message: "Invalid due date." });
        continue;
      }
      if (dueDate < issueDate) {
        invalidRows.push({
          rowNumber,
          field: "dueDate",
          message: "Due date cannot be earlier than issue date.",
        });
        continue;
      }
      if (amountPaise === null) {
        invalidRows.push({
          rowNumber,
          field: "amount",
          message: "Amount must be a positive currency value.",
        });
        continue;
      }

      const dedupKey = invoiceNumber.toLowerCase();
      if (seenKeys.has(dedupKey)) {
        duplicateRowNumbers.push(rowNumber);
        invalidRows.push({
          rowNumber,
          field: "invoiceNumber",
          message: `Duplicate invoice number "${invoiceNumber}".`,
        });
        continue;
      }
      seenKeys.add(dedupKey);

      const normalized: InvoiceImportRow = {
        rowNumber,
        customerRefOrName,
        invoiceNumber,
        issueDate,
        dueDate,
        amountPaise,
      };
      validRows.push(normalized);
      continue;
    }

    if (options.entityType === "payments") {
      const customerRefOrName = readMappedString(rawRow, mapping, "customerRefOrName");
      const paymentDate = parseImportDate(readMappedRaw(rawRow, mapping, "paymentDate"));
      const amountPaise = parsePaiseAmount(readMappedRaw(rawRow, mapping, "amount"));
      const invoiceNumber = readMappedString(rawRow, mapping, "invoiceNumber") || null;
      const reference = readMappedString(rawRow, mapping, "reference") || null;
      const notes = readMappedString(rawRow, mapping, "notes") || null;

      if (!customerRefOrName) {
        invalidRows.push({
          rowNumber,
          field: "customerRefOrName",
          message: "Customer name or reference is required.",
        });
        continue;
      }
      if (!paymentDate) {
        invalidRows.push({ rowNumber, field: "paymentDate", message: "Invalid payment date." });
        continue;
      }
      if (amountPaise === null) {
        invalidRows.push({
          rowNumber,
          field: "amount",
          message: "Amount must be a positive currency value.",
        });
        continue;
      }

      if (!invoiceNumber) {
        warnings.push({
          rowNumber,
          field: "invoiceNumber",
          message:
            "On-account receipt without invoice number will be allocated to oldest open invoices as estimated.",
        });
      }

      const dedupKey = `${customerRefOrName.toLowerCase()}|${paymentDate}|${amountPaise}|${(reference ?? "").toLowerCase()}`;
      if (reference && seenKeys.has(dedupKey)) {
        duplicateRowNumbers.push(rowNumber);
        invalidRows.push({
          rowNumber,
          field: "reference",
          message: `Duplicate payment reference "${reference}".`,
        });
        continue;
      }
      if (reference) {
        seenKeys.add(dedupKey);
      }

      const normalized: PaymentImportRow = {
        rowNumber,
        customerRefOrName,
        paymentDate,
        amountPaise,
        invoiceNumber,
        reference,
        notes,
      };
      validRows.push(normalized);
      continue;
    }

    // bills
    const vendorName = readMappedString(rawRow, mapping, "vendorName");
    const dueDate = parseImportDate(readMappedRaw(rawRow, mapping, "dueDate"));
    const amountPaise = parsePaiseAmount(readMappedRaw(rawRow, mapping, "amount"));
    const externalRef = readMappedString(rawRow, mapping, "externalRef") || null;

    if (!vendorName) {
      invalidRows.push({ rowNumber, field: "vendorName", message: "Vendor name is required." });
      continue;
    }
    if (!dueDate) {
      invalidRows.push({ rowNumber, field: "dueDate", message: "Invalid due date." });
      continue;
    }
    if (amountPaise === null) {
      invalidRows.push({
        rowNumber,
        field: "amount",
        message: "Amount must be a positive currency value.",
      });
      continue;
    }

    const dedupKey = externalRef
      ? `ref:${externalRef.toLowerCase()}`
      : `${vendorName.toLowerCase()}|${dueDate}|${amountPaise}`;
    if (seenKeys.has(dedupKey)) {
      duplicateRowNumbers.push(rowNumber);
      invalidRows.push({
        rowNumber,
        message: `Duplicate bill entry (${externalRef ?? vendorName}).`,
      });
      continue;
    }
    seenKeys.add(dedupKey);

    const normalized: BillImportRow = {
      rowNumber,
      externalRef,
      vendorName,
      dueDate,
      amountPaise,
    };
    validRows.push(normalized);
  }

  return {
    entityType: options.entityType,
    format: options.format,
    headers: table.headers,
    mapping,
    totalRows: table.rows.length,
    validRows,
    invalidRows,
    warnings,
    duplicateRowNumbers,
  };
}

export function detectImportFormat(fileName: string): ImportFileFormat {
  const lower = fileName.trim().toLowerCase();
  if (lower.endsWith(".csv")) {
    return "csv";
  }
  if (lower.endsWith(".xlsx")) {
    return "xlsx";
  }
  throw new ImporterError("Unsupported file format. Only .csv and .xlsx files are supported.");
}

export async function parseAndValidateImportFile(input: {
  readonly buffer: Uint8Array;
  readonly fileName: string;
  readonly entityType: ImportEntityType;
  readonly mapping?: ColumnMapping;
}): Promise<ImportPreviewResult> {
  if (input.buffer.byteLength > MAX_IMPORT_FILE_BYTES) {
    throw new ImporterError(
      `File exceeds the maximum allowed size of ${MAX_IMPORT_FILE_BYTES / (1024 * 1024)} MB.`,
    );
  }
  const format = detectImportFormat(input.fileName);
  const table =
    format === "csv" ? parseCsvBuffer(input.buffer) : await parseXlsxBuffer(input.buffer);

  return validateImportTable(table, {
    entityType: input.entityType,
    format,
    mapping: input.mapping,
  });
}
