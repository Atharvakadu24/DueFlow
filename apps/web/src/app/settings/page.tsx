import Link from "next/link";
import { AppShell } from "@/components/shell/app-shell";
import { formatInrFromPaise } from "@/lib/format";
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
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#DBD8D0] pb-4 dark:border-[#2E2C29]">
          <div>
            <p className="font-mono text-[11px] font-medium uppercase tracking-wider text-[#8A5A00] dark:text-[#E8A317]">
              Workspace Configuration
            </p>
            <h1 className="mt-1 font-display text-2xl font-semibold tracking-tight text-[#171614] dark:text-[#EDEBE6]">
              Organisation Settings
            </h1>
          </div>
          <Link
            href="/onboarding?new=1"
            className="rounded-[4px] bg-[#171614] px-3.5 py-2 text-xs font-semibold text-[#FCFBF8] transition hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#171614] dark:bg-[#EDEBE6] dark:text-[#121110] dark:focus-visible:outline-[#EDEBE6]"
          >
            New organisation
          </Link>
        </div>

        <section className="rounded-[4px] border border-[#DBD8D0] bg-[#FCFBF8] p-6 dark:border-[#2E2C29] dark:bg-[#1A1918]">
          <h2 className="font-display text-base font-semibold text-[#171614] dark:text-[#EDEBE6]">
            Active Organisation
          </h2>
          <dl className="mt-4 divide-y divide-[#DBD8D0] text-sm dark:divide-[#2E2C29]">
            <div className="flex justify-between gap-4 py-2.5">
              <dt className="text-[#66625B] dark:text-[#9C9890]">Name</dt>
              <dd className="font-medium text-[#171614] dark:text-[#EDEBE6]">{activeOrg.name}</dd>
            </div>
            <div className="flex justify-between gap-4 py-2.5">
              <dt className="text-[#66625B] dark:text-[#9C9890]">Currency</dt>
              <dd className="font-mono text-[#171614] dark:text-[#EDEBE6]">
                {activeOrg.currencyCode}
              </dd>
            </div>
            <div className="flex justify-between gap-4 py-2.5">
              <dt className="text-[#66625B] dark:text-[#9C9890]">Minimum cash buffer</dt>
              <dd className="font-mono font-semibold tabular-nums text-[#171614] dark:text-[#EDEBE6]">
                {formatInrFromPaise(activeOrg.cashBufferPaise)}
              </dd>
            </div>
          </dl>
          <p className="mt-4 rounded-[4px] border border-[#DBD8D0] bg-[#F4F3EF] p-3 text-xs text-[#66625B] dark:border-[#2E2C29] dark:bg-[#121110] dark:text-[#9C9890]">
            Self-serve buffer editing and team invitation management UI are not yet enabled in this
            milestone. Use the top bar business switcher to change organisations.
          </p>
        </section>
      </div>
    </AppShell>
  );
}
