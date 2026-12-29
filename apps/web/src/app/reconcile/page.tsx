import { ReconcileWorkspace } from "@/components/reconcile/reconcile-workspace";
import { AppShell } from "@/components/shell/app-shell";
import { hasMinimumRole, requireOrgContext } from "@/lib/auth/org-context";
import {
  computeReconciliationOverview,
  computeTransactionMatchCandidates,
  listBankStatements,
  listBankTransactionsWithDuplicateFlags,
  loadReconciliationMatchingContext,
} from "@/lib/reconcile/service";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function ReconcilePage() {
  const { user, activeOrg, memberships } = await requireOrgContext();
  const canEdit = hasMinimumRole(activeOrg.role, "accounts");
  const supabase = await createSupabaseServerClient();

  const [statements, transactions, matchingContext] = await Promise.all([
    listBankStatements(supabase, activeOrg.orgId),
    listBankTransactionsWithDuplicateFlags(supabase, activeOrg.orgId, { limit: 250 }),
    loadReconciliationMatchingContext(supabase, activeOrg.orgId),
  ]);

  const overview = computeReconciliationOverview(statements, transactions);
  const matchResultsByTxnId = computeTransactionMatchCandidates(transactions, matchingContext);

  const freshnessLabel = `${overview.requiringReview} to review`;

  return (
    <AppShell
      activeOrg={activeOrg}
      memberships={memberships}
      userEmail={user.email}
      freshnessLabel={freshnessLabel}
    >
      <ReconcileWorkspace
        statements={statements}
        transactions={transactions}
        overview={overview}
        matchResultsByTxnId={matchResultsByTxnId}
        customers={matchingContext.customers}
        openInvoices={matchingContext.openInvoices}
        existingPayments={matchingContext.existingPayments}
        canEdit={canEdit}
      />
    </AppShell>
  );
}
