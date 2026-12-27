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
  { id: "runway", label: "Runway Dashboard", section: "Workspace", href: "/dashboard" },
  { id: "chase", label: "Invoice Chase Queue", section: "Workspace", href: "/chase" },
  { id: "customers", label: "Customers", section: "Workspace", href: "/customers" },
  { id: "imports", label: "Import Financial Data", section: "Workspace", href: "/imports" },
  { id: "accuracy", label: "Forecast History & Accuracy", section: "Workspace", href: "/accuracy" },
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
        className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-600 transition-colors hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-600 dark:border-slate-700 dark:bg-[#0E1524] dark:text-[#8B98AE] dark:hover:border-slate-500 dark:focus-visible:outline-[#2DD4BF]"
      >
        <Search className="h-3.5 w-3.5" aria-hidden="true" />
        <span className="hidden sm:inline">Jump to...</span>
        <kbd className="hidden rounded border border-slate-200 px-1.5 py-0.5 font-mono text-[10px] text-slate-500 sm:inline dark:border-slate-700 dark:text-[#8B98AE]">
          ⌘K
        </kbd>
      </button>

      {open ? (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center bg-slate-950/50 px-4 pt-20 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-label="Command menu"
          onClick={() => setOpen(false)}
        >
          <div
            className="w-full max-w-lg overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl dark:border-slate-700 dark:bg-[#0E1524]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center border-b border-slate-200 px-3 dark:border-slate-800">
              <Search className="h-4 w-4 text-slate-400" aria-hidden="true" />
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
                className="w-full bg-transparent px-3 py-3 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none dark:text-[#E8EEF7] dark:placeholder:text-[#8B98AE]"
              />
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close command menu"
                className="rounded p-1 text-slate-400 hover:text-slate-700 dark:hover:text-[#E8EEF7]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <ul className="max-h-72 overflow-y-auto p-2" role="listbox">
              {filtered.length === 0 ? (
                <li className="px-3 py-6 text-center text-xs text-slate-500 dark:text-[#8B98AE]">
                  No matching commands.
                </li>
              ) : (
                filtered.map((item, idx) => (
                  <li key={item.id} role="option" aria-selected={idx === activeIndex}>
                    <button
                      type="button"
                      onClick={() => navigateTo(item.href)}
                      onMouseEnter={() => setActiveIndex(idx)}
                      className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm transition-colors ${
                        idx === activeIndex
                          ? "bg-teal-50 text-teal-900 dark:bg-[#2DD4BF]/15 dark:text-[#2DD4BF]"
                          : "text-slate-700 hover:bg-slate-100 dark:text-[#E8EEF7] dark:hover:bg-slate-800/60"
                      }`}
                    >
                      <span>{item.label}</span>
                      <span className="text-xs text-slate-400 dark:text-[#8B98AE]">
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
