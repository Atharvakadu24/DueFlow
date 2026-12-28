import { MoneyOutView } from "@/components/money-out/money-out-view";
import { AppShell } from "@/components/shell/app-shell";
import { hasMinimumRole, requireOrgContext } from "@/lib/auth/org-context";
import { loadMoneyOutWithClient } from "@/lib/money-out/service";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function MoneyOutPage() {
  const { user, activeOrg, memberships } = await requireOrgContext();
  const canImport = hasMinimumRole(activeOrg.role, "accounts");
  const supabase = await createSupabaseServerClient();

  const outcome = await loadMoneyOutWithClient({
    supabase,
    orgId: activeOrg.orgId,
  });

  const freshnessLabel =
    outcome.status === "ready"
      ? `${outcome.data.openBillCount} open ${outcome.data.openBillCount === 1 ? "bill" : "bills"}`
      : "Payables & outflows";

  return (
    <AppShell
      activeOrg={activeOrg}
      memberships={memberships}
      userEmail={user.email}
      freshnessLabel={freshnessLabel}
    >
      <MoneyOutView initialOutcome={outcome} canImport={canImport} />
    </AppShell>
  );
}
