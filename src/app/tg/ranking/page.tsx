"use client";

import Link from "next/link";
import { Medal } from "lucide-react";
import { EmptyState } from "@/components/grafit";
import type { practiceRanking } from "@/lib/practice/bank";
import { RankingList } from "../ranking-list";
import { LoadScreen, StaleBanner, useTgJson } from "../tg-load";
import { Screen, ScreenTitle } from "../tg-ui";
import { useBack } from "../use-back";

export default function RankingPage() {
  useBack("/tg");
  const { state, reload } = useTgJson<Awaited<ReturnType<typeof practiceRanking>>>("/api/tg/ranking");
  if (state.kind !== "ok") return <LoadScreen state={state} reload={reload} />;
  const { rows, total } = state.data;
  return (
    <Screen>
      <ScreenTitle kicker="Masala va testlar bo'yicha">Reyting</ScreenTitle>
      <StaleBanner state={state} reload={reload} />
      <p className="muted text-[13px]">
        Javobini ochmasdan yechilgan har bir masala va to&apos;g&apos;ri test darajasiga qarab 1–5 ball beradi.
        {total > 0 && ` Jami ${total} ishtirokchi.`}
      </p>
      {rows.length === 0 ? (
        <EmptyState
          icon={<Medal />}
          title="Hali hech kim yo'q"
          className="py-10"
          actions={
            <Link href="/tg/p" className="btn p lg">
              Birinchi masalani yechish
            </Link>
          }
        >
          Birinchi bo&apos;lib ball to&apos;plang.
        </EmptyState>
      ) : (
        <RankingList rows={rows.map((r) => ({ ...r, value: String(r.points), hint: `${r.solved} ta yechilgan` }))} />
      )}
    </Screen>
  );
}
