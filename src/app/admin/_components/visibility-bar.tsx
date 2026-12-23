import Link from "next/link";
import { Globe, Lock } from "lucide-react";
import { VisibilityAll } from "./visibility";

const TABS = [
  { id: "", label: "Barchasi", icon: null },
  { id: "public", label: "Public", icon: <Globe className="size-3.5" aria-hidden /> },
  { id: "private", label: "Private", icon: <Lock className="size-3.5" aria-hidden /> },
];

/** The bank's two halves: what everyone sees, and what only courses use. */
export function VisibilityBar({
  kind,
  pathname,
  query,
  total,
}: {
  kind: "problem" | "test";
  pathname: string;
  /** Current filters (without the page). */
  query: string;
  total: number;
}) {
  const current = new URLSearchParams(query).get("visibility") ?? "";
  const href = (id: string) => {
    const sp = new URLSearchParams(query);
    sp.delete("page");
    if (id) sp.set("visibility", id);
    else sp.delete("visibility");
    return sp.size ? `${pathname}?${sp}` : pathname;
  };
  return (
    <div className="rise flex flex-wrap items-center justify-between gap-x-4 gap-y-2.5">
      <nav className="seg max-sm:w-full max-sm:[&>a]:h-10 max-sm:[&>a]:flex-1 max-sm:[&>a]:justify-center" aria-label="Kimga ko'rinadi">
        {TABS.map((t) => (
          <Link key={t.id} href={href(t.id)} aria-current={current === t.id ? "page" : undefined} className="gap-1.5">
            {t.icon}
            {t.label}
          </Link>
        ))}
      </nav>
      <VisibilityAll kind={kind} query={query} total={total} noun={kind === "problem" ? "masala" : "test"} />
      <p className="subtle w-full text-[12.5px]">
        Public — Mini App&apos;da hammaga ko&apos;rinadi. Private — faqat kurs va olimpiadalarda ishlatiladi.
      </p>
    </div>
  );
}
