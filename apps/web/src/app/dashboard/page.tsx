import { RunwayDashboard } from "@/components/forecast/runway-dashboard";
import { AppShell } from "@/components/shell/app-shell";
import { hasMinimumRole, requireOrgContext } from "@/lib/auth/org-context";
import { formatHumanDate } from "@/lib/format";
import { loadAndRunOrgForecastWithClient } from "@/lib/forecast/service";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const { user, activeOrg, memberships } = await requireOrgContext();
  const canWriteAccounting = hasMinimumRole(activeOrg.role, "accounts");

  const supabase = await createSupabaseServerClient();
  const forecastOutcome = await loadAndRunOrgForecastWithClient({
    supabase,
    orgId: activeOrg.orgId,
    userId: user.id,
    role: activeOrg.role,
    cashBufferPaise: activeOrg.cashBufferPaise,
  });

  const freshnessLabel =
    forecastOutcome.status === "ready"
      ? `Runway as of ${formatHumanDate(forecastOutcome.forecast.asOfDate)}`
      : "Runway forecast";

  return (
    <AppShell
      activeOrg={activeOrg}
      memberships={memberships}
      userEmail={user.email}
      freshnessLabel={freshnessLabel}
    >
      <RunwayDashboard initialOutcome={forecastOutcome} canWriteAccounting={canWriteAccounting} />
    </AppShell>
  );
}
