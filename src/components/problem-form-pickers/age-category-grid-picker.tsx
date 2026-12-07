"use client";

import { Check } from "lucide-react";
import { cn } from "@/lib/utils";
import type { AgeCategory } from "@/db/schema";

/**
 * Inline toggle grid for selecting multiple age categories. Each tile is
 * a real toggle button (aria-pressed) with a checkbox mark, the name and
 * its mono code. 44px tall on phones.
 *
 * Why inline (not popover): the set is small (typically ~12) and stable.
 * Showing them up-front avoids an extra click and lets admins scan all
 * options at a glance.
 */
export function AgeCategoryGridPicker({
  labelledBy,
  available,
  value,
  onChange,
}: {
  /** Id of the visible label naming this group. */
  labelledBy?: string;
  available: AgeCategory[];
  value: string[];
  onChange: (v: string[]) => void;
}) {
  // Sort by code so the ladder reads 1-sinf → … → 11-sinf → Talaba.
  const sorted = [...available].sort((a, b) => a.code.localeCompare(b.code));

  function toggle(id: string) {
    if (value.includes(id)) {
      onChange(value.filter((v) => v !== id));
    } else {
      onChange([...value, id]);
    }
  }

  if (sorted.length === 0) {
    return (
      <p className="subtle text-[13px]">
        {"Yosh toifalari hali qo'shilmagan."}
      </p>
    );
  }

  return (
    <div
      role="group"
      aria-labelledby={labelledBy}
      className="grid grid-cols-2 gap-1.5 min-[420px]:grid-cols-3 md:grid-cols-4 2xl:grid-cols-6">
      {sorted.map((c) => {
        const isSelected = value.includes(c.id);
        return (
          <button
            key={c.id}
            type="button"
            onClick={() => toggle(c.id)}
            aria-pressed={isSelected}
            className={cn(
              "flex min-h-11 items-center gap-2 rounded-[8px] border px-2.5 py-1.5 text-left transition-colors md:min-h-10",
              isSelected
                ? "border-acc bg-acc-soft text-acc-ink"
                : "border-line bg-s1 text-ink hover:border-line2 hover:bg-s2"
            )}
          >
            <span
              className={cn(
                "flex size-4 shrink-0 items-center justify-center rounded-[4px] border transition-colors",
                isSelected
                  ? "border-acc bg-acc text-white"
                  : "border-line2 bg-bg"
              )}
              aria-hidden
            >
              {isSelected && <Check className="size-3" strokeWidth={3} />}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13px] font-medium leading-tight">
                {c.name}
              </span>
              <span
                className={cn(
                  "mono block text-[10.5px] leading-tight tnum",
                  isSelected ? "text-acc-ink/70" : "text-ink3"
                )}
              >
                {c.code}
              </span>
            </span>
          </button>
        );
      })}
    </div>
  );
}
