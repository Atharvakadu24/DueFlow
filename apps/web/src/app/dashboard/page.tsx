import Link from "next/link";
import { signOutAction, switchOrganisationAction } from "@/app/actions/auth";
import { RunwayDashboard } from "@/components/forecast/runway-dashboard";
import { hasMinimumRole, requireOrgContext } from "@/lib/auth/org-context";
import { loadAndRunOrgForecastWithClient } from "@/lib/forecast/service";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const { user, activeOrg, memberships } = await requireOrgContext();
  const canWriteAccounting = hasMinimumRole(activeOrg.role, "accounts");
  const isOwner = hasMinimumRole(activeOrg.role, "owner");

  const supabase = await createSupabaseServerClient();
  const forecastOutcome = await loadAndRunOrgForecastWithClient({
    supabase,
    orgId: activeOrg.orgId,
    userId: user.id,
    role: activeOrg.role,
    cashBufferPaise: activeOrg.cashBufferPaise,
  });

  return (
    <main className="mx-auto flex min-h-screen max-w-4xl flex-col gap-8 px-6 py-12">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-neutral-200 pb-6">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-neutral-500">
            Active Workspace
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-neutral-900">
            {activeOrg.name}
          </h1>
          <p className="mt-1 text-sm text-neutral-600">
            Slug: <span className="font-mono">{activeOrg.slug}</span> · Role:{" "}
            <span className="font-medium capitalize">{activeOrg.role}</span> · Currency:{" "}
            {activeOrg.currencyCode}
          </p>
        </div>

        <div className="flex items-center gap-3">
          <Link
            href="/chase"
            className="rounded-lg border border-neutral-300 px-3 py-2 text-sm font-medium text-neutral-800 hover:bg-neutral-50"
          >
            Chase Queue
          </Link>
          <Link
            href="/imports"
            className="rounded-lg border border-neutral-300 px-3 py-2 text-sm font-medium text-neutral-800 hover:bg-neutral-50"
          >
            Imports
          </Link>
          <Link
            href="/onboarding?new=1"
            className="rounded-lg border border-neutral-300 px-3 py-2 text-sm font-medium text-neutral-800 hover:bg-neutral-50"
          >
            New organisation
          </Link>
          <form action={signOutAction}>
            <button
              type="submit"
              className="rounded-lg bg-neutral-900 px-3 py-2 text-sm font-medium text-white hover:bg-neutral-800"
            >
              Sign out
            </button>
          </form>
        </div>
      </header>

      {memberships.length > 1 ? (
        <section className="rounded-xl border border-neutral-200 bg-white p-6">
          <h2 className="text-sm font-semibold text-neutral-900">Switch Organisation</h2>
          <form
            action={switchOrganisationAction}
            className="mt-3 flex flex-wrap items-center gap-3"
          >
            <select
              name="orgId"
              defaultValue={activeOrg.orgId}
              className="rounded-lg border border-neutral-300 px-3 py-2 text-sm text-neutral-900"
            >
              {memberships.map((m) => (
                <option key={m.orgId} value={m.orgId}>
                  {m.name} ({m.role})
                </option>
              ))}
            </select>
            <button
              type="submit"
              className="rounded-lg border border-neutral-300 px-3 py-2 text-sm font-medium text-neutral-800 hover:bg-neutral-50"
            >
              Switch
            </button>
          </form>
        </section>
      ) : null}

      <RunwayDashboard initialOutcome={forecastOutcome} canWriteAccounting={canWriteAccounting} />

      <section className="grid gap-4 sm:grid-cols-2">
        <div className="rounded-xl border border-neutral-200 bg-white p-6">
          <h2 className="text-base font-semibold text-neutral-900">Session</h2>
          <p className="mt-2 text-sm text-neutral-600">
            Signed in as{" "}
            <span className="font-medium text-neutral-900">{user.email ?? user.id}</span>
          </p>
        </div>

        <div className="rounded-xl border border-neutral-200 bg-white p-6">
          <h2 className="text-base font-semibold text-neutral-900">Permissions</h2>
          <ul className="mt-2 space-y-1 text-sm text-neutral-600">
            <li>Read ledger &amp; forecasts: Allowed</li>
            <li>Record invoices &amp; payments: {canWriteAccounting ? "Allowed" : "View only"}</li>
            <li>Manage organisation &amp; team: {isOwner ? "Allowed" : "Owner only"}</li>
          </ul>
        </div>
      </section>
    </main>
  );
}
