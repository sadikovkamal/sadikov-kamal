"use client";

import Link from "next/link";
import { ChevronRight, GraduationCap, LifeBuoy, Medal, UserRoundCheck } from "lucide-react";
import { formatDue } from "@/lib/courses/due";
import { formatPoints, percentOf } from "@/lib/exams/rules";
import type { BankTopic } from "@/lib/practice/bank";
import type { Me, PracticeStats } from "../home";
import { LoadScreen, StaleBanner, useTgJson } from "../tg-load";
import { initials, Progress, Ring, Screen } from "../tg-ui";
import { useBack } from "../use-back";

interface Profile {
  stats: PracticeStats;
  topics: BankTopic[];
  exams: { attemptId: string; title: string; score: number; maxScore: number; at: string }[];
}

export default function ProfilePage() {
  useBack("/tg");
  const { state, reload } = useTgJson<Profile>("/api/tg/profile");
  const me = useTgJson<Me>("/api/tg/me");
  if (state.kind !== "ok") return <LoadScreen state={state} reload={reload} />;
  const { stats, topics, exams } = state.data;
  const who = me.state.kind === "ok" ? me.state.data : null;
  const links = [
    { href: "/tg/ranking", label: "Reyting", icon: Medal, show: true },
    { href: "/tg/grades", label: "Kurs baholarim", icon: GraduationCap, show: true },
    { href: "/tg/m", label: "O'quvchilarim", icon: UserRoundCheck, show: !!who?.mentor },
  ].filter((l) => l.show);

  return (
    <Screen wide>
      <StaleBanner state={state} reload={reload} />
      <header className="rise flex items-center gap-3.5">
        <span className="av size-14! text-[18px]!" aria-hidden>
          {initials(who?.firstName ?? "")}
        </span>
        <div className="min-w-0">
          <h1 className="disp truncate text-[24px] leading-tight text-ink">{who?.firstName ?? "Profil"}</h1>
          <p className="muted text-[13.5px]">
            {stats.place ? (
              <>
                Reytingda <span className="tnum font-medium text-ink">{stats.place}</span>-o&apos;rin
              </>
            ) : (
              "Masala yechib, reytingga kiring"
            )}
          </p>
        </div>
      </header>

      <dl className="rise d1 grid grid-cols-2 gap-2.5 md:grid-cols-4">
        <div className="flex flex-col gap-1 rounded-[14px] bg-acc p-3.5 text-primary-foreground">
          <dt className="text-[12.5px] opacity-85">Reyting balli</dt>
          <dd className="disp tnum text-[28px] leading-none">{stats.points}</dd>
        </div>
        {[
          { label: "Yechilgan masala", value: stats.problems },
          { label: "To'g'ri test", value: `${stats.tests}/${stats.answered}` },
          { label: "Olimpiada va test", value: stats.exams },
        ].map((s) => (
          <div key={s.label} className="card flex flex-col gap-1 rounded-[14px]! p-3.5">
            <dt className="subtle text-[12.5px]">{s.label}</dt>
            <dd className="disp tnum text-[28px] leading-none text-ink">{s.value}</dd>
          </div>
        ))}
      </dl>

      <div className="grid gap-4 md:grid-cols-2 md:items-start">
        {topics.length > 0 && (
          <section className="card rise d2 flex flex-col gap-3.5 p-4" aria-labelledby="by-topic">
            <h2 id="by-topic" className="text-[15px] font-semibold text-ink">
              Mavzular bo&apos;yicha
            </h2>
            <ul className="flex flex-col gap-3">
              {topics.map((t) => (
                <li key={t.code}>
                  <Link href={`/tg/p?topic=${t.code}`} className="flex flex-col gap-1.5 text-ink no-underline!">
                    <span className="flex items-baseline justify-between gap-2 text-[13.5px]">
                      <span className="min-w-0 truncate">{t.name}</span>
                      <span className="mono subtle text-[12px]">
                        {t.solved}/{t.count}
                      </span>
                    </span>
                    <Progress percent={percentOf(t.solved, t.count)} label={t.name} />
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}
        <div className="flex flex-col gap-4">
          {exams.length > 0 && (
            <section className="rise d2 flex flex-col gap-2" aria-labelledby="my-exams">
              <h2 id="my-exams" className="text-[15px] font-semibold text-ink">
                Olimpiada natijalarim
              </h2>
              <ul className="card overflow-hidden">
                {exams.map((e) => (
                  <li key={e.attemptId} className="border-b border-line last:border-b-0">
                    <Link href={`/tg/a/${e.attemptId}`} className="row-h flex min-h-16 items-center gap-3 px-3.5 py-2 text-ink no-underline!">
                      <Ring percent={percentOf(e.score, e.maxScore)} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[14px] font-medium">{e.title}</span>
                        <span className="subtle tnum block text-[12px]">{formatDue(e.at)}</span>
                      </span>
                      <span className="tnum text-[13.5px] font-medium">
                        {formatPoints(e.score)} / {formatPoints(e.maxScore)}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <ul className="card rise d3 overflow-hidden">
            {links.map(({ href, label, icon: Icon }) => (
              <li key={href} className="border-b border-line last:border-b-0">
                <Link href={href} className="row-h flex min-h-14 items-center gap-3 px-3.5 text-ink no-underline!">
                  <Icon className="size-[18px] text-ink3" aria-hidden />
                  <span className="flex-1 text-[14.5px] font-medium">{label}</span>
                  <ChevronRight className="size-4 text-ink3" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
          <p className="subtle flex items-center gap-2 px-1 text-[12.5px]">
            <LifeBuoy className="size-4 shrink-0" aria-hidden />
            Savol bo&apos;lsa, botga /help deb yozing.
          </p>
        </div>
      </div>
    </Screen>
  );
}
