import { parseCsvBuffer } from "./csv";
import { parseImportDate, parsePaiseAmount } from "./parsers";
import {
  ImporterError,
  type ColumnMapping,
  type ImportFileFormat,
  type ImportRowIssue,
  type RawImportTable,
} from "./types";
import { MAX_IMPORT_FILE_BYTES, MAX_IMPORT_ROWS, detectImportFormat } from "./validate";
import { parseXlsxBuffer } from "./xlsx";

export type BankTransactionDirection = "credit" | "debit";

export type BankSignedAmountConvention =
  "positive_credit_negative_debit" | "positive_debit_negative_credit";

export interface BankStatementRow {
  readonly rowNumber: number;
  readonly txnDate: string;
  readonly description: string;
  readonly reference: string | null;
  readonly direction: BankTransactionDirection;
  readonly amountPaise: number;
  readonly balancePaise: number | null;
  /** 1-based occurrence index for rows sharing date, direction, amount, and ref/description. */
  readonly occurrenceIndex: number;
  readonly isPotentialDuplicateInFile: boolean;
  readonly rawSource: Readonly<Record<string, unknown>>;
}

export interface BankStatementPreviewResult {
  readonly format: ImportFileFormat;
  readonly headers: readonly string[];
  readonly mapping: ColumnMapping;
  readonly totalRows: number;
  readonly validRows: readonly BankStatementRow[];
  readonly invalidRows: readonly ImportRowIssue[];
  readonly warnings: readonly ImportRowIssue[];
  readonly duplicateRowNumbers: readonly number[];
}

const BANK_FIELD_ALIASES: Readonly<Record<string, readonly string[]>> = {
  txnDate: ["txn_date", "transaction_date", "value_date", "date", "posted_date"],
  description: ["description", "narration", "particulars", "remarks", "details"],
  reference: ["utr", "reference", "ref_no", "cheque_no", "chq_no", "utr_no", "txn_ref"],
  debit: ["debit", "withdrawal", "withdrawal_amt", "dr", "debit_amount"],
  credit: ["credit", "deposit", "deposit_amt", "cr", "credit_amount"],
  signedAmount: ["amount", "signed_amount", "txn_amount", "net_amount"],
  balance: ["balance", "running_balance", "closing_balance", "available_balance"],
};

