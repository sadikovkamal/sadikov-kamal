import { useId } from "react";
import { cn } from "@/lib/utils";

/**
 * "SK in a ring" drawn on a 1024 grid (shared with src/app/icon.svg and
 * scripts/make-icons.mjs — keep in sync). Colours come from the
 * --g-logo-* tokens, so the mark follows the light / dark theme.
 */
export const LOGO = {
  ring: { cx: 512, cy: 512, r: 344, width: 48 },
  s: "M472 392C452 360 428 352 400 352C360 352 328 372 328 407C328 446 372 466 412 492C455 520 476 546 476 592C476 642 444 672 400 672C364 672 334 655 320 626",
  k: ["M568 343V680", "M699 343L586 500", "M626 484L703 680"],
  stroke: 60,
} as const;

/** Just around the ring (outer edge 144–880). */
const VIEWBOX = "136 136 752 752";

/** Brand mark. Decorative unless `title` is given. */
export function BrandMark({
  size = 26,
  className,
  title,
}: {
  size?: number;
  className?: string;
  title?: string;
}) {
  const gradient = `logo-ring-${useId()}`;
  const { ring } = LOGO;
  return (
    <svg
      width={size}
      height={size}
      viewBox={VIEWBOX}
      className={cn("shrink-0", className)}
      role={title ? "img" : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
    >
      <defs>
        <linearGradient id={gradient} x1="144" y1="144" x2="880" y2="880" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="var(--g-logo-ring-a)" />
          <stop offset="1" stopColor="var(--g-logo-ring-b)" />
        </linearGradient>
      </defs>
      <circle cx={ring.cx} cy={ring.cy} r={ring.r} fill="none" stroke={`url(#${gradient})`} strokeWidth={ring.width} />
      <path d={LOGO.s} fill="none" stroke="var(--g-logo-s)" strokeWidth={LOGO.stroke} strokeLinecap="round" strokeLinejoin="round" />
      <g fill="none" stroke="var(--g-logo-k)" strokeWidth={LOGO.stroke} strokeLinecap="round">
        {LOGO.k.map((d) => (
          <path key={d} d={d} />
        ))}
      </g>
    </svg>
  );
}
