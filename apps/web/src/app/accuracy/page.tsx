import { AppShell } from "@/components/shell/app-shell";
import { formatHumanDate, formatInrFromPaise } from "@/lib/format";
import { requireOrgContext } from "@/lib/auth/org-context";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function AccuracyPage() {
  const { user, activeOrg, memberships } = await requireOrgContext();
  const supabase = await createSupabaseServerClient();

  const { data: runs, error } = await supabase
    .from("forecast_runs")
    .select(
      "id, as_of_date, horizon_days, simulations, horizon_breach_probability, expected_shortfall_paise, engine_version, data_version, created_at",
    )
    .eq("org_id", activeOrg.orgId)
    .order("created_at", { ascending: false })
    .limit(20);

  return (
    <AppShell
      activeOrg={activeOrg}
      memberships={memberships}
      userEmail={user.email}
      freshnessLabel="Persisted forecast runs"
    >
      <div className="space-y-6">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-teal-700 dark:text-[#2DD4BF]">
            Model Auditability
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900 dark:text-[#E8EEF7]">
            Forecast History &amp; Calibration Status
          </h1>
        </div>

        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs leading-relaxed text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
          <p className="font-semibold">Backtest &amp; Calibration Notice</p>
          <p className="mt-1">
            Automated out-of-sample backtesting against realized cash balances is not yet enabled.
            This page displays persisted forecast snapshots so you can inspect historical runs and
            model versions honestly without fabricated accuracy metrics.
          </p>
        </div>

        {error ? (
          <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800 dark:border-red-900/60 dark:bg-red-950/30 dark:text-[#F87171]">
            Unable to load forecast run history.
          </div>
        ) : !runs || runs.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white p-8 text-center shadow-xs dark:border-slate-800 dark:bg-[#0E1524]">
            <h2 className="text-base font-semibold text-slate-900 dark:text-[#E8EEF7]">
              No persisted forecast runs yet
            </h2>
            <p className="mt-1 text-sm text-slate-600 dark:text-[#8B98AE]">
              Visit Runway as an owner or accounts user to record your first forecast snapshot.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-[#0E1524]">
            <table className="min-w-full divide-y divide-slate-200 text-left text-xs dark:divide-slate-800">
              <thead className="bg-slate-50 text-slate-600 dark:bg-[#070B14] dark:text-[#8B98AE]">
                <tr>
                  <th className="px-4 py-3 font-medium">As-of Date</th>
                  <th className="px-4 py-3 font-medium">Horizon</th>
                  <th className="px-4 py-3 font-medium">Simulations</th>
                  <th className="px-4 py-3 font-medium">Breach Prob.</th>
                  <th className="px-4 py-3 font-medium">Expected Shortfall</th>
                  <th className="px-4 py-3 font-medium">Engine / Data</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {runs.map((r) => (
                  <tr key={String(r.id)}>
                    <td className="px-4 py-3 font-mono text-[#1E1A16] dark:text-[#F1E9D8]">
                      {formatHumanDate(String(r.as_of_date))}
                    </td>
                    <td className="px-4 py-3 text-slate-600 dark:text-[#8B98AE]">
                      {Number(r.horizon_days)}d
                    </td>
                    <td className="px-4 py-3 font-mono text-slate-600 dark:text-[#8B98AE]">
                      {Number(r.simulations).toLocaleString("en-IN")}
                    </td>
                    <td className="px-4 py-3 font-mono text-slate-900 dark:text-[#E8EEF7]">
                      {(Number(r.horizon_breach_probability) * 100).toFixed(1)}%
                    </td>
                    <td className="px-4 py-3 font-mono text-slate-900 dark:text-[#E8EEF7]">
                      {formatInrFromPaise(Number(r.expected_shortfall_paise))}
                    </td>
                    <td className="px-4 py-3 font-mono text-slate-500 dark:text-[#8B98AE]">
                      v{r.engine_version ? String(r.engine_version) : "0.1.0"} · d
                      {r.data_version ?? "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </AppShell>
  );
}
