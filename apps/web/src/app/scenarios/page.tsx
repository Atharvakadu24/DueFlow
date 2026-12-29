import { ScenarioStudio } from "@/components/scenarios/scenario-studio";
import { AppShell } from "@/components/shell/app-shell";
import { hasMinimumRole, requireOrgContext } from "@/lib/auth/org-context";
import { getKolkataTodayIsoDate } from "@/lib/forecast/input-builder";
import { loadScenarioStudioData } from "@/lib/scenarios/service";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function ScenariosPage() {
  const { user, activeOrg, memberships } = await requireOrgContext();
  const canEdit = hasMinimumRole(activeOrg.role, "accounts");
  const supabase = await createSupabaseServerClient();
  const data = await loadScenarioStudioData(supabase, activeOrg.orgId);
  const todayIso = getKolkataTodayIsoDate();

  return (
    <AppShell
      activeOrg={activeOrg}
      memberships={memberships}
      userEmail={user.email}
      freshnessLabel={`${data.scenarios.length} saved`}
    >
      <ScenarioStudio
        initialScenarios={data.scenarios}
        customers={data.customers}
        openInvoices={data.openInvoices}
        currentDataVersion={data.currentDataVersion}
        todayIso={todayIso}
        canEdit={canEdit}
      />
    </AppShell>
  );
}
