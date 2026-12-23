"use client";

import Link from "next/link";
import { ChevronRight, GraduationCap } from "lucide-react";
import { LoadScreen, Message, StaleBanner, useTgJson } from "../tg-load";
import { useBack } from "../use-back";
import { initials, Screen, ScreenTitle } from "../tg-ui";

interface Mentee {
  studentId: string;
  courseId: string;
  courseTitle: string;
  studentName: string;
  total: number;
  completed: number;
  waiting: number;
}

/** "O'quvchilarim": everyone whose problems this account checks. */
export default function MenteesPage() {
  useBack("/tg");
  const { state, reload } = useTgJson<{ mentees: Mentee[] }>("/api/tg/mentor");
  if (state.kind !== "ok") return <LoadScreen state={state} reload={reload} />;
  const { mentees } = state.data;
  if (mentees.length === 0) {
    return (
      <Message
        icon={<GraduationCap />}
        title="Hali o'quvchi yo'q"
        text="O'quvchi kurs sahifasida «Ustozni belgilash» tugmasini bosib, sizga havola yuborsin."
      />
    );
  }
  return (
    <Screen className="gap-3.5">
      <ScreenTitle>O&apos;quvchilarim</ScreenTitle>
      <StaleBanner state={state} reload={reload} />
      <ul className="flex flex-col gap-2">
        {mentees.map((m) => (
          <li key={`${m.studentId}:${m.courseId}`} className="rise d1">
            <Link
              href={`/tg/m/${m.studentId}/${m.courseId}`}
              className="card lift flex min-h-16 items-center gap-3 p-3 text-ink no-underline!"
            >
              <span className="av" aria-hidden>
                {initials(m.studentName)}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[14px] font-medium">{m.studentName}</span>
                <span className="subtle block truncate text-[12px]">
                  {m.courseTitle} ·{" "}
                  <span className="mono">
                    {m.completed}/{m.total}
                  </span>
                </span>
              </span>
              {m.waiting > 0 && (
                <span className="chip a mono shrink-0" aria-label={`${m.waiting} ta masala tekshiruvda`}>
                  {m.waiting}
                </span>
              )}
              <ChevronRight className="size-4 shrink-0 text-ink3" aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
    </Screen>
  );
}
