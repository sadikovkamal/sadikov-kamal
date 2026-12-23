"use client";

import { useState } from "react";
import { Trophy } from "lucide-react";
import { EmptyState } from "@/components/grafit";
import type { ExamCard as Exam } from "@/lib/exams/student";
import { ExamCard, ExamHero } from "../exam-card";
import { LoadScreen, StaleBanner, useTgJson } from "../tg-load";
import { Screen, ScreenTitle } from "../tg-ui";
import { useBack } from "../use-back";

const TABS = [
  { id: "live", label: "Faol" },
  { id: "tests", label: "Testlar" },
  { id: "past", label: "O'tganlar" },
] as const;
type Tab = (typeof TABS)[number]["id"];

const EMPTY: Record<Tab, [string, string]> = {
  live: ["Hozircha olimpiada yo'q", "Yangisi e'lon qilinganda shu yerda chiqadi. Shu orada masalalar yechib turing."],
  tests: ["Test hali yo'q", "Vaqtli mashq testlari shu yerda bo'ladi."],
  past: ["O'tgan olimpiadalar yo'q", "Yakunlangan olimpiadalar natija va tahlili bilan shu yerda qoladi."],
};

export default function ExamsPage() {
  useBack("/tg");
  const { state, reload } = useTgJson<{ exams: Exam[] }>("/api/tg/exams");
  const [picked, setPicked] = useState<Tab | null>(null);
  if (state.kind !== "ok") return <LoadScreen state={state} reload={reload} />;
  const lists: Record<Tab, Exam[]> = { live: [], tests: [], past: [] };
  for (const e of state.data.exams) {
    lists[e.phase === "ended" ? "past" : e.kind === "olympiad" ? "live" : "tests"].push(e);
  }
  // Open on something to see: the first tab that isn't empty.
  const tab = picked ?? TABS.find((t) => lists[t.id].length)?.id ?? "live";
  const [first, ...rest] = lists[tab];
  const hero = tab === "live" ? first : undefined;
  const cards = hero ? rest : lists[tab];

  return (
    <Screen wide>
      <ScreenTitle kicker="Bilimingizni sinang">Olimpiada va testlar</ScreenTitle>
      <StaleBanner state={state} reload={reload} />
      <div className="seg w-full [&>button]:h-10 [&>button]:flex-1 [&>button]:justify-center" role="tablist" aria-label="Bo'lim">
        {TABS.map((t) => (
          <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} onClick={() => setPicked(t.id)}>
            {t.label}
            {lists[t.id].length > 0 && <span className="tnum subtle ml-1.5 text-[12px]">{lists[t.id].length}</span>}
          </button>
        ))}
      </div>
      {hero && <ExamHero key={hero.id} e={hero} />}
      {cards.length > 0 && (
        <ul className="grid gap-2.5 md:grid-cols-2">
          {cards.map((e) => (
            <li key={e.id} className="rise">
              <ExamCard e={e} />
            </li>
          ))}
        </ul>
      )}
      {!first && (
        <EmptyState icon={<Trophy />} title={EMPTY[tab][0]} className="py-10">
          {EMPTY[tab][1]}
        </EmptyState>
      )}
    </Screen>
  );
}
