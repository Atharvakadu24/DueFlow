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
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#DDD3BF] pb-4 dark:border-[#362F26]">
          <div>
            <p className="font-mono text-[11px] font-medium uppercase tracking-wider text-[#8A5A00] dark:text-[#E8A317]">
              Workspace Configuration
            </p>
            <h1 className="mt-1 font-display text-2xl font-semibold tracking-tight text-[#1E1A16] dark:text-[#F1E9D8]">
              Organisation Settings
            </h1>
          </div>
          <Link
            href="/onboarding?new=1"
            className="rounded-[4px] bg-[#8A5A00] px-3.5 py-2 text-xs font-semibold text-[#FFFCF5] transition hover:bg-[#734B00] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#8A5A00] dark:bg-[#E8A317] dark:text-[#14110E] dark:hover:bg-[#D19212] dark:focus-visible:outline-[#E8A317]"
          >
            New organisation
          </Link>
        </div>

        <section className="rounded-[4px] border border-[#DDD3BF] bg-[#FFFCF5] p-6 dark:border-[#362F26] dark:bg-[#1E1A15]">
          <h2 className="font-display text-base font-semibold text-[#1E1A16] dark:text-[#F1E9D8]">
            Active Organisation
          </h2>
          <dl className="mt-4 divide-y divide-[#DDD3BF] text-sm dark:divide-[#362F26]">
            <div className="flex justify-between gap-4 py-2.5">
              <dt className="text-[#6B6155] dark:text-[#A89E8C]">Name</dt>
              <dd className="font-medium text-[#1E1A16] dark:text-[#F1E9D8]">{activeOrg.name}</dd>
            </div>
            <div className="flex justify-between gap-4 py-2.5">
              <dt className="text-[#6B6155] dark:text-[#A89E8C]">Currency</dt>
              <dd className="font-mono text-[#1E1A16] dark:text-[#F1E9D8]">
                {activeOrg.currencyCode}
              </dd>
            </div>
            <div className="flex justify-between gap-4 py-2.5">
              <dt className="text-[#6B6155] dark:text-[#A89E8C]">Minimum cash buffer</dt>
              <dd className="font-mono font-semibold tabular-nums text-[#1E1A16] dark:text-[#F1E9D8]">
                {formatInrFromPaise(activeOrg.cashBufferPaise)}
              </dd>
            </div>
          </dl>
          <p className="mt-4 rounded-[4px] border border-[#DDD3BF] bg-[#F7F2E7] p-3 text-xs text-[#6B6155] dark:border-[#362F26] dark:bg-[#14110E] dark:text-[#A89E8C]">
            Self-serve buffer editing and team invitation management UI are not yet enabled in this
            milestone. Use the top bar business switcher to change organisations.
          </p>
        </section>
      </div>
    </AppShell>
  );
}
