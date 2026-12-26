import { ImporterError, type RawImportTable } from "./types";

const FORMULA_PREFIXES = ["=", "+", "-", "@", "\t", "\r"];

/**
 * Neutralizes spreadsheet formula injection when exporting CSV cells.
 */
export function sanitizeCsvCell(value: string): string {
  if (value.length > 0 && FORMULA_PREFIXES.some((prefix) => value.startsWith(prefix))) {
    return `'${value}`;
  }
  return value;
}

/**
 * Pure TypeScript RFC 4180 CSV parser supporting BOM, CRLF/LF, and quoted fields.
 */
export function parseCsvBuffer(buffer: Uint8Array): RawImportTable {
  const decoder = new TextDecoder("utf-8");
  let text = decoder.decode(buffer);
  if (text.startsWith("\uFEFF")) {
    text = text.slice(1);
  }

  const matrix: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === undefined) {
      continue;
    }

    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\r") {
      if (text[i + 1] === "\n") {
        i += 1;
      }
      row.push(field);
      matrix.push(row);
      row = [];
      field = "";
    } else if (ch === "\n") {
      row.push(field);
      matrix.push(row);
      row = [];
      field = "";
    } else {
      field += ch;
    }
  }

  if (inQuotes) {
    throw new ImporterError("Malformed CSV: unclosed quoted field.");
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    matrix.push(row);
  }

  const nonEmptyRows = matrix.filter((r) => r.some((cell) => cell.trim().length > 0));
  const headerRow = nonEmptyRows[0];
  if (!headerRow) {
    return { headers: [], rows: [] };
  }

  const headers = headerRow.map((h) => h.trim());
  const rows: Array<Record<string, string>> = [];

  for (let r = 1; r < nonEmptyRows.length; r++) {
    const cells = nonEmptyRows[r];
    if (!cells) {
      continue;
    }
    const record: Record<string, string> = {};
    for (let c = 0; c < headers.length; c++) {
      const header = headers[c];
      if (!header) {
        continue;
      }
      record[header] = (cells[c] ?? "").trim();
    }
    rows.push(record);
  }

  return { headers, rows };
}
