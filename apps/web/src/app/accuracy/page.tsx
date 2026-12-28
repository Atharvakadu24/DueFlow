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
        <div className="border-b border-[#DBD8D0] pb-4 dark:border-[#2E2C29]">
          <p className="font-mono text-[11px] font-medium uppercase tracking-wider text-[#8A5A00] dark:text-[#E8A317]">
            Model Auditability
          </p>
          <h1 className="mt-1 font-display text-2xl font-semibold tracking-tight text-[#171614] dark:text-[#EDEBE6]">
            Forecast History &amp; Calibration Status
          </h1>
        </div>

        <div className="rounded-[4px] border border-[#8A5A00]/40 bg-[#8A5A00]/10 p-4 text-xs leading-relaxed text-[#171614] dark:border-[#E8A317]/40 dark:bg-[#E8A317]/10 dark:text-[#EDEBE6]">
          <p className="font-semibold">Backtest &amp; Calibration Notice</p>
          <p className="mt-1 text-[#66625B] dark:text-[#9C9890]">
            Automated out-of-sample backtesting against realized cash balances is not yet enabled.
            This page displays persisted forecast snapshots so you can inspect historical runs
            honestly without fabricated accuracy metrics.
          </p>
        </div>

        {error ? (
          <div className="rounded-[4px] border border-[#B3261E]/40 bg-[#B3261E]/10 p-4 text-sm text-[#B3261E] dark:border-[#EF6A54]/40 dark:bg-[#EF6A54]/10 dark:text-[#EF6A54]">
            Unable to load forecast run history.
          </div>
        ) : !runs || runs.length === 0 ? (
          <div className="rounded-[4px] border border-[#DBD8D0] bg-[#FCFBF8] p-8 text-center dark:border-[#2E2C29] dark:bg-[#1A1918]">
            <h2 className="font-display text-base font-semibold text-[#171614] dark:text-[#EDEBE6]">
              No persisted forecast runs yet
            </h2>
            <p className="mt-1 text-sm text-[#66625B] dark:text-[#9C9890]">
              Visit Runway as an owner or accounts user to record your first forecast snapshot.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto rounded-[4px] border border-[#DBD8D0] bg-[#FCFBF8] dark:border-[#2E2C29] dark:bg-[#1A1918]">
            <table className="min-w-full divide-y divide-[#DBD8D0] text-left text-xs dark:divide-[#2E2C29]">
              <thead className="bg-[#F4F3EF] font-mono text-[11px] uppercase tracking-wider text-[#66625B] dark:bg-[#121110] dark:text-[#9C9890]">
                <tr>
                  <th className="px-4 py-3 font-medium">As-of Date</th>
                  <th className="px-4 py-3 text-right font-medium">Horizon</th>
                  <th className="px-4 py-3 text-right font-medium">Simulations</th>
                  <th className="px-4 py-3 text-right font-medium">Breach Prob.</th>
                  <th className="px-4 py-3 text-right font-medium">Expected Shortfall</th>
                  <th className="px-4 py-3 text-right font-medium">Data Rev.</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DBD8D0] dark:divide-[#2E2C29]">
                {runs.map((r) => (
                  <tr
                    key={String(r.id)}
                    className="transition-colors hover:bg-[#F4F3EF]/60 dark:hover:bg-[#121110]/50"
                  >
                    <td className="px-4 py-3 font-mono text-[#171614] dark:text-[#EDEBE6]">
                      {formatHumanDate(String(r.as_of_date))}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-[#66625B] dark:text-[#9C9890]">
                      {Number(r.horizon_days)}d
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-[#66625B] dark:text-[#9C9890]">
                      {Number(r.simulations).toLocaleString("en-IN")}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-[#171614] dark:text-[#EDEBE6]">
                      {(Number(r.horizon_breach_probability) * 100).toFixed(1)}%
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums text-[#171614] dark:text-[#EDEBE6]">
                      {formatInrFromPaise(Number(r.expected_shortfall_paise))}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-[#66625B] dark:text-[#9C9890]">
                      d{r.data_version ?? "—"}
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
