"use client";

import { useEffect, useState } from "react";
import { Moon, Sun } from "lucide-react";

export function ThemeToggle() {
  const [isDark, setIsDark] = useState<boolean | null>(null);

  useEffect(() => {
    setIsDark(document.documentElement.classList.contains("dark"));
  }, []);

  function toggleTheme() {
    const nextDark = !document.documentElement.classList.contains("dark");
    document.documentElement.classList.toggle("dark", nextDark);
    try {
      localStorage.setItem("dueflow-theme", nextDark ? "dark" : "light");
    } catch {
      // Ignore storage errors in restricted environments.
    }
    setIsDark(nextDark);
  }

  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={isDark ? "Switch to light theme" : "Switch to dark theme"}
      className="inline-flex items-center gap-1.5 rounded-[4px] border border-[#DDD3BF] bg-[#FFFCF5] px-2.5 py-1.5 text-xs font-medium text-[#1E1A16] transition-colors hover:bg-[#F7F2E7] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#8A5A00] dark:border-[#362F26] dark:bg-[#1E1A15] dark:text-[#F1E9D8] dark:hover:bg-[#14110E] dark:focus-visible:outline-[#E8A317]"
    >
      {isDark ? (
        <Sun className="h-3.5 w-3.5" aria-hidden="true" />
      ) : (
        <Moon className="h-3.5 w-3.5" aria-hidden="true" />
      )}
      <span>{isDark === null ? "Theme" : isDark ? "Paper" : "Carbon"}</span>
    </button>
  );
}
