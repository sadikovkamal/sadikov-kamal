"use client";

import { useTransition } from "react";
import { useRouter, usePathname, useSearchParams } from "next/navigation";
import { cn } from "@/lib/utils";

/**
 * Yosh toifasi filter on /admin/sources/[code] (board 42): a wrapping row
 * of toggle chips — "Barchasi" plus one per age category. Multi-select;
 * the URL (`?ageCategory=A000006,A000007`) stays the state. An empty
 * selection means every age band counts.
 */
export function SourceAgeCategoryFilter({
  ageCategoriesAvailable,
  selectedAgeCategoryCodes,
}: {
  ageCategoriesAvailable: { id: string; code: string; name: string }[];
  selectedAgeCategoryCodes: string[];
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [pending, startTransition] = useTransition();

  function push(nextCodes: string[]) {
    const next = new URLSearchParams(params.toString());
    if (nextCodes.length === 0) next.delete("ageCategory");
    else next.set("ageCategory", nextCodes.join(","));
    const qs = next.toString();
    startTransition(() => router.push(qs ? `${pathname}?${qs}` : pathname));
  }

  function toggle(code: string) {
    push(
      selectedAgeCategoryCodes.includes(code)
        ? selectedAgeCategoryCodes.filter((c) => c !== code)
        : [...selectedAgeCategoryCodes, code]
    );
  }

  if (ageCategoriesAvailable.length === 0) return null;

  const none = selectedAgeCategoryCodes.length === 0;
  const chip =
    "btn sm max-sm:h-10 border-transparent bg-transparent text-ink2 hover:bg-s2 hover:text-ink";
  const on = "border-line2! bg-s3! text-ink!";

  return (
    <div
      role="group"
      aria-label="Yosh toifasi bo'yicha filtr"
      aria-busy={pending}
      className="flex flex-wrap items-center gap-1.5"
    >
      <span className="mr-1 text-[13px] text-ink3">Yosh toifasi:</span>
      <button type="button" aria-pressed={none} className={cn(chip, none && on)} onClick={() => push([])}>
        Barchasi
      </button>
      {ageCategoriesAvailable.map((a) => {
        const active = selectedAgeCategoryCodes.includes(a.code);
        return (
          <button
            key={a.id}
            type="button"
            aria-pressed={active}
            className={cn(chip, active && on)}
            onClick={() => toggle(a.code)}
          >
            {a.name}
          </button>
        );
      })}
      {pending && <span className="spin ml-1" aria-hidden />}
    </div>
  );
}
