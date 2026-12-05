import Link from "next/link";
import { ChevronRight } from "lucide-react";

export interface Crumb {
  label: string;
  href?: string;
}

/**
 * Grafit page header: mono eyebrow (section or breadcrumbs), Inter Tight
 * 32px title, muted subtitle, actions on the right. On phones the
 * actions wrap under the title and the title drops to 26px.
 */
export function PageHeader({
  title,
  subtitle,
  actions,
  eyebrow,
  crumbs,
  meta,
}: {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  actions?: React.ReactNode;
  /** Small mono label above the title, e.g. "Kontent". */
  eyebrow?: string;
  /** Breadcrumbs above the title (replaces eyebrow). */
  crumbs?: Crumb[];
  /** Extra line under the title (chips, codes…). */
  meta?: React.ReactNode;
}) {
  return (
    <header className="rise flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
      <div className="flex min-w-0 flex-col gap-1.5">
        {crumbs && crumbs.length > 0 ? (
          <nav aria-label="Yo'l" className="flex min-w-0 flex-wrap items-center gap-1 text-[12.5px]">
            {crumbs.map((c, i) => (
              <span key={i} className="flex min-w-0 items-center gap-1">
                {i > 0 && <ChevronRight className="size-3.5 shrink-0 text-ink3" aria-hidden />}
                {c.href ? (
                  <Link href={c.href} className="truncate text-ink3 hover:text-ink">
                    {c.label}
                  </Link>
                ) : (
                  <span className="truncate text-ink2">{c.label}</span>
                )}
              </span>
            ))}
          </nav>
        ) : (
          eyebrow && <p className="cap">{eyebrow}</p>
        )}
        <h1 className="disp text-[26px] leading-[1.1] text-ink sm:text-[32px] sm:leading-9">
          {title}
        </h1>
        {subtitle && <p className="muted text-[13.5px] sm:text-sm">{subtitle}</p>}
        {meta && <div className="mt-1 flex flex-wrap items-center gap-1.5">{meta}</div>}
      </div>
      {actions && (
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:shrink-0">
          {actions}
        </div>
      )}
    </header>
  );
}
