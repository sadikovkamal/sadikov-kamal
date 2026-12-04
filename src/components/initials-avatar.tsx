import { cn } from "@/lib/utils";

const AVATAR_TONES = [
  "bg-accent-brand-soft text-accent-brand",
  "bg-gold-soft text-gold-strong",
  "bg-success-soft text-success",
  "bg-danger-soft text-destructive",
];

/** Initials avatar with a stable tone per name (admin + Mini App). */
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
