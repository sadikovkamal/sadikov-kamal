"use client";

import { useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { BellRing, Bell, CalendarClock, ChevronRight, CircleAlert, Clock, ListChecks, Medal, Repeat, Share2 } from "lucide-react";
import { formatDue } from "@/lib/courses/due";
import { examPhase, formatDuration, formatPoints } from "@/lib/exams/rules";
import type { getExam } from "@/lib/exams/student";
import { cn } from "@/lib/utils";
import { askWriteAccess, PrimaryAction, shareLink, useTelegram } from "../../telegram-provider";
import { invalidateTg, LoadScreen, StaleBanner, useTgJson, useTgPost } from "../../tg-load";
import { TgMarkdown } from "../../tg-markdown";
import { Ring, Screen } from "../../tg-ui";
import { useBack } from "../../use-back";
import { formatLeft, useNow } from "../../use-now";

type Exam = Awaited<ReturnType<typeof getExam>> & { link: string | null };

const REVIEW = {
  submit: "To'g'ri javoblar ish topshirilgach ochiladi.",
  end: "To'g'ri javoblar olimpiada tugagach ochiladi.",
  never: "To'g'ri javoblar ko'rsatilmaydi.",
} as const;

export default function ExamPage() {
  const { id } = useParams<{ id: string }>();
  useBack("/tg/o");
  const { state, reload } = useTgJson<Exam>(`/api/tg/exams/${id}`);
  if (state.kind !== "ok") return <LoadScreen state={state} reload={reload} />;
  return (
    <Screen className="gap-4">
      <StaleBanner state={state} reload={reload} />
      <ExamView e={state.data} reload={reload} />
    </Screen>
  );
}

function Fact({ icon, label, children }: { icon: React.ReactNode; label: string; children: React.ReactNode }) {
  return (
    <div className="card flex flex-col gap-1.5 p-3">
      <dt className="subtle flex items-center gap-1.5 text-[12px] [&_svg]:size-3.5">
        {icon}
        {label}
      </dt>
      <dd className="text-[14.5px] leading-snug font-semibold text-ink">{children}</dd>
    </div>
  );
}

function ExamView({ e, reload }: { e: Exam; reload: () => void }) {
  const router = useRouter();
  const post = useTgPost();
  const { webApp, haptic, confirm } = useTelegram();
  const now = useNow();
  const phase = examPhase(e, now);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The start time passed while this screen was open.
  const canStart = !!e.runningId || (phase === "open" && e.attemptsLeft !== 0);
  const best = e.attempts.reduce<Exam["attempts"][number] | null>((b, a) => (!b || a.score > b.score ? a : b), null);

  async function start() {
    if (!e.runningId) {
      const text = [
        e.durationMin && `Vaqt: ${formatDuration(e.durationMin)}, boshlangach to'xtamaydi.`,
        e.attemptsLeft === 1 && "Bu yagona urinishingiz.",
        "Boshlaysizmi?",
      ];
      if (!(await confirm(text.filter(Boolean).join(" ")))) return;
    }
    setBusy(true);
    setError(null);
    const res = await post<{ attemptId: string }>(`/api/tg/exams/${e.id}/start`, {});
    if (res.ok) {
      haptic("success");
      invalidateTg("/api/tg/exams", "/api/tg/home", "/api/tg/attempts");
      return router.push(`/tg/a/${res.data.attemptId}`);
    }
    setBusy(false);
    haptic("error");
    setError(res.error);
    if (res.status === 409) reload();
  }

  async function remind() {
    const on = !e.reminded;
    const res = await post(`/api/tg/exams/${e.id}/remind`, { on });
    if (!res.ok) return setError(res.error);
    haptic(on ? "success" : "tap");
    if (on) askWriteAccess(webApp);
    reload();
  }

  const until = phase === "soon" ? e.startsAt : phase === "open" ? e.endsAt : null;
  return (
    <>
      <header className="rise flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <span className={cn("chip", phase === "open" ? "ok" : phase === "soon" && "a")}>
            <span className="dot" aria-hidden />
            {phase === "open" ? "Hozir ochiq" : phase === "soon" ? "Tez orada" : "Yakunlandi"}
          </span>
          {e.link && (
            <button type="button" className="btn g h-11 px-3!" onClick={() => shareLink(webApp, e.link!, e.title)}>
              <Share2 aria-hidden />
              Ulashish
            </button>
          )}
        </div>
        <h1 className="disp text-[27px] leading-[1.15] text-ink">{e.title}</h1>
      </header>

      {until && (
        <div className="rise d1 flex items-center justify-between gap-3 rounded-[14px] bg-acc-soft px-4 py-3">
          <span className="text-[13px] text-ink2">{phase === "soon" ? "Boshlanishiga" : "Tugashiga"}</span>
          <span className="disp tnum text-[22px] text-acc-ink" role="timer">
            {formatLeft(new Date(until).getTime() - now)}
          </span>
        </div>
      )}

      {best && (
        <section className="card rise d1 flex items-center gap-4 p-4" aria-label="Natijam">
          <Ring percent={best.percent} size={64} showValue />
          <div className="min-w-0 flex-1">
            <p className="subtle text-[12.5px]">{e.attempts.length > 1 ? "Eng yaxshi natijam" : "Natijam"}</p>
            <p className="disp tnum text-[22px] text-ink">
              {formatPoints(best.score)} <span className="subtle text-[15px]">/ {formatPoints(best.maxScore)}</span>
            </p>
            {e.passPercent && (
              <p className={cn("text-[12.5px] font-medium", best.percent >= e.passPercent ? "text-ok" : "text-err")}>
                {best.percent >= e.passPercent ? "O'tdingiz" : `O'tish chegarasi ${e.passPercent}%`}
              </p>
            )}
          </div>
        </section>
      )}

      <dl className="rise d2 grid grid-cols-2 gap-2.5">
        <Fact icon={<ListChecks aria-hidden />} label="Savollar">
          <span className="tnum">{e.questions}</span> ta · {formatPoints(e.maxScore)} ball
        </Fact>
        <Fact icon={<Clock aria-hidden />} label="Vaqt">
          {e.durationMin ? formatDuration(e.durationMin) : "Cheklanmagan"}
        </Fact>
        {(e.startsAt || e.endsAt) && (
          <Fact icon={<CalendarClock aria-hidden />} label={e.startsAt ? "Boshlanishi" : "Tugashi"}>
            <span className="tnum">{formatDue((e.startsAt ?? e.endsAt)!)}</span>
          </Fact>
        )}
        <Fact icon={<Repeat aria-hidden />} label="Urinishlar">
          {e.maxAttempts === null ? "Cheklanmagan" : e.attemptsLeft === e.maxAttempts ? `${e.maxAttempts} ta` : `${e.attemptsLeft} ta qoldi`}
        </Fact>
      </dl>

      {e.descriptionMd && (
        <TgMarkdown source={e.descriptionMd} className="read rise d2 [&>:first-child]:mt-0 [&>:last-child]:mb-0" />
      )}

      <section className="rise d3 flex flex-col gap-2 text-[13.5px] text-ink2" aria-labelledby="rules">
        <h2 id="rules" className="cap">
          Qoidalar
        </h2>
        <ul className="flex list-disc flex-col gap-1.5 pl-4.5 marker:text-ink3">
          {e.durationMin && <li>Vaqt boshlaganingizdan yuradi va ilova yopilsa ham to&apos;xtamaydi.</li>}
          {e.startsAt && e.endsAt && <li>{formatDue(e.endsAt)} da hamma uchun yopiladi.</li>}
          <li>Javoblar o&apos;zi saqlanadi; vaqt tugasa, ish o&apos;zi topshiriladi.</li>
          <li>
            {e.wrongPenalty > 0
              ? `Har bir noto'g'ri javob uchun ${formatPoints(e.wrongPenalty)} ball ayriladi. Javobsiz savolga ball ayrilmaydi.`
              : "Noto'g'ri javob uchun ball ayrilmaydi."}
          </li>
          <li>{REVIEW[e.review]}</li>
          {e.showRanking && <li>Ballar teng bo&apos;lsa, tezroq topshirgan yuqorida turadi.</li>}
        </ul>
      </section>

      {(e.showRanking && e.people > 0) || e.attempts.length > 0 ? (
        <ul className="card rise d3 overflow-hidden">
          {e.showRanking && e.people > 0 && (
            <li className="border-b border-line last:border-b-0">
              <Link href={`/tg/o/${e.id}/ranking`} className="row-h flex min-h-14 items-center gap-3 px-3.5 text-ink no-underline!">
                <Medal className="size-[18px] text-warn" aria-hidden />
                <span className="flex-1 text-[14.5px] font-medium">Natijalar jadvali</span>
                <span className="tnum subtle text-[12.5px]">{e.people} ishtirokchi</span>
                <ChevronRight className="size-4 text-ink3" aria-hidden />
              </Link>
            </li>
          )}
          {e.attempts.map((a) => (
            <li key={a.id} className="border-b border-line last:border-b-0">
              <Link href={`/tg/a/${a.id}`} className="row-h flex min-h-14 items-center gap-3 px-3.5 text-ink no-underline!">
                <span className="mono subtle w-[18px] text-center text-[13px]">{a.no}</span>
                <span className="flex-1 text-[14px]">
                  Urinish <span className="subtle tnum text-[12.5px]">· {formatDue(a.submittedAt!)}</span>
                </span>
                <span className="tnum text-[13.5px] font-medium">
                  {formatPoints(a.score)} / {formatPoints(a.maxScore)}
                </span>
                <ChevronRight className="size-4 text-ink3" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      ) : null}

      {error && (
        <p role="alert" className="flex items-center gap-2 text-[13px] text-err">
          <CircleAlert className="size-4 shrink-0" aria-hidden />
          {error}
        </p>
      )}
      {phase === "soon" && (
        <button type="button" className={cn("btn lg w-full", !e.reminded && "p")} aria-pressed={e.reminded} onClick={() => void remind()}>
          {e.reminded ? <BellRing aria-hidden /> : <Bell aria-hidden />}
          {e.reminded ? "Bot eslatadi · bekor qilish" : "Boshlanishidan oldin eslatish"}
        </button>
      )}
      {canStart && (
        <PrimaryAction
          label={e.runningId ? "Davom ettirish" : e.attempts.length ? "Yana urinish" : "Boshlash"}
          onClick={() => void start()}
          busy={busy}
        />
      )}
    </>
  );
}
