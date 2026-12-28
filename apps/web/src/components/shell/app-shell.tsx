"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Activity,
  BarChart3,
  FileSpreadsheet,
  ListChecks,
  LogOut,
  Settings,
  Users,
} from "lucide-react";
import { signOutAction, switchOrganisationAction } from "@/app/actions/auth";
import { CommandMenu } from "@/components/shell/command-menu";
import { ThemeToggle } from "@/components/shell/theme-toggle";
import type { OrganisationMembership } from "@/lib/auth/org-context";

interface AppShellProps {
  readonly activeOrg: OrganisationMembership;
  readonly memberships: readonly OrganisationMembership[];
  readonly userEmail: string | null;
  readonly freshnessLabel?: string;
  readonly children: ReactNode;
}

const NAV_ITEMS = [
  { href: "/dashboard", label: "Runway", shortLabel: "Runway", icon: Activity },
  { href: "/chase", label: "Chase queue", shortLabel: "Chase", icon: ListChecks },
  { href: "/customers", label: "Customers", shortLabel: "Customers", icon: Users },
  { href: "/imports", label: "Imports", shortLabel: "Imports", icon: FileSpreadsheet },
  { href: "/accuracy", label: "Accuracy", shortLabel: "Accuracy", icon: BarChart3 },
  { href: "/settings", label: "Settings", shortLabel: "Settings", icon: Settings },
] as const;

