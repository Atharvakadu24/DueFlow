import Link from "next/link";
import { AppShell } from "@/components/shell/app-shell";
import { formatInrFromPaise } from "@/lib/format";
import { requireOrgContext } from "@/lib/auth/org-context";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function CustomersPage() {
  const { user, activeOrg, memberships } = await requireOrgContext();
  const supabase = await createSupabaseServerClient();

  const [custRes, invRes] = await Promise.all([
    supabase
      .from("customers")
      .select("id, external_ref, name, credit_terms_days")
      .eq("org_id", activeOrg.orgId)
      .order("name", { ascending: true }),
    supabase
      .from("invoice_balances")
      .select("customer_id, outstanding_paise, voided_at")
      .eq("org_id", activeOrg.orgId),
  ]);

  const openByCust = new Map<string, { count: number; outstanding: number }>();
  for (const inv of invRes.data ?? []) {
    if (inv.voided_at !== null || Number(inv.outstanding_paise) <= 0) continue;
    const cid = String(inv.customer_id);
    const prev = openByCust.get(cid) ?? { count: 0, outstanding: 0 };
    openByCust.set(cid, {
      count: prev.count + 1,
      outstanding: prev.outstanding + Number(inv.outstanding_paise),
    });
  }

  const customers = custRes.data ?? [];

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

        {custRes.error ? (
          <div className="rounded-[4px] border border-[#B3261E]/40 bg-[#B3261E]/10 p-4 text-sm text-[#B3261E] dark:border-[#EF6A54]/40 dark:bg-[#EF6A54]/10 dark:text-[#EF6A54]">
            Unable to load customers for this organisation.
          </div>
        ) : customers.length === 0 ? (
          <div className="rounded-[4px] border border-[#DBD8D0] bg-[#FCFBF8] p-8 text-center dark:border-[#2E2C29] dark:bg-[#1A1918]">
            <h2 className="font-display text-base font-semibold text-[#171614] dark:text-[#EDEBE6]">
              No customers yet
            </h2>
            <p className="mt-1 text-sm text-[#66625B] dark:text-[#9C9890]">
              Import a customer CSV or Excel file to populate your receivables directory.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto rounded-[4px] border border-[#DBD8D0] bg-[#FCFBF8] dark:border-[#2E2C29] dark:bg-[#1A1918]">
            <table className="min-w-full divide-y divide-[#DBD8D0] text-left text-sm dark:divide-[#2E2C29]">
              <thead className="bg-[#F4F3EF] font-mono text-[11px] uppercase tracking-wider text-[#66625B] dark:bg-[#121110] dark:text-[#9C9890]">
                <tr>
                  <th className="px-4 py-3 font-medium">Customer</th>
                  <th className="px-4 py-3 font-medium">Ref</th>
                  <th className="px-4 py-3 font-medium">Terms</th>
                  <th className="px-4 py-3 text-right font-medium">Open Invoices</th>
                  <th className="px-4 py-3 text-right font-medium">Open Balance</th>
                  <th className="px-4 py-3 text-right font-medium">Credit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DBD8D0] dark:divide-[#2E2C29]">
                {customers.map((c) => {
                  const stats = openByCust.get(String(c.id)) ?? { count: 0, outstanding: 0 };
                  return (
                    <tr
                      key={String(c.id)}
                      className="transition-colors hover:bg-[#F4F3EF]/60 dark:hover:bg-[#121110]/50"
                    >
                      <td className="max-w-[260px] break-words px-4 py-3 font-medium text-[#171614] dark:text-[#EDEBE6]">
                        {String(c.name)}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-[#66625B] dark:text-[#9C9890]">
                        {c.external_ref ? String(c.external_ref) : "—"}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-[#66625B] dark:text-[#9C9890]">
                        {Number(c.credit_terms_days)} days
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-[#66625B] dark:text-[#9C9890]">
                        {stats.count}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs font-semibold tabular-nums text-[#171614] dark:text-[#EDEBE6]">
                        {formatInrFromPaise(stats.outstanding)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <Link
                          href={`/credit?customerId=${String(c.id)}`}
                          className="rounded-[4px] border border-[#DBD8D0] px-2.5 py-1 text-xs font-medium text-[#171614] hover:border-[#171614] dark:border-[#2E2C29] dark:text-[#EDEBE6] dark:hover:border-[#EDEBE6]"
                        >
                          Check credit
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </AppShell>
  );
}
