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
        <div className="border-b border-[#DDD3BF] pb-4 dark:border-[#362F26]">
          <p className="font-mono text-[11px] font-medium uppercase tracking-wider text-[#8A5A00] dark:text-[#E8A317]">
            Data Import
          </p>
          <h1 className="mt-1 font-display text-2xl font-semibold tracking-tight text-[#1E1A16] dark:text-[#F1E9D8]">
            Import Financial Records
          </h1>
        </div>

        {canImport ? (
          <ImportWorkbench />
        ) : (
          <div className="rounded-[4px] border border-[#8A5A00]/40 bg-[#8A5A00]/10 p-6 text-sm text-[#1E1A16] dark:border-[#E8A317]/40 dark:bg-[#E8A317]/10 dark:text-[#F1E9D8]">
            <h2 className="font-display font-semibold">Read-only access</h2>
            <p className="mt-1 text-[#6B6155] dark:text-[#A89E8C]">
              Your <span className="font-mono font-medium">viewer</span> role cannot upload or
              commit financial imports. Ask an organisation owner or accounts member to perform
              imports.
            </p>
          </div>
        )}
      </div>
    </AppShell>
  );
}
