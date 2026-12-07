import { cn } from "@/lib/utils";

/**
 * Grafit brand mark: indigo tile with the "proof check" stroke
 * (a √-like tick). Decorative unless `title` is given.
 */
export function BrandMark({
  size = 26,
  className,
  title,
}: {
  size?: number;
  className?: string;
  title?: string;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 26 26"
      className={cn("shrink-0", className)}
      role={title ? "img" : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
    >
      <rect width="26" height="26" rx="7" fill="var(--g-acc)" />
      <path
        d="M5.5 14l2.6-1.3 3.2 6.3L15.6 7h5"
        stroke="#fff"
        strokeWidth="2"
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
