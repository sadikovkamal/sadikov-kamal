/**
 * Shared page header for admin surfaces: optional mono eyebrow, a large
 * display-serif title, a muted subtitle and actions on the right. Used
 * as the first child of every admin page.
 */
export function PageHeader({
  title,
  subtitle,
  eyebrow,
  actions,
}: {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  eyebrow?: React.ReactNode;
  actions?: React.ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-4 pb-1">
      <div className="min-w-0 space-y-1.5">
        {eyebrow && (
          <p className="font-mono text-[11px] tracking-[0.14em] text-gold-strong uppercase">{eyebrow}</p>
        )}
        <h1 className="font-display text-[34px] leading-[1.05] tracking-tight sm:text-[40px]">
          {title}
        </h1>
        {subtitle && <p className="text-[15px] text-muted-foreground">{subtitle}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}
