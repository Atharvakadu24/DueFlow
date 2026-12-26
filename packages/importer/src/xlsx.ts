import ExcelJS from "exceljs";
import { ImporterError, type RawImportTable } from "./types";

function normalizeCellValue(raw: ExcelJS.CellValue): unknown {
  if (raw === null || raw === undefined) {
    return "";
  }
  if (raw instanceof Date) {
    return raw;
  }
  if (typeof raw === "string" || typeof raw === "number" || typeof raw === "boolean") {
    return raw;
  }
  if (typeof raw === "object") {
    if ("error" in raw && raw.error !== undefined) {
      throw new ImporterError(
        `Excel workbook contains a formula error cell (${String((raw as { error: unknown }).error)}).`,
      );
    }
    if ("result" in raw && raw.result !== undefined) {
      return normalizeCellValue(raw.result as ExcelJS.CellValue);
    }
    if ("formula" in raw || "sharedFormula" in raw) {
      return "";
    }
    if ("text" in raw && typeof raw.text === "string") {
      return raw.text;
    }
    if ("richText" in raw && Array.isArray(raw.richText)) {
      return raw.richText.map((part) => part.text).join("");
    }
  }
  return String(raw);
}

/**
 * Parses the first worksheet of an .xlsx buffer using ExcelJS.
 */
export async function parseXlsxBuffer(buffer: Uint8Array): Promise<RawImportTable> {
  const workbook = new ExcelJS.Workbook();
  const arrayBuffer = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
  await workbook.xlsx.load(arrayBuffer as ArrayBuffer);

  const worksheet = workbook.worksheets[0];
  if (!worksheet) {
    throw new ImporterError("The Excel workbook does not contain any worksheets.");
  }

  const headers: string[] = [];
  const headerRow = worksheet.getRow(1);
  headerRow.eachCell({ includeEmpty: false }, (cell, colNumber) => {
    const val = String(normalizeCellValue(cell.value)).trim();
    headers[colNumber - 1] = val;
  });

  const cleanHeaders = headers.filter((h): h is string => Boolean(h && h.length > 0));
  if (cleanHeaders.length === 0) {
    return { headers: [], rows: [] };
  }

  const rows: Array<Record<string, unknown>> = [];
  worksheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
    if (rowNumber === 1) {
      return;
    }
    const record: Record<string, unknown> = {};
    let hasValue = false;

    for (let colIdx = 0; colIdx < headers.length; colIdx++) {
      const header = headers[colIdx];
      if (!header) {
        continue;
      }
      const val = normalizeCellValue(row.getCell(colIdx + 1).value);
      if (val !== "" && val !== null && val !== undefined) {
        hasValue = true;
      }
      record[header] = typeof val === "string" ? val.trim() : val;
    }

    if (hasValue) {
      rows.push(record);
    }
  });

  return { headers: cleanHeaders, rows };
}
