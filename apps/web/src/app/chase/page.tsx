import { ChaseQueueClient } from "@/components/chase/chase-queue";
import { AppShell } from "@/components/shell/app-shell";
import { hasMinimumRole, requireOrgContext } from "@/lib/auth/org-context";
import { loadOrgChaseQueueWithClient } from "@/lib/chase/service";
import { formatHumanDate } from "@/lib/format";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function ChaseQueuePage() {
  const { user, activeOrg, memberships } = await requireOrgContext();
  const canWriteAccounting = hasMinimumRole(activeOrg.role, "accounts");

  const supabase = await createSupabaseServerClient();
  const outcome = await loadOrgChaseQueueWithClient({
    supabase,
    orgId: activeOrg.orgId,
    cashBufferPaise: activeOrg.cashBufferPaise,
  });

  return (
    <AppShell
      activeOrg={activeOrg}
      memberships={memberships}
      userEmail={user.email}
      freshnessLabel={
        outcome.status === "ready"
          ? `${outcome.queue.totalEligibleOpenInvoices} open invoice(s) · ${formatHumanDate(outcome.queue.asOfDate)}`
          : "Collection queue"
      }
    >
      <ChaseQueueClient initialOutcome={outcome} canWriteAccounting={canWriteAccounting} />
    </AppShell>
  );
}
