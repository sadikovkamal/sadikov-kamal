import { cn } from "@/lib/utils";

/**
 * The √sk mark: an ink-blue tile with a gold radical sign whose bar
 * covers an italic "sk" — "under the root". Pure SVG so it stays sharp
 * at any size and needs no image request.
 */
export function LogoMark({
  className,
  title,
}: {
  className?: string;
  /** Accessible name; omit when the mark sits next to visible text. */
  title?: string;
}) {
  return (
    <svg
      viewBox="0 0 48 48"
      className={cn("size-8 shrink-0", className)}
      role={title ? "img" : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
    >
      <rect width="48" height="48" rx="12" fill="#1E3A6E" />
      <path
        d="M7.5 27.5l4-2 5 10.5 7-23.5h17.5"
        stroke="#D9AE5B"
        strokeWidth="2.6"
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <text
        x="32.6"
        y="32.5"
        fill="#FAF7F0"
        fontSize="19"
        fontStyle="italic"
        textAnchor="middle"
        style={{ fontFamily: "var(--font-display), Georgia, serif" }}
      >
        sk
      </text>
    </svg>
  );
}

/** Mark + "Sadikov Kamal" wordmark in the display serif. */
export function Logo({
  className,
  markClassName,
  textClassName,
}: {
  className?: string;
  markClassName?: string;
  textClassName?: string;
}) {
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <LogoMark className={markClassName} />
      <span className={cn("font-display text-xl leading-none tracking-tight", textClassName)}>
        Sadikov Kamal
      </span>
    </span>
  );
}
