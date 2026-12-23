"use client";

import "katex/dist/katex.min.css";
import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Check, ChevronLeft, ChevronRight, RotateCcw, Search, SlidersHorizontal, Users } from "lucide-react";
import { Difficulty, EmptyState } from "@/components/grafit";
import type { BankRow, BankTopic } from "@/lib/practice/bank";
import { cn } from "@/lib/utils";
import { LoadScreen, StaleBanner, useTgJson } from "../tg-load";
import { Screen, ScreenSkeleton, ScreenTitle } from "../tg-ui";
import { useBack } from "../use-back";

interface BankPage {
  total: number;
  pages: number;
  page: number;
  rows: BankRow[];
  topics: BankTopic[];
}

const STATUSES = [
  { id: "", label: "Hammasi" },
  { id: "new", label: "Yangi" },
  { id: "tried", label: "Xato qilganim" },
  { id: "solved", label: "Yechganim" },
];

const PILL =
  "inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-[13px] font-medium transition-colors";
const pill = (on: boolean) =>
  cn(PILL, on ? "border-transparent bg-ink text-bg" : "border-line bg-s1 text-ink2 hover:border-line2 hover:text-ink");

export default function BankPageRoute() {
  return (
    <Suspense fallback={<ScreenSkeleton />}>
      <Bank />
    </Suspense>
  );
}

