import Link from "next/link";
import { AppShell } from "@/components/shell/app-shell";
import { formatInrFromPaise } from "@/components/forecast/runway-dashboard";
import { requireOrgContext } from "@/lib/auth/org-context";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const { user, activeOrg, memberships } = await requireOrgContext();

  return (
    <AppShell
      activeOrg={activeOrg}
      memberships={memberships}
      userEmail={user.email}
      freshnessLabel={`Role: ${activeOrg.role}`}
    >
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-xs font-medium uppercase tracking-wider text-teal-700 dark:text-[#2DD4BF]">
              Workspace Configuration
            </p>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900 dark:text-[#E8EEF7]">
              Organisation Settings
            </h1>
          </div>
          <Link
            href="/onboarding?new=1"
            className="rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800 dark:bg-[#2DD4BF] dark:text-[#070B14]"
          >
            New organisation
          </Link>
        </div>

        <section className="grid gap-4 sm:grid-cols-2">
          <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-[#0E1524]">
            <h2 className="text-base font-semibold text-slate-900 dark:text-[#E8EEF7]">
              Active Organisation
            </h2>
            <dl className="mt-4 space-y-2 text-sm">
              <div className="flex justify-between gap-4">
                <dt className="text-slate-500 dark:text-[#8B98AE]">Name</dt>
                <dd className="font-medium text-slate-900 dark:text-[#E8EEF7]">{activeOrg.name}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-slate-500 dark:text-[#8B98AE]">Slug</dt>
                <dd className="font-mono text-xs text-slate-700 dark:text-[#E8EEF7]">
                  {activeOrg.slug}
                </dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-slate-500 dark:text-[#8B98AE]">Currency</dt>
                <dd className="text-slate-900 dark:text-[#E8EEF7]">{activeOrg.currencyCode}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-slate-500 dark:text-[#8B98AE]">Minimum cash buffer</dt>
                <dd className="font-mono font-medium text-slate-900 dark:text-[#E8EEF7]">
                  {formatInrFromPaise(activeOrg.cashBufferPaise)}
                </dd>
              </div>
            </dl>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-[#0E1524]">
            <h2 className="text-base font-semibold text-slate-900 dark:text-[#E8EEF7]">
              Session &amp; Team Access
            </h2>
            <p className="mt-2 text-sm text-slate-600 dark:text-[#8B98AE]">
              Signed in as{" "}
              <span className="font-medium text-slate-900 dark:text-[#E8EEF7]">
                {user.email ?? user.id}
              </span>{" "}
              with role{" "}
              <span className="font-medium capitalize text-slate-900 dark:text-[#E8EEF7]">
                {activeOrg.role}
              </span>
              .
            </p>
            <p className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600 dark:border-slate-800 dark:bg-[#070B14] dark:text-[#8B98AE]">
              Self-serve buffer editing and team invitation management UI are not yet enabled in
              this milestone. Use the sidebar business switcher to change organisations.
            </p>
          </div>
        </section>
      </div>
    </AppShell>
  );
}
