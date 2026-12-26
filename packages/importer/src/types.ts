export type ImportEntityType = "customers" | "invoices" | "payments" | "bills";

export type ImportFileFormat = "csv" | "xlsx";

export type ColumnMapping = Readonly<Record<string, string>>;

export interface RawImportTable {
  readonly headers: readonly string[];
  readonly rows: readonly Readonly<Record<string, unknown>>[];
}

export interface ImportRowIssue {
  readonly rowNumber: number;
  readonly field?: string;
  readonly message: string;
}

export interface CustomerImportRow {
  readonly rowNumber: number;
  readonly externalRef: string | null;
  readonly name: string;
  readonly email: string | null;
  readonly phone: string | null;
  readonly creditTermsDays: number;
}

export interface InvoiceImportRow {
  readonly rowNumber: number;
  readonly customerRefOrName: string;
  readonly invoiceNumber: string;
  readonly issueDate: string;
  readonly dueDate: string;
  readonly amountPaise: number;
}

export interface PaymentImportRow {
  readonly rowNumber: number;
  readonly customerRefOrName: string;
  readonly paymentDate: string;
  readonly amountPaise: number;
  readonly invoiceNumber: string | null;
  readonly reference: string | null;
  readonly notes: string | null;
}

export interface BillImportRow {
  readonly rowNumber: number;
  readonly externalRef: string | null;
  readonly vendorName: string;
  readonly dueDate: string;
  readonly amountPaise: number;
}

export type NormalizedImportRow =
  CustomerImportRow | InvoiceImportRow | PaymentImportRow | BillImportRow;

export interface ImportPreviewResult<T extends NormalizedImportRow = NormalizedImportRow> {
  readonly entityType: ImportEntityType;
  readonly format: ImportFileFormat;
  readonly headers: readonly string[];
  readonly mapping: ColumnMapping;
  readonly totalRows: number;
  readonly validRows: readonly T[];
  readonly invalidRows: readonly ImportRowIssue[];
  readonly warnings: readonly ImportRowIssue[];
  readonly duplicateRowNumbers: readonly number[];
}

export class ImporterError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ImporterError";
  }
}
