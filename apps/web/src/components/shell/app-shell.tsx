"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Activity,
  BarChart3,
  FileSpreadsheet,
  ListChecks,
  LogOut,
  Menu,
  Settings,
  Users,
  X,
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
  { href: "/dashboard", label: "Runway", icon: Activity },
  { href: "/chase", label: "Chase queue", icon: ListChecks },
  { href: "/customers", label: "Customers", icon: Users },
  { href: "/imports", label: "Imports", icon: FileSpreadsheet },
  { href: "/accuracy", label: "Accuracy", icon: BarChart3 },
  { href: "/settings", label: "Settings", icon: Settings },
] as const;

export function AppShell({
  activeOrg,
  memberships,
  userEmail,
  freshnessLabel,
  children,
}: AppShellProps) {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between p-4">
      <div className="space-y-6">
        <div className="flex items-center justify-between px-2">
          <Link
            href="/dashboard"
            className="text-lg font-semibold tracking-tight text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-600 dark:text-[#E8EEF7] dark:focus-visible:outline-[#2DD4BF]"
          >
            Dueflow
          </Link>
          <span className="rounded-full bg-teal-50 px-2 py-0.5 text-[11px] font-medium capitalize text-teal-800 dark:bg-[#2DD4BF]/15 dark:text-[#2DD4BF]">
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
                onClick={() => setMobileOpen(false)}
                className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-600 dark:focus-visible:outline-[#2DD4BF] ${
                  isActive
                    ? "bg-teal-50 text-teal-900 dark:bg-[#2DD4BF]/15 dark:text-[#2DD4BF]"
                    : "text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-[#8B98AE] dark:hover:bg-slate-800/60 dark:hover:text-[#E8EEF7]"
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>
      </div>

      <div className="space-y-3 border-t border-slate-200 pt-4 dark:border-slate-800">
        {memberships.length > 1 ? (
          <form action={switchOrganisationAction} className="space-y-1.5">
            <label
              htmlFor="sidebar-org-switch"
              className="block text-[11px] font-medium uppercase tracking-wide text-slate-500 dark:text-[#8B98AE]"
            >
              Business
            </label>
            <div className="flex gap-1.5">
              <select
                id="sidebar-org-switch"
                name="orgId"
                defaultValue={activeOrg.orgId}
                className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-[#070B14] dark:text-[#E8EEF7]"
              >
                {memberships.map((m) => (
                  <option key={m.orgId} value={m.orgId}>
                    {m.name} ({m.role})
                  </option>
                ))}
              </select>
              <button
                type="submit"
                className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-[#E8EEF7] dark:hover:bg-slate-800"
              >
                Go
              </button>
            </div>
          </form>
        ) : (
          <div className="px-1">
            <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500 dark:text-[#8B98AE]">
              Business
            </p>
            <p className="truncate text-xs font-semibold text-slate-900 dark:text-[#E8EEF7]">
              {activeOrg.name}
            </p>
          </div>
        )}

        <div className="flex items-center justify-between gap-2 px-1">
          <span className="truncate text-xs text-slate-500 dark:text-[#8B98AE]">
            {userEmail ?? "Signed in"}
          </span>
          <form action={signOutAction}>
            <button
              type="submit"
              aria-label="Sign out"
              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-teal-600 dark:text-[#8B98AE] dark:hover:bg-slate-800 dark:hover:text-[#E8EEF7]"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Sign out</span>
            </button>
          </form>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900 dark:bg-[#070B14] dark:text-[#E8EEF7]">
      {/* Desktop Sidebar */}
      <aside className="hidden w-60 shrink-0 border-r border-slate-200 bg-white lg:block dark:border-slate-800 dark:bg-[#0E1524]">
        <div className="sticky top-0 h-screen">{sidebarContent}</div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen ? (
        <div
          className="fixed inset-0 z-50 flex lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Mobile navigation"
        >
          <div className="fixed inset-0 bg-slate-950/50" onClick={() => setMobileOpen(false)} />
          <aside className="relative z-10 w-64 max-w-[80vw] border-r border-slate-200 bg-white dark:border-slate-800 dark:bg-[#0E1524]">
            <div className="flex justify-end p-2">
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                aria-label="Close navigation menu"
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:text-[#8B98AE] dark:hover:bg-slate-800"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
            <div className="h-[calc(100%-3rem)]">{sidebarContent}</div>
          </aside>
        </div>
      ) : null}

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-xs dark:border-slate-800 dark:bg-[#070B14]/95">
          <div className="mx-auto flex max-w-[1280px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6 lg:px-8">
            <div className="flex min-w-0 items-center gap-3">
              <button
                type="button"
                onClick={() => setMobileOpen(true)}
                aria-label="Open navigation menu"
                className="rounded-lg border border-slate-200 p-1.5 text-slate-700 hover:bg-slate-100 lg:hidden dark:border-slate-700 dark:text-[#E8EEF7] dark:hover:bg-slate-800"
              >
                <Menu className="h-5 w-5" aria-hidden="true" />
              </button>
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-slate-900 dark:text-[#E8EEF7]">
                  {activeOrg.name}
                </p>
                {freshnessLabel ? (
                  <p className="truncate text-[11px] text-slate-500 dark:text-[#8B98AE]">
                    {freshnessLabel}
                  </p>
                ) : null}
              </div>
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
    </div>
  );
}
