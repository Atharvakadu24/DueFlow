import { ImportWorkbench } from "@/components/imports/import-workbench";
import { AppShell } from "@/components/shell/app-shell";
import { hasMinimumRole, requireOrgContext } from "@/lib/auth/org-context";

export const dynamic = "force-dynamic";

export default async function ImportsPage() {
  const { user, activeOrg, memberships } = await requireOrgContext();
  const canImport = hasMinimumRole(activeOrg.role, "accounts");

  return (
    <AppShell
      activeOrg={activeOrg}
      memberships={memberships}
      userEmail={user.email}
      freshnessLabel="CSV & Excel ledger import"
    >
      <div className="space-y-6">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-teal-700 dark:text-[#2DD4BF]">
            Data Import
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900 dark:text-[#E8EEF7]">
            Import Financial Records
          </h1>
        </div>

        {canImport ? (
          <ImportWorkbench />
        ) : (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
            <h2 className="font-semibold">Read-only access</h2>
            <p className="mt-1">
              Your <span className="font-medium">viewer</span> role cannot upload or commit
              financial imports. Ask an organisation owner or accounts member to perform imports.
            </p>
          </div>
        )}
      </div>
    </AppShell>
  );
}