function normalizeHeaderKey(header: string): string {
  return header
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

function buildNormalizedHeaderMap(headers: readonly string[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const h of headers) {
    const trimmed = h.trim();
    if (!trimmed) {
      continue;
    }
    const normalized = normalizeHeaderKey(trimmed);
    const existing = map.get(normalized);
    if (existing !== undefined) {
      throw new ImporterError(`Duplicate column header "${trimmed}" conflicts with "${existing}".`);
    }
    map.set(normalized, trimmed);
  }
  return map;
}

export function getBankStatementCanonicalFields(): readonly string[] {
  return Object.keys(BANK_FIELD_ALIASES);
}

export function suggestBankStatementMapping(headers: readonly string[]): ColumnMapping {
  const normalizedToOriginal = buildNormalizedHeaderMap(headers);
  const mapping: Record<string, string> = {};
  for (const [targetField, aliases] of Object.entries(BANK_FIELD_ALIASES)) {
    for (const alias of aliases) {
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

/**
 * Parses an unsigned debit/credit cell: blank or zero returns { kind: "zero" },
 * positive Indian/standard currency returns { kind: "positive", paise },
 * and negative/malformed values return { kind: "invalid" }.
 */
function parseUnsignedColumnCell(
  raw: unknown,
):
  | { readonly kind: "zero" }
  | { readonly kind: "positive"; readonly paise: number }
  | { readonly kind: "invalid" } {
  if (raw === undefined || raw === null) {
    return { kind: "zero" };
  }
  if (typeof raw === "number") {
    if (!Number.isFinite(raw) || raw < 0) {
      return { kind: "invalid" };
    }
    if (raw === 0) {
      return { kind: "zero" };
    }
    const paise = parsePaiseAmount(raw);
    return paise === null ? { kind: "invalid" } : { kind: "positive", paise };
  }

  const trimmed = String(raw).trim();
  if (trimmed.length === 0 || trimmed === "-" || trimmed === "—") {
    return { kind: "zero" };
  }

  const strippedZero = trimmed
    .replace(/^(₹|rs\.?|inr)\s*/i, "")
    .replace(/,/g, "")
    .trim();
  if (/^0+(?:\.0{1,2})?$/.test(strippedZero)) {
    return { kind: "zero" };
  }

  const paise = parsePaiseAmount(trimmed);
  return paise === null ? { kind: "invalid" } : { kind: "positive", paise };
}

/**
 * Parses a signed currency cell (used only when an explicit signedAmountConvention is selected).
 */
function parseSignedColumnCell(
  raw: unknown,
): { readonly sign: -1 | 0 | 1; readonly paise: number } | null {
  if (raw === undefined || raw === null) {
    return { sign: 0, paise: 0 };
  }
  if (typeof raw === "number") {
    if (!Number.isFinite(raw)) {
      return null;
    }
    if (raw === 0) {
      return { sign: 0, paise: 0 };
    }
    const paise = parsePaiseAmount(Math.abs(raw));
    if (paise === null) {
      return null;
    }
    return { sign: raw < 0 ? -1 : 1, paise };
  }

  let trimmed = String(raw).trim();
  if (trimmed.length === 0) {
    return { sign: 0, paise: 0 };
  }

  let isNegative = false;
  if (trimmed.startsWith("(") && trimmed.endsWith(")")) {
    isNegative = true;
    trimmed = trimmed.slice(1, -1).trim();
  } else if (trimmed.startsWith("-")) {
    isNegative = true;
    trimmed = trimmed.slice(1).trim();
  } else if (trimmed.startsWith("+")) {
    trimmed = trimmed.slice(1).trim();
  }

  const unsigned = parseUnsignedColumnCell(trimmed);
  if (unsigned.kind === "invalid") {
    return null;
  }
  if (unsigned.kind === "zero") {
    return { sign: 0, paise: 0 };
  }
  return { sign: isNegative ? -1 : 1, paise: unsigned.paise };
}

export function validateBankStatementTable(
  table: RawImportTable,
  options: {
    readonly format: ImportFileFormat;
    readonly mapping?: ColumnMapping;
    readonly signedAmountConvention?: BankSignedAmountConvention;
  },
): BankStatementPreviewResult {
  if (table.rows.length > MAX_IMPORT_ROWS) {
    throw new ImporterError(
      `Bank statement exceeds the maximum limit of ${MAX_IMPORT_ROWS} rows (found ${table.rows.length}).`,
    );
  }

  buildNormalizedHeaderMap(table.headers);
  const mapping = options.mapping ?? suggestBankStatementMapping(table.headers);

  const hasDebitOrCreditMapping = Boolean(mapping.debit || mapping.credit);
  const hasSignedMapping = Boolean(mapping.signedAmount);

  if (hasDebitOrCreditMapping && hasSignedMapping) {
    throw new ImporterError(
      "Cannot map both debit/credit columns and a signedAmount column simultaneously.",
    );
  }

  if (hasSignedMapping && !hasDebitOrCreditMapping && !options.signedAmountConvention) {
    throw new ImporterError(
      "Signed amount mapping requires an explicit signedAmountConvention so positive/negative signs are unambiguous.",
    );
  }

  const validRows: BankStatementRow[] = [];
  const invalidRows: ImportRowIssue[] = [];
  const warnings: ImportRowIssue[] = [];
  const duplicateRowNumbers: number[] = [];
  const occurrenceCounts = new Map<string, number>();

  for (let i = 0; i < table.rows.length; i++) {
    const rawRow = table.rows[i];
    if (!rawRow) {
      continue;
    }
    const rowNumber = i + 2;

    const txnDate = parseImportDate(readMappedRaw(rawRow, mapping, "txnDate"));
    if (!txnDate) {
      invalidRows.push({ rowNumber, field: "txnDate", message: "Invalid transaction date." });
      continue;
    }

    const description = readMappedString(rawRow, mapping, "description");
    const reference = readMappedString(rawRow, mapping, "reference") || null;

    let direction: BankTransactionDirection | null = null;
    let amountPaise = 0;

    if (hasDebitOrCreditMapping) {
      const debitParsed = parseUnsignedColumnCell(readMappedRaw(rawRow, mapping, "debit"));
      const creditParsed = parseUnsignedColumnCell(readMappedRaw(rawRow, mapping, "credit"));

      if (debitParsed.kind === "invalid") {
        invalidRows.push({
          rowNumber,
          field: "debit",
          message: "Debit amount must be a non-negative currency value.",
        });
        continue;
      }
      if (creditParsed.kind === "invalid") {
        invalidRows.push({
          rowNumber,
          field: "credit",
          message: "Credit amount must be a non-negative currency value.",
        });
        continue;
      }
      if (debitParsed.kind === "positive" && creditParsed.kind === "positive") {
        invalidRows.push({
          rowNumber,
          field: "debit",
          message: "Row cannot contain both a positive debit and a positive credit amount.",
        });
        continue;
      }
      if (debitParsed.kind === "positive") {
        direction = "debit";
        amountPaise = debitParsed.paise;
      } else if (creditParsed.kind === "positive") {
        direction = "credit";
        amountPaise = creditParsed.paise;
      } else {
        invalidRows.push({
          rowNumber,
          field: "amount",
          message: "Row must contain one positive debit or credit amount.",
        });
        continue;
      }
    } else if (hasSignedMapping && options.signedAmountConvention) {
      const signed = parseSignedColumnCell(readMappedRaw(rawRow, mapping, "signedAmount"));
      if (!signed || signed.sign === 0 || signed.paise <= 0) {
        invalidRows.push({
          rowNumber,
          field: "signedAmount",
          message: "Signed amount must be a valid non-zero currency value.",
        });
        continue;
      }
      if (options.signedAmountConvention === "positive_credit_negative_debit") {
        direction = signed.sign > 0 ? "credit" : "debit";
      } else {
        direction = signed.sign > 0 ? "debit" : "credit";
      }
      amountPaise = signed.paise;
    } else {
      invalidRows.push({
        rowNumber,
        field: "amount",
        message: "No debit, credit, or signed amount column is mapped.",
      });
      continue;
    }

    let balancePaise: number | null = null;
    if (mapping.balance) {
      const rawBalance = readMappedRaw(rawRow, mapping, "balance");
      if (rawBalance !== undefined && rawBalance !== null && String(rawBalance).trim() !== "") {
        const parsedBalance = parseSignedColumnCell(rawBalance);
        if (!parsedBalance) {
          invalidRows.push({
            rowNumber,
            field: "balance",
            message: "Running balance must be a valid currency value.",
          });
          continue;
        }
        balancePaise = parsedBalance.sign < 0 ? -parsedBalance.paise : parsedBalance.paise;
      }
    }

    const identityToken = (reference ?? description).trim().toLowerCase();
    const dupKey = `${txnDate}|${direction}|${amountPaise}|${identityToken}`;
    const occurrenceIndex = (occurrenceCounts.get(dupKey) ?? 0) + 1;
    occurrenceCounts.set(dupKey, occurrenceIndex);

    const isPotentialDuplicateInFile = occurrenceIndex > 1;
    if (isPotentialDuplicateInFile) {
      duplicateRowNumbers.push(rowNumber);
      warnings.push({
        rowNumber,
        field: reference ? "reference" : "description",
        message: `Possible duplicate transaction within file (occurrence #${occurrenceIndex} on ${txnDate}).`,
      });
    }

    validRows.push({
      rowNumber,
      txnDate,
      description,
      reference,
      direction,
      amountPaise,
      balancePaise,
      occurrenceIndex,
      isPotentialDuplicateInFile,
      rawSource: { ...rawRow },
    });
  }

  return {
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

export async function parseAndValidateBankStatementFile(input: {
  readonly buffer: Uint8Array;
  readonly fileName: string;
  readonly mapping?: ColumnMapping;
  readonly signedAmountConvention?: BankSignedAmountConvention;
}): Promise<BankStatementPreviewResult> {
  if (input.buffer.byteLength > MAX_IMPORT_FILE_BYTES) {
    throw new ImporterError(
      `File exceeds the maximum allowed size of ${MAX_IMPORT_FILE_BYTES / (1024 * 1024)} MB.`,
    );
  }
  const format = detectImportFormat(input.fileName);
  const table =
    format === "csv" ? parseCsvBuffer(input.buffer) : await parseXlsxBuffer(input.buffer);

  return validateBankStatementTable(table, {
    format,
    mapping: input.mapping,
    signedAmountConvention: input.signedAmountConvention,
  });
}
