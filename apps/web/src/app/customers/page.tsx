import Link from "next/link";
import { CustomersDirectory } from "@/components/customers/customers-directory";
import { AppShell } from "@/components/shell/app-shell";
import { requireOrgContext } from "@/lib/auth/org-context";
import { loadCustomersWithPaymentSnapshots } from "@/lib/customers/service";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function CustomersPage(props: {
  readonly searchParams: Promise<{ customerId?: string }>;
}) {
  const { user, activeOrg, memberships } = await requireOrgContext();
  const searchParams = await props.searchParams;
  const supabase = await createSupabaseServerClient();
  const { customers, error } = await loadCustomersWithPaymentSnapshots(supabase, activeOrg.orgId);

  return (
    <AppShell
      activeOrg={activeOrg}
      memberships={memberships}
      userEmail={user.email}
      freshnessLabel={`${customers.length} customer(s)`}
    >
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#DBD8D0] pb-4 dark:border-[#2E2C29]">
          <div>
            <p className="font-mono text-[11px] font-medium uppercase tracking-wider text-[#8A5A00] dark:text-[#E8A317]">
              Receivables Directory
            </p>
            <h1 className="mt-1 font-display text-2xl font-semibold tracking-tight text-[#171614] dark:text-[#EDEBE6]">
              Customers
            </h1>
          </div>
          <Link
            href="/imports"
            className="rounded-[4px] bg-[#171614] px-3.5 py-2 text-xs font-semibold text-[#FCFBF8] transition hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#171614] dark:bg-[#EDEBE6] dark:text-[#121110] dark:focus-visible:outline-[#EDEBE6]"
          >
            Import Customers
          </Link>
        </div>

        {error ? (
          <div className="rounded-[4px] border border-[#B3261E]/40 bg-[#B3261E]/10 p-4 text-sm text-[#B3261E] dark:border-[#EF6A54]/40 dark:bg-[#EF6A54]/10 dark:text-[#EF6A54]">
            {error}
          </div>
        ) : (
          <CustomersDirectory customers={customers} initialCustomerId={searchParams.customerId} />
        )}
      </div>
    </AppShell>
  );
}