/** The public bank: filters live in the URL, so "back" returns to them. */
function Bank() {
  useBack("/tg");
  const sp = useSearchParams();
  const kind = sp.get("kind") === "test" ? "test" : "problem";
  const topic = sp.get("topic") ?? "";
  const level = sp.get("level") ?? "";
  const status = sp.get("status") ?? "";
  const [q, setQ] = useState(sp.get("q") ?? "");
  const [more, setMore] = useState(!!(level || status));
  const { state, reload } = useTgJson<BankPage>(`/api/tg/bank?${sp}`, { keepPrevious: true });

  const set = (patch: Record<string, string>) => {
    const next = new URLSearchParams(sp);
    next.delete("page");
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    window.history.replaceState(null, "", `/tg/p${next.size ? `?${next}` : ""}`);
  };
  useEffect(() => {
    if (q.trim() === (sp.get("q") ?? "")) return;
    const t = setTimeout(() => set({ q: q.trim() }), 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only typing starts a search
  }, [q]);

  if (state.kind !== "ok") return <LoadScreen state={state} reload={reload} />;
  const { rows, total, page, pages, topics } = state.data;
  const filtered = !!(topic || level || status || sp.get("q"));
  const active = Number(!!level) + Number(!!status);

  return (
    <Screen wide className="gap-3.5">
      <ScreenTitle kicker="Mavzu va darajani tanlang">{kind === "test" ? "Testlar" : "Masalalar"}</ScreenTitle>
      <StaleBanner state={state} reload={reload} />

      <div className="seg w-full [&>button]:h-10 [&>button]:flex-1 [&>button]:justify-center" role="tablist" aria-label="Turi">
        {(["problem", "test"] as const).map((k) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={kind === k}
            onClick={() => kind !== k && set({ kind: k === "test" ? k : "", topic: "" })}
          >
            {k === "problem" ? "Masalalar" : "Test savollari"}
          </button>
        ))}
      </div>

      <div className="flex gap-2">
        <label className="relative min-w-0 flex-1">
          <span className="sr-only">Qidirish</span>
          <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-ink3" aria-hidden />
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Matn yoki kod bo'yicha"
            enterKeyHint="search"
            maxLength={100}
            className="inp h-11 pl-10! text-[16px]"
          />
        </label>
        <button
          type="button"
          className={cn("btn relative size-11 p-0!", (more || active > 0) && "border-acc text-acc-ink")}
          aria-expanded={more}
          aria-controls="bank-filters"
          aria-label={`Filtrlar${active ? `, ${active} ta tanlangan` : ""}`}
          onClick={() => setMore((v) => !v)}
        >
          <SlidersHorizontal aria-hidden />
          {active > 0 && (
            <span className="absolute -top-1.5 -right-1.5 flex size-5 items-center justify-center rounded-full bg-acc text-[11px] text-primary-foreground">
              {active}
            </span>
          )}
        </button>
      </div>

      {more && (
        <div id="bank-filters" className="card rise flex flex-col gap-3.5 p-3.5">
          <div className="flex flex-col gap-2" role="group" aria-label="Daraja">
            <span className="cap">Daraja</span>
            <div className="flex flex-wrap gap-2">
              {["", "1", "2", "3", "4", "5"].map((l) => (
                <button key={l} type="button" aria-pressed={level === l} className={cn(pill(level === l), "min-w-10 justify-center")} onClick={() => set({ level: l })}>
                  {l || "Hammasi"}
                </button>
              ))}
            </div>
          </div>
          <div className="flex flex-col gap-2" role="group" aria-label="Holati">
            <span className="cap">Holati</span>
            <div className="flex flex-wrap gap-2">
              {STATUSES.map((s) => (
                <button key={s.id} type="button" aria-pressed={status === s.id} className={pill(status === s.id)} onClick={() => set({ status: s.id })}>
                  {s.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {topics.length > 0 && (
        <div className="-mx-4 flex gap-2 overflow-x-auto px-4 [scrollbar-width:none] md:mx-0 md:flex-wrap md:px-0" role="group" aria-label="Mavzu">
          {[{ code: "", name: "Barcha mavzular", count: 0 }, ...topics].map((t) => (
            <button key={t.code} type="button" aria-pressed={topic === t.code} className={pill(topic === t.code)} onClick={() => set({ topic: t.code })}>
              {t.name}
              {t.count > 0 && <span className="tnum text-[11.5px] opacity-60">{t.count}</span>}
            </button>
          ))}
        </div>
      )}

      {rows.length === 0 ? (
        <EmptyState
          glyph="∅"
          title={filtered ? "Hech narsa topilmadi" : "Tez orada qo'shiladi"}
          className="py-10"
          actions={
            filtered && (
              <button
                type="button"
                className="btn lg"
                onClick={() => {
                  setQ("");
                  set({ topic: "", level: "", status: "", q: "" });
                }}
              >
                Filtrlarni tozalash
              </button>
            )
          }
        >
          {filtered ? "Filtrlarni o'zgartirib ko'ring." : "Ochiq to'plam hozircha bo'sh."}
        </EmptyState>
      ) : (
        <>
          <p className="subtle tnum text-[12.5px]" role="status">
            {total} ta
          </p>
          <ul className={cn("grid gap-2.5 transition-opacity md:grid-cols-2", state.refreshing && "opacity-70")}>
            {rows.map((r) => (
              <li key={r.code} className="min-w-0">
                <Link
                  href={`/tg/${kind === "test" ? "t" : "p"}/${r.code}`}
                  className="card lift flex h-full flex-col gap-2 p-3.5 text-ink no-underline!"
                >
                  <span className="flex items-center gap-2.5">
                    <span className="mono subtle text-[12px]">{r.code}</span>
                    {r.level !== null && r.level > 0 && <Difficulty value={r.level} />}
                    <span className="ml-auto">
                      {r.state === "solved" ? (
                        <span className="chip ok">
                          <Check className="size-3" aria-hidden /> Yechildi
                        </span>
                      ) : (
                        r.state === "tried" && (
                          <span className="chip w">
                            <RotateCcw className="size-3" aria-hidden /> Urinilgan
                          </span>
                        )
                      )}
                    </span>
                  </span>
                  <span
                    className="line-clamp-3 text-[14.5px] leading-relaxed [overflow-wrap:anywhere]"
                    dangerouslySetInnerHTML={{ __html: r.preview }}
                  />
                  <span className="subtle mt-auto flex items-center justify-between gap-2 text-[12px]">
                    <span className="min-w-0 truncate">{r.topic}</span>
                    {r.solvedBy > 0 && (
                      <span className="tnum inline-flex shrink-0 items-center gap-1">
                        <Users className="size-3.5" aria-hidden />
                        {r.solvedBy} yechgan
                      </span>
                    )}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          {pages > 1 && (
            <nav className="flex items-center justify-between gap-3" aria-label="Sahifalar">
              <button type="button" className="btn lg" disabled={page <= 1} onClick={() => set({ page: page > 2 ? String(page - 1) : "" })}>
                <ChevronLeft aria-hidden />
                Oldingi
              </button>
              <span className="mono subtle text-[13px]">
                {page} / {pages}
              </span>
              <button type="button" className="btn lg" disabled={page >= pages} onClick={() => set({ page: String(page + 1) })}>
                Keyingi
                <ChevronRight aria-hidden />
              </button>
            </nav>
          )}
        </>
      )}
    </Screen>
  );
}
