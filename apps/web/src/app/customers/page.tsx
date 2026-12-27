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
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-xs font-medium uppercase tracking-wider text-teal-700 dark:text-[#2DD4BF]">
              Receivables Directory
            </p>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900 dark:text-[#E8EEF7]">
              Customers
            </h1>
          </div>
          <Link
            href="/imports"
            className="rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800 dark:bg-[#2DD4BF] dark:text-[#070B14]"
          >
            Import Customers
          </Link>
        </div>

        {custRes.error ? (
          <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800 dark:border-red-900/60 dark:bg-red-950/30 dark:text-[#F87171]">
            Unable to load customers for this organisation.
          </div>
        ) : customers.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white p-8 text-center shadow-xs dark:border-slate-800 dark:bg-[#0E1524]">
            <h2 className="text-base font-semibold text-slate-900 dark:text-[#E8EEF7]">
              No customers yet
            </h2>
            <p className="mt-1 text-sm text-slate-600 dark:text-[#8B98AE]">
              Import a customer CSV or Excel file to populate your receivables directory.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-[#0E1524]">
            <table className="min-w-full divide-y divide-slate-200 text-left text-sm dark:divide-slate-800">
              <thead className="bg-slate-50 text-xs text-slate-600 dark:bg-[#070B14] dark:text-[#8B98AE]">
                <tr>
                  <th className="px-4 py-3 font-medium">Customer</th>
                  <th className="px-4 py-3 font-medium">Ref</th>
                  <th className="px-4 py-3 font-medium">Terms</th>
                  <th className="px-4 py-3 font-medium">Open Invoices</th>
                  <th className="px-4 py-3 font-medium">Open Balance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {customers.map((c) => {
                  const stats = openByCust.get(String(c.id)) ?? { count: 0, outstanding: 0 };
                  return (
                    <tr key={String(c.id)}>
                      <td className="max-w-[260px] break-words px-4 py-3 font-medium text-slate-900 dark:text-[#E8EEF7]">
                        {String(c.name)}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-500 dark:text-[#8B98AE]">
                        {c.external_ref ? String(c.external_ref) : "—"}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600 dark:text-[#8B98AE]">
                        {Number(c.credit_terms_days)} days
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600 dark:text-[#8B98AE]">
                        {stats.count}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs font-semibold text-slate-900 dark:text-[#E8EEF7]">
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
