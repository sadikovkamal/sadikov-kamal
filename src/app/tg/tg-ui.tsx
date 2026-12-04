import { FileText, ListChecks, PlayCircle, Sigma, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

/** Shared Mini App building blocks (server-safe, no hooks). */

export function ProgressRing({
  percent,
  size = 52,
  stroke = 5,
  className,
  label = true,
}: {
  percent: number;
  size?: number;
  stroke?: number;
  className?: string;
  /** Show the number in the middle. */
  label?: boolean;
}) {
  const r = 20 - stroke / 2;
  const c = 2 * Math.PI * r;
  const p = Math.max(0, Math.min(100, percent));
  return (
    <span
      className={cn("relative inline-flex shrink-0 items-center justify-center", className)}
      style={{ width: size, height: size }}
      role="progressbar"
      aria-valuenow={p}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-label="Progress"
    >
      <svg viewBox="0 0 40 40" className="size-full -rotate-90">
        <circle cx="20" cy="20" r={r} fill="none" stroke="var(--muted)" strokeWidth={stroke} />
        <circle
          cx="20"
          cy="20"
          r={r}
          fill="none"
          stroke={p >= 100 ? "var(--success)" : "var(--accent-brand)"}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - p / 100)}
          className="transition-[stroke-dashoffset] duration-700 ease-out"
        />
      </svg>
      {label && (
        <span className="absolute text-[11px] font-semibold tabular-nums">{Math.round(p)}%</span>
      )}
    </span>
  );
}

export function ProgressBar({ percent, className, tone = "brand" }: { percent: number; className?: string; tone?: "brand" | "gold" }) {
  return (
    <span className={cn("block h-1.5 overflow-hidden rounded-full bg-muted", className)} aria-hidden>
      <span
        className={cn("animate-fill block h-full rounded-full", tone === "gold" ? "bg-gold" : "bg-accent-brand")}
        style={{ width: `${Math.max(0, Math.min(100, percent))}%` }}
      />
    </span>
  );
}

const CHIP = {
  neutral: "bg-muted text-muted-foreground",
  brand: "bg-accent-brand-soft text-accent-brand-strong",
  success: "bg-success-soft text-success",
  warning: "bg-warning-soft text-warning",
  danger: "bg-danger-soft text-destructive",
  gold: "bg-gold-soft text-gold-strong",
} as const;

export function Chip({
  tone = "neutral",
  children,
  className,
}: {
  tone?: keyof typeof CHIP;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap",
        CHIP[tone],
        className
      )}
    >
      {children}
    </span>
  );
}

export const STEP_KIND: Record<
  "text" | "video" | "test" | "problem",
  { label: string; icon: LucideIcon; tone: string }
> = {
  text: { label: "Matn", icon: FileText, tone: "bg-accent-brand-soft text-accent-brand" },
  video: { label: "Video", icon: PlayCircle, tone: "bg-danger-soft text-destructive" },
  test: { label: "Test", icon: ListChecks, tone: "bg-gold-soft text-gold-strong" },
  problem: { label: "Masala", icon: Sigma, tone: "bg-success-soft text-success" },
};

export function KindIcon({ kind, className }: { kind: keyof typeof STEP_KIND; className?: string }) {
  const k = STEP_KIND[kind];
  const Icon = k.icon;
  return (
    <span className={cn("inline-flex size-9 shrink-0 items-center justify-center rounded-xl", k.tone, className)}>
      <Icon className="size-[18px]" aria-hidden />
    </span>
  );
}

/** Screen title block: optional small line above, serif title. */
export function ScreenTitle({
  eyebrow,
  title,
  children,
}: {
  eyebrow?: React.ReactNode;
  title: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <header className="animate-rise space-y-1">
      {eyebrow && <p className="text-[13px] text-muted-foreground">{eyebrow}</p>}
      <h1 className="font-display text-[38px] leading-[1.02] tracking-tight">{title}</h1>
      {children}
    </header>
  );
}

/** Base screen container with safe padding and bottom room for MainButton. */
export function Screen({ children, className, ...rest }: React.ComponentProps<"main">) {
  return (
    <main className={cn("mx-auto flex max-w-md flex-col gap-5 px-4 pb-8 pt-5", className)} {...rest}>
      {children}
    </main>
  );
}

const AVATAR_TONES = [
  "bg-accent-brand-soft text-accent-brand",
  "bg-gold-soft text-gold-strong",
  "bg-success-soft text-success",
  "bg-danger-soft text-destructive",
];

/** Initials avatar with a stable tone per name. */
export function Avatar({ name, className }: { name: string; className?: string }) {
  const parts = name.trim().split(/\s+/).slice(0, 2);
  const initials = parts.map((p) => p[0]?.toUpperCase() ?? "").join("") || "?";
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return (
    <span
      aria-hidden
      className={cn(
        "inline-flex size-10 shrink-0 items-center justify-center rounded-full text-[13px] font-semibold",
        AVATAR_TONES[h % AVATAR_TONES.length],
        className
      )}
    >
      {initials}
    </span>
  );
}

/** Field styling shared by Mini App inputs and selects. */
export const tgField =
  "h-12 w-full rounded-xl border border-input bg-card px-3.5 text-[15px] outline-none transition-colors focus:border-accent-brand focus:ring-3 focus:ring-ring/15 disabled:opacity-50";
