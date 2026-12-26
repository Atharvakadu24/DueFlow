import Link from "next/link";
import { ImportWorkbench } from "@/components/imports/import-workbench";
import { hasMinimumRole, requireOrgContext } from "@/lib/auth/org-context";

export const dynamic = "force-dynamic";

export default async function ImportsPage() {
  const { activeOrg } = await requireOrgContext();
  const canImport = hasMinimumRole(activeOrg.role, "accounts");

  return (
    <main className="mx-auto max-w-5xl px-6 py-10">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-neutral-200 pb-6">
        <div>
          <p className="text-xs font-medium uppercase tracking-wide text-neutral-500">
            Data Import
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-neutral-900">
            {activeOrg.name}
          </h1>
          <p className="mt-1 text-sm text-neutral-600">
            Active role: <span className="font-medium text-neutral-900">{activeOrg.role}</span>
          </p>
        </div>

        <Link
          href="/dashboard"
          className="rounded-lg border border-neutral-300 px-3 py-2 text-sm font-medium text-neutral-800 hover:bg-neutral-50"
        >
          Back to dashboard
        </Link>
      </header>

      <div className="mt-8">
        {canImport ? (
          <ImportWorkbench />
        ) : (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-900">
            <h2 className="font-semibold">Read-only access</h2>
            <p className="mt-1">
              Your <span className="font-medium">viewer</span> role cannot upload or commit
              financial imports. Ask an organisation owner or accounts member to perform imports.
            </p>
          </div>
        )}
      </div>
    </main>
  );
}
