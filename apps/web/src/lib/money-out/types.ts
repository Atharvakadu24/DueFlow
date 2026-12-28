export type BillStatus = "open" | "paid" | "cancelled";
export type MoneyOutFilter = "all" | "upcoming" | "overdue" | "paid";
export type MoneyOutSortField = "dueDate" | "amount";
export type MoneyOutSortDir = "asc" | "desc";

export const DUE_SOON_DAYS = 7;

export interface MoneyOutBillItem {
  readonly id: string;
  readonly externalRef: string | null;
  readonly vendorName: string;
  readonly dueDate: string;
  readonly amountPaise: number;
  readonly status: BillStatus;
  readonly paidDate: string | null;
  /** Positive = days until due; 0 = due today; negative = days overdue. */
  readonly daysDelta: number;
  readonly isOverdue: boolean;
  readonly isDueSoon: boolean;
}

export interface MoneyOutExpectedFlowItem {
  readonly id: string;
  readonly label: string;
  readonly expectedDate: string;
  readonly amountPaise: number;
  readonly daysDelta: number;
}

export interface MoneyOutViewModel {
  readonly orgId: string;
  readonly asOfDate: string;
  readonly totalOutstandingPaise: number;
  readonly openBillCount: number;
  readonly dueSoonPaise: number;
  readonly dueSoonCount: number;
  readonly overduePaise: number;
  readonly overdueCount: number;
  readonly upcomingExpectedOutflowsPaise: number;
  readonly upcomingExpectedOutflowsCount: number;
  readonly bills: readonly MoneyOutBillItem[];
  readonly upcomingOutflows: readonly MoneyOutExpectedFlowItem[];
}

export type LoadMoneyOutOutcome =
  | { readonly status: "ready"; readonly data: MoneyOutViewModel }
  | { readonly status: "error"; readonly message: string };

export function filterAndSortMoneyOutBills(
  bills: readonly MoneyOutBillItem[],
  options: {
    readonly filter: MoneyOutFilter;
    readonly search: string;
    readonly sortBy: MoneyOutSortField;
    readonly sortDir: MoneyOutSortDir;
  },
): readonly MoneyOutBillItem[] {
  const query = options.search.trim().toLowerCase();

  const filtered = bills.filter((bill) => {
    if (options.filter === "upcoming" && !(bill.status === "open" && !bill.isOverdue)) {
      return false;
    }
    if (options.filter === "overdue" && !bill.isOverdue) {
      return false;
    }
    if (options.filter === "paid" && bill.status !== "paid") {
      return false;
    }
    if (query.length > 0) {
      const refMatch = bill.externalRef?.toLowerCase().includes(query) ?? false;
      const vendorMatch = bill.vendorName.toLowerCase().includes(query);
      return refMatch || vendorMatch;
    }
    return true;
  });

  const dir = options.sortDir === "asc" ? 1 : -1;
  return [...filtered].sort((a, b) => {
    if (options.sortBy === "amount") {
      if (a.amountPaise !== b.amountPaise) {
        return (a.amountPaise - b.amountPaise) * dir;
      }
    } else {
      const dateCmp = a.dueDate.localeCompare(b.dueDate);
      if (dateCmp !== 0) {
        return dateCmp * dir;
      }
    }
    return a.id.localeCompare(b.id);
  });
}
