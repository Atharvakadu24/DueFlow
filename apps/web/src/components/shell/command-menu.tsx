"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Search, X } from "lucide-react";

interface CommandItem {
  readonly id: string;
  readonly label: string;
  readonly section: string;
  readonly href: string;
}

const COMMAND_ITEMS: readonly CommandItem[] = [
  { id: "runway", label: "Runway Dashboard", section: "Ledger", href: "/dashboard" },
  { id: "chase", label: "Invoice Chase Queue", section: "Ledger", href: "/chase" },
  { id: "money-out", label: "Money Out (Bills & Outflows)", section: "Ledger", href: "/money-out" },
  { id: "reconcile", label: "Bank Reconciliation", section: "Ledger", href: "/reconcile" },
  { id: "scenarios", label: "Scenario Studio (What-If)", section: "Ledger", href: "/scenarios" },
  { id: "credit", label: "Should I Give More Credit?", section: "Ledger", href: "/credit" },
  { id: "customers", label: "Customers", section: "Ledger", href: "/customers" },
  { id: "imports", label: "Import Financial Data", section: "Ledger", href: "/imports" },
  { id: "accuracy", label: "Forecast History & Accuracy", section: "Ledger", href: "/accuracy" },
  { id: "settings", label: "Organisation Settings", section: "Workspace", href: "/settings" },
  {
    id: "new-org",
    label: "Create New Organisation",
    section: "Account",
    href: "/onboarding?new=1",
  },
  { id: "demo", label: "Public Synthetic Demo", section: "Tools", href: "/demo" },
];

export function CommandMenu() {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const router = useRouter();

  const filtered = COMMAND_ITEMS.filter((item) =>
    item.label.toLowerCase().includes(query.trim().toLowerCase()),
  );

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((prev) => !prev);
      } else if (e.key === "Escape") {
        setOpen(false);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    if (open) {
      setQuery("");
      setActiveIndex(0);
      setTimeout(() => inputRef.current?.focus(), 0);
    }
  }, [open]);

  function navigateTo(href: string) {
    setOpen(false);
    router.push(href);
  }

  function handleInputKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (filtered.length === 0) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % filtered.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((prev) => (prev - 1 + filtered.length) % filtered.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      const target = filtered[activeIndex];
      if (target) navigateTo(target.href);
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Open command menu (Ctrl+K)"
        className="inline-flex items-center gap-2 rounded-[4px] border border-[#DBD8D0] bg-[#FCFBF8] px-3 py-1.5 text-xs text-[#66625B] transition-colors hover:bg-[#F4F3EF] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#8A5A00] dark:border-[#2E2C29] dark:bg-[#1A1918] dark:text-[#9C9890] dark:hover:bg-[#121110] dark:focus-visible:outline-[#E8A317]"
      >
        <Search className="h-3.5 w-3.5" aria-hidden="true" />
        <span className="hidden sm:inline">Jump to...</span>
        <kbd className="hidden rounded-[2px] border border-[#DBD8D0] px-1.5 py-0.5 font-mono text-[10px] text-[#66625B] sm:inline dark:border-[#2E2C29] dark:text-[#9C9890]">
          Ctrl+K
        </kbd>
      </button>

      {open ? (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center bg-[#121110]/60 px-4 pt-20"
          role="dialog"
          aria-modal="true"
          aria-label="Command menu"
          onClick={() => setOpen(false)}
        >
          <div
            className="w-full max-w-lg overflow-hidden rounded-[4px] border border-[#DBD8D0] bg-[#FCFBF8] dark:border-[#2E2C29] dark:bg-[#1A1918]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center border-b border-[#DBD8D0] px-3 dark:border-[#2E2C29]">
              <Search className="h-4 w-4 text-[#66625B] dark:text-[#9C9890]" aria-hidden="true" />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setActiveIndex(0);
                }}
                onKeyDown={handleInputKeyDown}
                placeholder="Search pages and actions..."
                aria-label="Search pages and actions"
                className="w-full bg-transparent px-3 py-3 text-sm text-[#171614] placeholder:text-[#66625B] focus:outline-none dark:text-[#EDEBE6] dark:placeholder:text-[#9C9890]"
              />
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close command menu"
                className="rounded-[4px] p-1 text-[#66625B] hover:text-[#171614] dark:text-[#9C9890] dark:hover:text-[#EDEBE6]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <ul
              className="max-h-72 overflow-y-auto divide-y divide-[#DBD8D0]/60 p-1 dark:divide-[#2E2C29]/60"
              role="listbox"
            >
              {filtered.length === 0 ? (
                <li className="px-3 py-6 text-center text-xs text-[#66625B] dark:text-[#9C9890]">
                  No matching commands.
                </li>
              ) : (
                filtered.map((item, idx) => (
                  <li key={item.id} role="option" aria-selected={idx === activeIndex}>
                    <button
                      type="button"
                      onClick={() => navigateTo(item.href)}
                      onMouseEnter={() => setActiveIndex(idx)}
                      className={`flex w-full items-center justify-between px-3 py-2 text-left text-sm transition-colors ${
                        idx === activeIndex
                          ? "border-l-2 border-[#8A5A00] bg-[#F4F3EF] font-medium text-[#171614] dark:border-[#E8A317] dark:bg-[#121110] dark:text-[#EDEBE6]"
                          : "text-[#66625B] hover:bg-[#F4F3EF]/60 dark:text-[#9C9890] dark:hover:bg-[#121110]/60"
                      }`}
                    >
                      <span>{item.label}</span>
                      <span className="font-mono text-[11px] uppercase tracking-wider text-[#66625B] dark:text-[#9C9890]">
                        {item.section}
                      </span>
                    </button>
                  </li>
                ))
              )}
            </ul>
          </div>
        </div>
      ) : null}
    </>
  );
}
