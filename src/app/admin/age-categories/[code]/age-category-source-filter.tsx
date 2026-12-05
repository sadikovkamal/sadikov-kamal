"use client";

import { useMemo } from "react";
import { useRouter, usePathname, useSearchParams } from "next/navigation";
import { Library, X } from "lucide-react";
import { FilterPopover, type FilterOption } from "@/app/admin/problems/filters";

/**
 * Manba filter at the top of /admin/age-categories/[code]. Reuses the
 * same popover the problems page uses so picker behaviour (tree,
 * search, cascade expand) is identical — admins don't have to learn a
 * second control.
 *
 * State lives in the URL (`?source=S000001,S000002`). The server
 * re-runs listTopicsForAgeCategory on every navigation, so toggling
 * a source rebuilds the tree below from fresh data.
 */
export function AgeCategorySourceFilter({
  sourcesAvailable,
  selectedSourceCodes,
}: {
  sourcesAvailable: {
    id: string;
    code: string;
    name: string;
    parentId: string | null;
  }[];
  selectedSourceCodes: string[];
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();

  // FilterPopover keys options by `id`. Here we want the id to BE the
  // code so we read/write codes directly from the URL — no extra
  // id↔code map. parentId is also translated to the parent's code so
  // the popover's cascade still walks the right hierarchy.
  const optionsByCode = useMemo<FilterOption[]>(() => {
    const idToCode = new Map(sourcesAvailable.map((s) => [s.id, s.code]));
    return sourcesAvailable.map((s) => ({
      id: s.code,
      code: s.code,
      name: s.name,
      parentId: s.parentId ? idToCode.get(s.parentId) ?? null : null,
    }));
  }, [sourcesAvailable]);

  function push(nextCodes: string[]) {
    const next = new URLSearchParams(params.toString());
    if (nextCodes.length === 0) next.delete("source");
    else next.set("source", nextCodes.join(","));
    const qs = next.toString();
    router.push(qs ? `${pathname}?${qs}` : pathname);
  }

  const nameByCode = useMemo(
    () => new Map(sourcesAvailable.map((s) => [s.code, s.name])),
    [sourcesAvailable]
  );

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <FilterPopover
        label="Manba"
        icon={<Library className="size-3.5" aria-hidden />}
        count={selectedSourceCodes.length}
        options={optionsByCode}
        selected={selectedSourceCodes}
        onChange={push}
      />
      {/* Selected sources as removable chips — visible state without
          opening the popover (and one tap to drop a filter on phones). */}
      {selectedSourceCodes.map((code) => (
        <span key={code} className="chip a h-8 gap-1 pr-1 max-sm:h-10">
          <span className="max-w-[180px] truncate">{nameByCode.get(code) ?? code}</span>
          <button
            type="button"
            onClick={() => push(selectedSourceCodes.filter((c) => c !== code))}
            aria-label={`${nameByCode.get(code) ?? code} filtrini olib tashlash`}
            className="inline-flex size-6 items-center justify-center rounded-[5px] hover:bg-acc-soft max-sm:size-8"
          >
            <X className="size-3.5" aria-hidden />
          </button>
        </span>
      ))}
      {selectedSourceCodes.length > 1 && (
        <button type="button" className="btn sm g max-sm:h-10" onClick={() => push([])}>
          Tozalash
        </button>
      )}
    </div>
  );
}
