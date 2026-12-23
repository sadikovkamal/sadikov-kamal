"use client";

import { useParams } from "next/navigation";
import { Medal } from "lucide-react";
import { EmptyState } from "@/components/grafit";
import { formatClock, formatPoints } from "@/lib/exams/rules";
import type { examRanking } from "@/lib/exams/student";
import { RankingList } from "../../../ranking-list";
import { LoadScreen, StaleBanner, useTgJson } from "../../../tg-load";
import { Screen, ScreenTitle } from "../../../tg-ui";
import { useBack } from "../../../use-back";

export default function ExamRankingPage() {
  const { id } = useParams<{ id: string }>();
  useBack(`/tg/o/${id}`);
  const { state, reload } = useTgJson<Awaited<ReturnType<typeof examRanking>>>(`/api/tg/exams/${id}/ranking`);
  if (state.kind !== "ok") return <LoadScreen state={state} reload={reload} />;
  const { title, total, rows, phase } = state.data;
  return (
    <Screen>
      <ScreenTitle kicker={title}>Natijalar jadvali</ScreenTitle>
      <StaleBanner state={state} reload={reload} />
      {rows.length === 0 ? (
        <EmptyState icon={<Medal />} title="Hali natija yo'q" className="py-10">
          Birinchi bo&apos;lib qatnashing.
        </EmptyState>
      ) : (
        <>
          <p className="muted text-[13px]">
            <span className="tnum">{total}</span> ishtirokchi
            {phase === "open" && " · o'rinlar hali o'zgarishi mumkin"}
          </p>
          <RankingList
            rows={rows.map((r) => ({ ...r, value: formatPoints(r.score), hint: `vaqt ${formatClock(r.seconds)}` }))}
          />
        </>
      )}
    </Screen>
  );
}
