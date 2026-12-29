import { CreditWorkbench } from "@/components/credit/credit-workbench";
import { AppShell } from "@/components/shell/app-shell";
import { requireOrgContext } from "@/lib/auth/org-context";
import { loadCreditCustomers } from "@/lib/credit/service";
import { getKolkataTodayIsoDate } from "@/lib/forecast/input-builder";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function CreditPage(props: {
  readonly searchParams: Promise<{ customerId?: string }>;
}) {
  const { user, activeOrg, memberships } = await requireOrgContext();
  const searchParams = await props.searchParams;
  const supabase = await createSupabaseServerClient();
  const customers = await loadCreditCustomers(supabase, activeOrg.orgId);
  const todayIso = getKolkataTodayIsoDate();

  return (
    <AppShell
      activeOrg={activeOrg}
      memberships={memberships}
      userEmail={user.email}
      freshnessLabel={`${customers.length} customer(s)`}
    >
      <CreditWorkbench
        customers={customers}
        initialCustomerId={searchParams.customerId}
        todayIso={todayIso}
      />
    </AppShell>
  );
}
