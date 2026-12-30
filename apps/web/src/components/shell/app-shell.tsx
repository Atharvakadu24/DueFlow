"use client";

import type { ReactNode } from "react";
import { useFormStatus } from "react-dom";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Activity,
  ArrowLeftRight,
  BarChart3,
  FileSpreadsheet,
  ListChecks,
  LogOut,
  Receipt,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  Users,
} from "lucide-react";
import { signOutAction, switchOrganisationAction } from "@/app/actions/auth";
import { Logo } from "@/components/brand/logo";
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
  { href: "/money-out", label: "Money out", shortLabel: "Bills", icon: Receipt },
  { href: "/reconcile", label: "Reconcile", shortLabel: "Match", icon: ArrowLeftRight },
  { href: "/scenarios", label: "Scenarios", shortLabel: "What-if", icon: SlidersHorizontal },
  { href: "/credit", label: "Credit check", shortLabel: "Credit", icon: ShieldCheck },
  { href: "/customers", label: "Customers", shortLabel: "Clients", icon: Users },
  { href: "/imports", label: "Imports", shortLabel: "Import", icon: FileSpreadsheet },
  { href: "/accuracy", label: "Accuracy", shortLabel: "Audit", icon: BarChart3 },
  { href: "/settings", label: "Settings", shortLabel: "Setup", icon: Settings },
] as const;

function FormSubmitButton({
  idleLabel,
  pendingLabel,
  className,
  ariaLabel,
  children,
}: {
  readonly idleLabel: string;
  readonly pendingLabel: string;
  readonly className: string;
  readonly ariaLabel?: string;
  readonly children?: ReactNode;
}) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      aria-label={ariaLabel}
      className={`${className} disabled:opacity-50`}
    >
      {children}
      <span>{pending ? pendingLabel : idleLabel}</span>
    </button>
  );
}

