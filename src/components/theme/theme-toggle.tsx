"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { Monitor, Moon, Sun } from "lucide-react";
import { cn } from "@/lib/utils";

type Theme = "light" | "dark" | "system";

const OPTIONS: { value: Theme; label: string; icon: typeof Sun }[] = [
  { value: "light", label: "Yorug' tema", icon: Sun },
  { value: "dark", label: "Qorong'i tema", icon: Moon },
  { value: "system", label: "Tizim temasi", icon: Monitor },
];

function apply(theme: Theme) {
  const dark =
    theme === "dark" ||
    (theme === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("dark", dark);
}

function readTheme(): Theme {
  try {
    const t = localStorage.getItem("theme");
    return t === "light" || t === "dark" ? t : "system";
  } catch {
    return "system";
  }
}

const subscribe = (cb: () => void) => {
  window.addEventListener("storage", cb);
  window.addEventListener("sk-theme", cb);
  return () => {
    window.removeEventListener("storage", cb);
    window.removeEventListener("sk-theme", cb);
  };
};

/** Segmented light / dark / system switch. */
export function ThemeToggle({
  className,
  compact = false,
}: {
  className?: string;
  /** Single cycling button instead of three segments (collapsed sidebar). */
  compact?: boolean;
}) {
  const theme = useSyncExternalStore(subscribe, readTheme, () => "system" as Theme);
  const [mounted, setMounted] = useState(false);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => setMounted(true), []);

  useEffect(() => {
    if (theme !== "system") return;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => apply("system");
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [theme]);

  const set = (t: Theme) => {
    try {
      localStorage.setItem("theme", t);
    } catch {
      /* private mode: still apply for this page */
    }
    apply(t);
    window.dispatchEvent(new Event("sk-theme"));
  };

  if (compact) {
    const i = Math.max(0, OPTIONS.findIndex((o) => o.value === theme));
    const current = OPTIONS[i]!;
    const next = OPTIONS[(i + 1) % OPTIONS.length]!;
    const Current = current.icon;
    return (
      <button
        type="button"
        onClick={() => set(next.value)}
        aria-label={`${current.label}. Almashtirish: ${next.label}`}
        title={current.label}
        className={cn(
          "size-8 inline-flex items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground transition-colors",
          className
        )}
      >
        {mounted && <Current className="size-4" aria-hidden />}
      </button>
    );
  }

  return (
    <div
      role="radiogroup"
      aria-label="Tema"
      className={cn(
        "inline-flex items-center gap-0.5 rounded-lg bg-muted p-0.5 ring-1 ring-border",
        className
      )}
    >
      {OPTIONS.map(({ value, label, icon: Icon }) => {
        const active = mounted && theme === value;
        return (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={active}
            aria-label={label}
            title={label}
            onClick={() => set(value)}
            className={cn(
              "size-7 inline-flex items-center justify-center rounded-md transition-all",
              active
                ? "bg-card text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            <Icon className="size-3.5" aria-hidden />
          </button>
        );
      })}
    </div>
  );
}
