"use client";

import "katex/dist/katex.min.css";
import { useEffect, useState } from "react";
import Link from "next/link";
import {
  Check,
  ChevronRight,
  CircleAlert,
  GraduationCap,
  ListChecks,
  Medal,
  Sigma,
  Trophy,
  UserRoundCheck,
} from "lucide-react";
import { Difficulty } from "@/components/grafit";
import type { ExamCard as Exam } from "@/lib/exams/student";
import { cn } from "@/lib/utils";
import { ExamCard, ExamHero } from "./exam-card";
import { LoadScreen, StaleBanner, useTgJson } from "./tg-load";
import type { StudentRequest } from "./student-requests";
import { Progress, Screen, ScreenTitle } from "./tg-ui";

export interface Me {
  firstName: string;
  /** Set when this account checks someone's problems. */
  mentor: { students: number; waiting: number } | null;
  /** The admin asking to add this account by ID; answered before anything else. */
  requests: StudentRequest[];
  /** Outcome of the invite link the app was opened with, if any. */
  invite?: "ok" | "invalid" | "expired" | "revoked" | "used_up";
  /** Where a course / mentor / exam link leads. */
  startPath: string | null;
}

export interface PracticeStats {
  points: number;
  place: number | null;
  problems: number;
  answered: number;
  tests: number;
  exams: number;
}

interface HomeData {
  exams: Exam[];
  examCount: number;
  today: { code: string; preview: string; level: number | null; solved: boolean } | null;
  stats: PracticeStats;
  counts: { problems: number; tests: number };
}

const INVITE_ERRORS: Record<string, string> = {
  invalid: "Havola noto'g'ri.",
  expired: "Taklif havolasining muddati tugagan.",
  revoked: "Taklif havolasi bekor qilingan.",
  used_up: "Taklif havolasidan foydalanish soni tugagan.",
};
const INVITE_SEEN_KEY = "tg:invite-seen";

/** "You joined" once per session, not on every return to this screen. */
function InviteNote({ invite }: { invite: NonNullable<Me["invite"]> }) {
  const [seen] = useState(() => {
    try {
      return sessionStorage.getItem(INVITE_SEEN_KEY) === "1";
    } catch {
      return false;
    }
  });
  useEffect(() => {
    try {
      sessionStorage.setItem(INVITE_SEEN_KEY, "1");
    } catch {
      // optional
    }
  }, []);
  if (seen) return null;
  const joined = invite === "ok";
  return (
    <p
      role="status"
      className={cn(
        "rise d1 flex items-center gap-2.5 rounded-[10px] px-3 py-2.5 text-[13px]",
        joined ? "bg-ok-soft text-ok" : "bg-err-soft text-err"
      )}
    >
      {joined ? <Check className="size-4 shrink-0" aria-hidden /> : <CircleAlert className="size-4 shrink-0" aria-hidden />}
      {joined ? "Taklif qabul qilindi. Kurslaringiz «Kurslar» bo'limida." : INVITE_ERRORS[invite]}
    </p>
  );
}

