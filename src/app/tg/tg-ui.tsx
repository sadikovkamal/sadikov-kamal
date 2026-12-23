import { cn } from "@/lib/utils";

/* Grafit building blocks shared by the Mini App screens (server-safe, no hooks). */

/**
 * One Mini App screen: a phone-first column, centered (max 560px) on
 * tablet/desktop Telegram; `wide` (lists) uses more of a big window. Fills the provider's flex column so a bottom
 * nav can sit at the end with `mt-auto`.
 */
export function Screen({ className, wide, ...rest }: React.ComponentProps<"main"> & { wide?: boolean }) {
  return (
    <main
      {...rest}
      className={cn(
        "mx-auto flex w-full max-w-[560px] flex-1 flex-col gap-4 px-4 pt-4 pb-6",
        wide && "md:max-w-[960px] md:px-6",
        className
      )}
    />
  );
}

/** Screen title block: optional small kicker line above an Inter Tight heading. */
export function ScreenTitle({
  kicker,
  children,
  aside,
  className,
}: {
  kicker?: React.ReactNode;
  children: React.ReactNode;
  aside?: React.ReactNode;
  className?: string;
}) {
  return (
    <header className={cn("rise flex items-end justify-between gap-3", className)}>
      <div className="min-w-0">
        {kicker && <p className="subtle text-[13px]">{kicker}</p>}
        <h1 className="disp text-[26px] leading-[1.15] text-ink">{children}</h1>
      </div>
      {aside}
    </header>
  );
}

/** Circular progress (course rings). Decorative unless `label` is set. */
export function Ring({
  percent,
  size = 40,
  stroke = 4,
  showValue = false,
  className,
}: {
  percent: number;
  size?: number;
  stroke?: number;
  showValue?: boolean;
  className?: string;
}) {
  const p = Math.max(0, Math.min(100, percent));
  const r = 20 - stroke / 2 - 2;
  const c = 2 * Math.PI * r;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 40"
      className={cn("shrink-0", className)}
      role="img"
      aria-label={`${p}% bajarildi`}
    >
      <circle cx="20" cy="20" r={r} fill="none" strokeWidth={stroke} className="stroke-s3" />
      {p > 0 && (
        <circle
          cx="20"
          cy="20"
          r={r}
          fill="none"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - p / 100)}
          transform="rotate(-90 20 20)"
          className="stroke-acc"
        />
      )}
      {showValue && (
        <text x="20" y="23.2" textAnchor="middle" className="mono fill-ink text-[9px]">
          {p}%
        </text>
      )}
    </svg>
  );
}

/** Linear progress `.bar` with an accessible progressbar role. */
export function Progress({
  percent,
  label,
  className,
}: {
  percent: number;
  label: string;
  className?: string;
}) {
  const p = Math.max(0, Math.min(100, percent));
  return (
    <span
      className={cn("bar", className)}
      role="progressbar"
      aria-valuenow={p}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-label={label}
    >
      <i style={{ width: `${p}%` }} />
    </span>
  );
}

/** Generic list-screen skeleton (title, hero block, rows). */
export function ScreenSkeleton() {
  return (
    <Screen aria-busy="true">
      <span className="sr-only" role="status">
        Yuklanmoqda…
      </span>
      <div className="flex flex-col gap-2" aria-hidden>
        <div className="skel h-3 w-[30%]" />
        <div className="skel h-7 w-[55%]" />
      </div>
      <div className="skel h-[118px] rounded-[12px]" aria-hidden />
      <div className="skel mt-1.5 h-3.5 w-[40%]" aria-hidden />
      {[70, 60, 65].map((w) => (
        <div key={w} className="flex items-center gap-3" aria-hidden>
          <div className="skel size-10 rounded-full" />
          <div className="flex flex-1 flex-col gap-1.5">
            <div className="skel h-3" style={{ width: `${w}%` }} />
            <div className="skel h-2.5" style={{ width: `${w / 2}%` }} />
          </div>
        </div>
      ))}
    </Screen>
  );
}

/** Two-letter initials for `.av`. */
export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? "")).toUpperCase() || "?";
}
