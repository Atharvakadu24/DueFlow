import Link from "next/link";
import { AppShell } from "@/components/shell/app-shell";
import { formatInrFromPaise } from "@/components/forecast/runway-dashboard";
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
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#DDD3BF] pb-4 dark:border-[#362F26]">
          <div>
            <p className="font-mono text-[11px] font-medium uppercase tracking-wider text-[#8A5A00] dark:text-[#E8A317]">
              Receivables Directory
            </p>
            <h1 className="mt-1 font-display text-2xl font-semibold tracking-tight text-[#1E1A16] dark:text-[#F1E9D8]">
              Customers
            </h1>
          </div>
          <Link
            href="/imports"
            className="rounded-[4px] bg-[#8A5A00] px-3.5 py-2 text-xs font-semibold text-[#FFFCF5] transition hover:bg-[#734B00] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#8A5A00] dark:bg-[#E8A317] dark:text-[#14110E] dark:hover:bg-[#D19212] dark:focus-visible:outline-[#E8A317]"
          >
            Import Customers
          </Link>
        </div>

        {custRes.error ? (
          <div className="rounded-[4px] border border-[#B3261E]/40 bg-[#B3261E]/10 p-4 text-sm text-[#B3261E] dark:border-[#EF6A54]/40 dark:bg-[#EF6A54]/10 dark:text-[#EF6A54]">
            Unable to load customers for this organisation.
          </div>
        ) : customers.length === 0 ? (
          <div className="rounded-[4px] border border-[#DDD3BF] bg-[#FFFCF5] p-8 text-center dark:border-[#362F26] dark:bg-[#1E1A15]">
            <h2 className="font-display text-base font-semibold text-[#1E1A16] dark:text-[#F1E9D8]">
              No customers yet
            </h2>
            <p className="mt-1 text-sm text-[#6B6155] dark:text-[#A89E8C]">
              Import a customer CSV or Excel file to populate your receivables directory.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto rounded-[4px] border border-[#DDD3BF] bg-[#FFFCF5] dark:border-[#362F26] dark:bg-[#1E1A15]">
            <table className="min-w-full divide-y divide-[#DDD3BF] text-left text-sm dark:divide-[#362F26]">
              <thead className="bg-[#F7F2E7] font-mono text-[11px] uppercase tracking-wider text-[#6B6155] dark:bg-[#14110E] dark:text-[#A89E8C]">
                <tr>
                  <th className="px-4 py-3 font-medium">Customer</th>
                  <th className="px-4 py-3 font-medium">Ref</th>
                  <th className="px-4 py-3 font-medium">Terms</th>
                  <th className="px-4 py-3 text-right font-medium">Open Invoices</th>
                  <th className="px-4 py-3 text-right font-medium">Open Balance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DDD3BF] dark:divide-[#362F26]">
                {customers.map((c) => {
                  const stats = openByCust.get(String(c.id)) ?? { count: 0, outstanding: 0 };
                  return (
                    <tr
                      key={String(c.id)}
                      className="transition-colors hover:bg-[#F7F2E7]/60 dark:hover:bg-[#14110E]/50"
                    >
                      <td className="max-w-[260px] break-words px-4 py-3 font-medium text-[#1E1A16] dark:text-[#F1E9D8]">
                        {String(c.name)}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-[#6B6155] dark:text-[#A89E8C]">
                        {c.external_ref ? String(c.external_ref) : "—"}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-[#6B6155] dark:text-[#A89E8C]">
                        {Number(c.credit_terms_days)} days
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-[#6B6155] dark:text-[#A89E8C]">
                        {stats.count}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs font-semibold tabular-nums text-[#1E1A16] dark:text-[#F1E9D8]">
                        {formatInrFromPaise(stats.outstanding)}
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