/** Where to go, what is on now, what to solve today. */
export function Home({ me }: { me: Me }) {
  const { state, reload } = useTgJson<HomeData>("/api/tg/home");
  const mine = useTgJson<{ courses: { id: string; title: string; total: number; completed: number; percent: number }[] }>(
    "/api/tg/student/courses"
  );
  if (state.kind !== "ok") return <LoadScreen state={state} reload={reload} />;
  const { exams, examCount, today, stats, counts } = state.data;
  const courses = mine.state.kind === "ok" ? mine.state.data.courses : [];
  const course =
    courses.find((c) => c.percent > 0 && c.percent < 100) ?? courses.find((c) => c.percent < 100) ?? null;
  const [hero, ...more] = exams;

  const tiles = [
    { href: "/tg/o", label: "Olimpiadalar", hint: examCount ? `${examCount} ta faol` : "Tez orada", icon: Trophy },
    { href: "/tg/p", label: "Masalalar", hint: counts.problems ? `${counts.problems} ta masala` : "Tez orada", icon: Sigma },
    { href: "/tg/p?kind=test", label: "Testlar", hint: counts.tests ? `${counts.tests} ta savol` : "Tez orada", icon: ListChecks },
    { href: "/tg/courses", label: "Kurslar", hint: courses.length ? `${courses.length} ta kursim` : "Darslar", icon: GraduationCap },
  ];

  return (
    <Screen wide className="gap-4">
      <ScreenTitle
        kicker={`Salom, ${me.firstName}`}
        aside={
          <Link
            href="/tg/ranking"
            aria-label={`Reyting: ${stats.points} ball${stats.place ? `, ${stats.place}-o'rin` : ""}`}
            className="card flex h-11 shrink-0 items-center gap-2 px-3 text-[13.5px] text-ink no-underline!"
          >
            <Medal className="size-4 text-warn" aria-hidden />
            <span className="tnum font-semibold">{stats.points}</span>
            {stats.place && <span className="tnum subtle">#{stats.place}</span>}
          </Link>
        }
      >
        Bugun nima yechamiz?
      </ScreenTitle>
      <StaleBanner state={state} reload={reload} />
      {me.invite && <InviteNote invite={me.invite} />}

      <div className="grid gap-4 md:grid-cols-2 md:items-start">
        <div className="flex min-w-0 flex-col gap-4">
          {hero && <ExamHero key={hero.id} e={hero} />}
          {more.map((e) => (
            <div key={e.id}>
              <ExamCard e={e} />
            </div>
          ))}
          <nav aria-label="Bo'limlar bo'yicha" className="rise d1 grid grid-cols-2 gap-2.5">
            {tiles.map(({ href, label, hint, icon: Icon }) => (
              <Link key={href} href={href} className="card lift flex flex-col gap-2.5 p-3.5 text-ink no-underline!">
                <span className="flex size-10 items-center justify-center rounded-[11px] bg-acc-soft text-acc-ink" aria-hidden>
                  <Icon className="size-5" strokeWidth={1.9} />
                </span>
                <span>
                  <span className="block text-[14.5px] font-semibold">{label}</span>
                  <span className="subtle block text-[12.5px]">{hint}</span>
                </span>
              </Link>
            ))}
          </nav>
        </div>

        <div className="flex min-w-0 flex-col gap-4">
          {today && (
            <Link href={`/tg/p/${today.code}`} className="card lift rise d2 flex flex-col gap-2.5 p-4 text-ink no-underline!">
              <span className="flex items-center justify-between gap-2">
                <span className="cap">Kun masalasi</span>
                {today.solved ? (
                  <span className="chip ok">
                    <Check className="size-3" aria-hidden /> Yechilgan
                  </span>
                ) : (
                  today.level !== null && <Difficulty value={today.level} />
                )}
              </span>
              <span
                className="line-clamp-4 text-[15px] leading-relaxed [overflow-wrap:anywhere]"
                dangerouslySetInnerHTML={{ __html: today.preview }}
              />
              <span className="acc inline-flex items-center gap-1 text-[13.5px] font-medium">
                {today.solved ? "Yana ko'rish" : "Yechish"} <ChevronRight className="size-4" aria-hidden />
              </span>
            </Link>
          )}
          {course && (
            <Link href={`/tg/c/${course.id}`} className="card lift rise d3 flex flex-col gap-2.5 p-4 text-ink no-underline!">
              <span className="cap">{course.completed > 0 ? "Kursni davom ettirish" : "Kursni boshlash"}</span>
              <span className="text-[15px] leading-snug font-semibold">{course.title}</span>
              <span className="flex items-center gap-3">
                <Progress percent={course.percent} label="Kurs bo'yicha progress" className="flex-1" />
                <span className="mono subtle text-[12px]">
                  {course.completed}/{course.total}
                </span>
              </span>
            </Link>
          )}
          {me.mentor && (
            <Link href="/tg/m" className="card lift rise d3 flex min-h-16 items-center gap-3 p-3.5 text-ink no-underline!">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-[11px] bg-acc-soft text-acc-ink" aria-hidden>
                <UserRoundCheck className="size-5" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[14.5px] font-medium">O&apos;quvchilarim</span>
                <span className="subtle block text-[12.5px]">
                  <span className="tnum">{me.mentor.students}</span> o&apos;quvchi ·{" "}
                  {me.mentor.waiting > 0 ? (
                    <>
                      <span className="tnum">{me.mentor.waiting}</span> masala tekshiruvda
                    </>
                  ) : (
                    "tekshiriladigan masala yo'q"
                  )}
                </span>
              </span>
              <ChevronRight className="size-4 shrink-0 text-ink3" aria-hidden />
            </Link>
          )}
        </div>
      </div>
    </Screen>
  );
}
