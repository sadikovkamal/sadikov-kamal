"use client";

import { useCallback, useSyncExternalStore } from "react";
import { Moon, Sun } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Grafit theme: "dark" (grafit, default) or "light" (kunduzgi).
 * The class is applied before paint by the inline script in
 * src/app/layout.tsx; this module only reads and flips it.
 */
export type Theme = "dark" | "light";

const EVENT = "grafit-theme";

function read(): Theme {
  return document.documentElement.classList.contains("dark") ? "dark" : "light";
}

function subscribe(cb: () => void) {
  window.addEventListener(EVENT, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(EVENT, cb);
    window.removeEventListener("storage", cb);
  };
}

export function setTheme(t: Theme) {
  const root = document.documentElement;
  root.classList.toggle("dark", t === "dark");
  try {
    localStorage.setItem("theme", t);
  } catch {
    /* private mode */
  }
  window.dispatchEvent(new Event(EVENT));
}

export function toggleTheme() {
  setTheme(read() === "dark" ? "light" : "dark");
}

export function useTheme(): [Theme, (t: Theme) => void] {
  const theme = useSyncExternalStore(subscribe, read, () => "dark" as Theme);
  const set = useCallback((t: Theme) => setTheme(t), []);
  return [theme, set];
}

export function ThemeToggle({
  className,
  size = "sm",
}: {
  className?: string;
  size?: "sm" | "md";
}) {
  const [theme] = useTheme();
  const dark = theme === "dark";
  return (
    <button
      type="button"
      onClick={toggleTheme}
      className={cn("btn g ic", size === "sm" && "sm", className)}
      aria-label={dark ? "Kunduzgi rejimga o'tish" : "Qorong'i rejimga o'tish"}
      title={dark ? "Kunduzgi rejim (⇧⌘L)" : "Qorong'i rejim (⇧⌘L)"}
    >
      {dark ? <Sun aria-hidden /> : <Moon aria-hidden />}
    </button>
  );
}