export function AppShell({
  activeOrg,
  memberships,
  userEmail,
  freshnessLabel,
  children,
}: AppShellProps) {
  const pathname = usePathname();

  return (
    <div className="flex min-h-screen bg-[#F4F3EF] text-[#171614] dark:bg-[#121110] dark:text-[#EDEBE6]">
      {/* Desktop Left Sidebar */}
      <aside className="hidden w-60 shrink-0 border-r border-[#DBD8D0] bg-[#FCFBF8] lg:block dark:border-[#2E2C29] dark:bg-[#1A1918]">
        <div className="sticky top-0 flex h-screen flex-col justify-between p-4">
          <div className="space-y-6">
            <div className="flex items-center justify-between border-b border-[#DBD8D0] px-2 pb-4 dark:border-[#2E2C29]">
              <Link
                href="/dashboard"
                aria-label="Dueflow home"
                className="inline-flex items-center text-[#171614] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#171614] dark:text-[#EDEBE6] dark:focus-visible:outline-[#EDEBE6]"
              >
                <Logo variant="full" size={20} wordmarkClassName="text-lg" />
              </Link>
              <span className="rounded-[2px] border border-[#DBD8D0] px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-[#66625B] dark:border-[#2E2C29] dark:text-[#9C9890]">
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
                    className={`flex items-center gap-2.5 rounded-[4px] px-3 py-2 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#171614] dark:focus-visible:outline-[#EDEBE6] ${
                      isActive
                        ? "border-l-2 border-[#171614] bg-[#F4F3EF] text-[#171614] dark:border-[#EDEBE6] dark:bg-[#121110] dark:text-[#EDEBE6]"
                        : "text-[#66625B] hover:bg-[#F4F3EF]/70 hover:text-[#171614] dark:text-[#9C9890] dark:hover:bg-[#121110]/70 dark:hover:text-[#EDEBE6]"
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </nav>
          </div>

          <div className="space-y-3 border-t border-[#DBD8D0] pt-4 dark:border-[#2E2C29]">
            {memberships.length > 1 ? (
              <form action={switchOrganisationAction} className="space-y-1.5">
                <label
                  htmlFor="sidebar-org-switch"
                  className="block font-mono text-[10px] uppercase tracking-wider text-[#66625B] dark:text-[#9C9890]"
                >
                  Business
                </label>
                <div className="flex gap-1.5">
                  <select
                    id="sidebar-org-switch"
                    name="orgId"
                    defaultValue={activeOrg.orgId}
                    className="min-w-0 flex-1 rounded-[4px] border border-[#DBD8D0] bg-[#F4F3EF] px-2 py-1.5 text-xs text-[#171614] dark:border-[#2E2C29] dark:bg-[#121110] dark:text-[#EDEBE6]"
                  >
                    {memberships.map((m) => (
                      <option key={m.orgId} value={m.orgId}>
                        {m.name} ({m.role})
                      </option>
                    ))}
                  </select>
                  <FormSubmitButton
                    idleLabel="Go"
                    pendingLabel="..."
                    className="rounded-[4px] border border-[#DBD8D0] px-2.5 py-1.5 text-xs font-medium text-[#171614] hover:bg-[#F4F3EF] dark:border-[#2E2C29] dark:text-[#EDEBE6] dark:hover:bg-[#121110]"
                  />
                </div>
              </form>
            ) : (
              <div className="px-1">
                <p className="font-mono text-[10px] uppercase tracking-wider text-[#66625B] dark:text-[#9C9890]">
                  Business
                </p>
                <p className="truncate text-xs font-semibold text-[#171614] dark:text-[#EDEBE6]">
                  {activeOrg.name}
                </p>
              </div>
            )}

            <div className="space-y-2 px-1">
              <p
                title={userEmail ?? "Account"}
                className="break-all font-mono text-[11px] leading-snug text-[#66625B] dark:text-[#9C9890]"
              >
                {userEmail ?? "Account"}
              </p>
              <form action={signOutAction}>
                <FormSubmitButton
                  idleLabel="Sign out"
                  pendingLabel="Signing out..."
                  ariaLabel="Sign out"
                  className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-[4px] border border-[#DBD8D0] px-2.5 py-1.5 text-xs font-medium text-[#171614] hover:bg-[#F4F3EF] focus-visible:outline-2 focus-visible:outline-[#171614] dark:border-[#2E2C29] dark:text-[#EDEBE6] dark:hover:bg-[#121110] dark:focus-visible:outline-[#EDEBE6]"
                >
                  <LogOut className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                </FormSubmitButton>
              </form>
            </div>
          </div>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col pb-16 lg:pb-0">
        <header className="sticky top-0 z-30 border-b border-[#DBD8D0] bg-[#F4F3EF]/95 dark:border-[#2E2C29] dark:bg-[#121110]/95">
          <div className="mx-auto flex max-w-[1280px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6 lg:px-8">
            <div className="flex min-w-0 items-center gap-2.5">
              <Link
                href="/dashboard"
                aria-label="Dueflow home"
                className="inline-flex shrink-0 items-center text-[#171614] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#171614] lg:hidden dark:text-[#EDEBE6] dark:focus-visible:outline-[#EDEBE6]"
              >
                <Logo variant="mark" size={20} />
              </Link>
              <div className="min-w-0">
                <p className="truncate font-display text-sm font-semibold text-[#171614] dark:text-[#EDEBE6]">
                  {activeOrg.name}
                </p>
                {freshnessLabel ? (
                  <p className="truncate font-mono text-[11px] text-[#66625B] dark:text-[#9C9890]">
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

      {/* Mobile Bottom Navigation Bar (< lg) */}
      <nav
        aria-label="Mobile navigation"
        className="fixed inset-x-0 bottom-0 z-40 flex items-stretch overflow-x-auto border-t border-[#DBD8D0] bg-[#FCFBF8] lg:hidden dark:border-[#2E2C29] dark:bg-[#1A1918]"
      >
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = pathname === item.href || pathname.startsWith(`${item.href}/`);
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-label={item.label}
              className={`flex min-w-[44px] flex-1 flex-col items-center justify-center gap-0.5 px-1 py-2 text-[10px] leading-tight font-medium transition-colors ${
                isActive
                  ? "border-t-2 border-[#171614] text-[#171614] dark:border-[#EDEBE6] dark:text-[#EDEBE6]"
                  : "text-[#66625B] dark:text-[#9C9890]"
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="max-w-full truncate">{item.shortLabel}</span>
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