export function AppShell({
  activeOrg,
  memberships,
  userEmail,
  freshnessLabel,
  children,
}: AppShellProps) {
  const pathname = usePathname();

  return (
    <div className="flex min-h-screen bg-[#F7F2E7] text-[#1E1A16] dark:bg-[#14110E] dark:text-[#F1E9D8]">
      {/* Desktop Left Sidebar */}
      <aside className="hidden w-60 shrink-0 border-r border-[#DDD3BF] bg-[#FFFCF5] lg:block dark:border-[#362F26] dark:bg-[#1E1A15]">
        <div className="sticky top-0 flex h-screen flex-col justify-between p-4">
          <div className="space-y-6">
            <div className="flex items-center justify-between border-b border-[#DDD3BF] px-2 pb-4 dark:border-[#362F26]">
              <Link
                href="/dashboard"
                className="font-display text-lg font-semibold tracking-tight text-[#1E1A16] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#8A5A00] dark:text-[#F1E9D8] dark:focus-visible:outline-[#E8A317]"
              >
                Dueflow
              </Link>
              <span className="rounded-[2px] border border-[#DDD3BF] px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-[#6B6155] dark:border-[#362F26] dark:text-[#A89E8C]">
                {activeOrg.role}
              </span>
            </div>

            <nav aria-label="Workspace navigation" className="space-y-1">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const isActive = pathname === item.href || pathname.startsWith(`${item.href}/`);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`flex items-center gap-2.5 rounded-[4px] px-3 py-2 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#8A5A00] dark:focus-visible:outline-[#E8A317] ${
                      isActive
                        ? "border-l-2 border-[#8A5A00] bg-[#F7F2E7] text-[#1E1A16] dark:border-[#E8A317] dark:bg-[#14110E] dark:text-[#F1E9D8]"
                        : "text-[#6B6155] hover:bg-[#F7F2E7]/70 hover:text-[#1E1A16] dark:text-[#A89E8C] dark:hover:bg-[#14110E]/70 dark:hover:text-[#F1E9D8]"
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </nav>
          </div>

          <div className="space-y-3 border-t border-[#DDD3BF] pt-4 dark:border-[#362F26]">
            {memberships.length > 1 ? (
              <form action={switchOrganisationAction} className="space-y-1.5">
                <label
                  htmlFor="sidebar-org-switch"
                  className="block font-mono text-[10px] uppercase tracking-wider text-[#6B6155] dark:text-[#A89E8C]"
                >
                  Business
                </label>
                <div className="flex gap-1.5">
                  <select
                    id="sidebar-org-switch"
                    name="orgId"
                    defaultValue={activeOrg.orgId}
                    className="min-w-0 flex-1 rounded-[4px] border border-[#DDD3BF] bg-[#F7F2E7] px-2 py-1.5 text-xs text-[#1E1A16] dark:border-[#362F26] dark:bg-[#14110E] dark:text-[#F1E9D8]"
                  >
                    {memberships.map((m) => (
                      <option key={m.orgId} value={m.orgId}>
                        {m.name} ({m.role})
                      </option>
                    ))}
                  </select>
                  <button
                    type="submit"
                    className="rounded-[4px] border border-[#DDD3BF] px-2.5 py-1.5 text-xs font-medium text-[#1E1A16] hover:bg-[#F7F2E7] dark:border-[#362F26] dark:text-[#F1E9D8] dark:hover:bg-[#14110E]"
                  >
                    Go
                  </button>
                </div>
              </form>
            ) : (
              <div className="px-1">
                <p className="font-mono text-[10px] uppercase tracking-wider text-[#6B6155] dark:text-[#A89E8C]">
                  Business
                </p>
                <p className="truncate text-xs font-semibold text-[#1E1A16] dark:text-[#F1E9D8]">
                  {activeOrg.name}
                </p>
              </div>
            )}

            <div className="flex items-center justify-between gap-2 px-1">
              <span className="truncate text-xs text-[#6B6155] dark:text-[#A89E8C]">
                {userEmail ?? "Account"}
              </span>
              <form action={signOutAction}>
                <button
                  type="submit"
                  aria-label="Sign out"
                  className="inline-flex items-center gap-1 rounded-[4px] px-2 py-1 text-xs font-medium text-[#6B6155] hover:bg-[#F7F2E7] hover:text-[#1E1A16] focus-visible:outline-2 focus-visible:outline-[#8A5A00] dark:text-[#A89E8C] dark:hover:bg-[#14110E] dark:hover:text-[#F1E9D8]"
                >
                  <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Sign out</span>
                </button>
              </form>
            </div>
          </div>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col pb-16 lg:pb-0">
        <header className="sticky top-0 z-30 border-b border-[#DDD3BF] bg-[#F7F2E7]/95 dark:border-[#362F26] dark:bg-[#14110E]/95">
          <div className="mx-auto flex max-w-[1280px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6 lg:px-8">
            <div className="min-w-0">
              <p className="truncate font-display text-sm font-semibold text-[#1E1A16] dark:text-[#F1E9D8]">
                {activeOrg.name}
              </p>
              {freshnessLabel ? (
                <p className="truncate font-mono text-[11px] text-[#6B6155] dark:text-[#A89E8C]">
                  {freshnessLabel}
                </p>
              ) : null}
            </div>

            <div className="flex items-center gap-2">
              <CommandMenu />
              <ThemeToggle />
            </div>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1280px] flex-1 px-4 py-6 sm:px-6 lg:px-8 dueflow-enter">
          {children}
        </main>
      </div>

      {/* Mobile Bottom Navigation Bar (< lg) */}
      <nav
        aria-label="Mobile navigation"
        className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-6 border-t border-[#DDD3BF] bg-[#FFFCF5] lg:hidden dark:border-[#362F26] dark:bg-[#1E1A15]"
      >
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = pathname === item.href || pathname.startsWith(`${item.href}/`);
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`flex flex-col items-center justify-center gap-0.5 py-2 text-[10px] font-medium transition-colors ${
                isActive
                  ? "border-t-2 border-[#8A5A00] text-[#8A5A00] dark:border-[#E8A317] dark:text-[#E8A317]"
                  : "text-[#6B6155] dark:text-[#A89E8C]"
              }`}
            >
              <Icon className="h-4 w-4" aria-hidden="true" />
              <span className="truncate">{item.shortLabel}</span>
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
