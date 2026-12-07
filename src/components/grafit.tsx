import Link from "next/link";
import { cn } from "@/lib/utils";

/* Small shared Grafit building blocks. Server-safe (no hooks). */

export type Tone = "neutral" | "acc" | "ok" | "warn" | "err" | "info";

const TONE_CHIP: Record<Tone, string> = {
  neutral: "chip",
  acc: "chip a",
  ok: "chip ok",
  warn: "chip w",
  err: "chip e",
  info: "chip i",
};

/** Status = dot + word, never color alone. */
export function StatusChip({
  tone = "neutral",
  children,
  className,
  dot = true,
}: {
  tone?: Tone;
  children: React.ReactNode;
  className?: string;
  dot?: boolean;
}) {
  return (
    <span className={cn(TONE_CHIP[tone], className)}>
      {dot && <span className="dot" aria-hidden />}
      {children}
    </span>
  );
}

/** Mono entity code (P0001204, T0000012…). */
export function Code({
  children,
  href,
  className,
}: {
  children: React.ReactNode;
  href?: string;
  className?: string;
}) {
  const cls = cn("mono acc text-[12.5px] whitespace-nowrap", className);
  return href ? (
    <Link href={href} className={cls}>
      {children}
    </Link>
  ) : (
    <span className={cls}>{children}</span>
  );
}

/** 5-dot difficulty meter ●●●○○ */
export function Difficulty({ value, max = 5 }: { value: number | null | undefined; max?: number }) {
  const v = Math.max(0, Math.min(max, value ?? 0));
  return (
    <span className="inline-flex items-center gap-[3px]" role="img" aria-label={`Qiyinlik ${v}/${max}`}>
      {Array.from({ length: max }, (_, i) => (
        <span
          key={i}
          className={cn("size-1.5 rounded-full", i < v ? "bg-acc-ink" : "bg-line2")}
        />
      ))}
    </span>
  );
}

/** Metric card: cap label, big Inter Tight number, optional delta/footer. */
export function Metric({
  label,
  value,
  foot,
  href,
  className,
}: {
  label: string;
  value: React.ReactNode;
  foot?: React.ReactNode;
  href?: string;
  className?: string;
}) {
  const body = (
    <>
      <p className="cap">{label}</p>
      <p className="disp tnum text-[28px] leading-none text-ink sm:text-[32px]">{value}</p>
      {foot && <div className="subtle text-[12.5px]">{foot}</div>}
    </>
  );
  const cls = cn("card flex flex-col gap-2.5 p-4 sm:p-5", href && "lift no-underline!", className);
  return href ? (
    <Link href={href} className={cls}>
      {body}
    </Link>
  ) : (
    <div className={cls}>{body}</div>
  );
}

/** Centered empty state (first run / nothing found). */
export function EmptyState({
  icon,
  glyph,
  title,
  children,
  actions,
  className,
}: {
  icon?: React.ReactNode;
  /** A math glyph instead of an icon, e.g. "∅". */
  glyph?: string;
  title: React.ReactNode;
  children?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center gap-3 px-6 py-12 text-center",
        className
      )}
    >
      {glyph && <p className="math text-[40px] leading-none text-ink3">{glyph}</p>}
      {icon && (
        <span className="flex size-12 items-center justify-center rounded-[12px] border border-line bg-s2 text-ink3 [&_svg]:size-5">
          {icon}
        </span>
      )}
      <h2 className="disp text-[20px] text-ink">{title}</h2>
      {children && <div className="muted max-w-sm text-[13.5px]">{children}</div>}
      {actions && <div className="mt-1 flex flex-wrap justify-center gap-2">{actions}</div>}
    </div>
  );
}

/** Inline section error / notice row. */
export function Notice({
  tone = "neutral",
  title,
  children,
  action,
  className,
}: {
  tone?: Tone;
  title: React.ReactNode;
  children?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}) {
  const sym = tone === "err" ? "!" : tone === "ok" ? "✓" : tone === "warn" ? "!" : "i";
  return (
    <div
      role={tone === "err" ? "alert" : "status"}
      className={cn(
        "card flex items-center gap-3 p-3.5 sm:p-4",
        tone === "err" && "border-[color-mix(in_oklab,var(--g-err)_35%,transparent)]",
        tone === "warn" && "border-[color-mix(in_oklab,var(--g-warn)_35%,transparent)]",
        className
      )}
    >
      <span className={cn(TONE_CHIP[tone], "w-[22px] justify-center px-0")} aria-hidden>
        {sym}
      </span>
      <div className="min-w-0 flex-1 text-[13.5px]">
        <p className="text-ink">{title}</p>
        {children && <div className="subtle text-[12.5px]">{children}</div>}
      </div>
      {action}
    </div>
  );
}

/** Card with a header row (title + actions) and a body. */
export function Panel({
  title,
  actions,
  children,
  className,
  bodyClassName,
  id,
}: {
  title?: React.ReactNode;
  actions?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  bodyClassName?: string;
  id?: string;
}) {
  return (
    <section id={id} className={cn("card overflow-hidden", className)}>
      {(title || actions) && (
        <div className="flex min-h-12 flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2.5">
          {typeof title === "string" ? (
            <h2 className="text-[15px] font-semibold text-ink">{title}</h2>
          ) : (
            title
          )}
          {actions && <div className="flex flex-wrap items-center gap-1.5">{actions}</div>}
        </div>
      )}
      <div className={cn(bodyClassName)}>{children}</div>
    </section>
  );
}

/** Horizontal scroll wrapper for wide tables on small screens. */
export function TableScroll({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("-mx-px overflow-x-auto overscroll-x-contain", className)}>{children}</div>
  );
}
