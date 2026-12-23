"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { BookOpen, ChevronRight, Ticket } from "lucide-react";
import { EmptyState } from "@/components/grafit";
import { formatPrice } from "@/lib/sales/price";
import { cn } from "@/lib/utils";
import { useTelegram } from "./telegram-provider";
import { LoadScreen, StaleBanner, useTgJson, useTgPost } from "./tg-load";
import { ProgramGroups, type ProgramRef } from "./program-groups";
import { Ring, Screen, ScreenTitle } from "./tg-ui";

interface CourseRow {
  id: string;
  title: string;
  program: ProgramRef | null;
  total: number;
  completed: number;
  percent: number;
}

interface ShopRow {
  id: string;
  title: string;
  outcome: string | null;
  program: ProgramRef | null;
  priceUzs: number;
  problems: number;
  tests: number;
  videos: number;
}

/** "120 masala · 40 test": what a course holds, zeros left out. */
export function contents(c: { problems: number; tests: number; videos: number }): string {
  return (
    [
      [c.problems, "masala"],
      [c.tests, "test"],
      [c.videos, "video"],
    ] as const
  )
    .filter(([n]) => n > 0)
    .map(([n, word]) => `${n} ${word}`)
    .join(" · ");
}

/** My courses, courses on sale, promo code. */
export function CoursesList() {
  const { state, reload } = useTgJson<{ courses: CourseRow[] }>("/api/tg/student/courses");
  const shop = useTgJson<{ courses: ShopRow[] }>("/api/tg/shop");

  if (state.kind !== "ok") return <LoadScreen state={state} reload={reload} />;
  const { courses } = state.data;
  const onSale = shop.state.kind === "ok" ? shop.state.data.courses : [];
  // "Davom etish": the first started-but-unfinished course, else the first unfinished one.
  const current =
    courses.find((c) => c.percent > 0 && c.percent < 100) ?? courses.find((c) => c.percent < 100) ?? null;

  return (
    <Screen className="gap-3.5">
      <ScreenTitle>Kurslar</ScreenTitle>
      <StaleBanner state={state} reload={reload} />

      {current && (
        <Link
          href={`/tg/c/${current.id}`}
          className="rise d2 relative flex flex-col gap-2.5 overflow-hidden rounded-[12px] bg-acc p-4 text-primary-foreground no-underline! transition-colors hover:bg-acc-h"
        >
          <span className="mono relative text-[11px] tracking-[0.08em] opacity-80">
            {current.completed > 0 ? "DAVOM ETISH" : "BOSHLASH"}
          </span>
          <span className="relative text-[17px] font-semibold leading-snug">{current.title}</span>
          <span className="relative text-[13px] opacity-85">
            <span className="mono">
              {current.completed} / {current.total}
            </span>{" "}
            qadam
          </span>
          <span
            className="relative block h-1.5 overflow-hidden rounded-full bg-primary-foreground/25"
            role="progressbar"
            aria-valuenow={current.percent}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Kurs bo'yicha progress"
          >
            <span className="block h-full rounded-full bg-primary-foreground" style={{ width: `${current.percent}%` }} />
          </span>
        </Link>
      )}

      {courses.length > 0 && (
        <>
          <div className="flex items-center justify-between pt-1">
            <h2 className="text-[15px] font-semibold text-ink">Mening kurslarim</h2>
            <Link href="/tg/grades" className="acc -mr-2 inline-flex min-h-11 items-center px-2 text-[13px]">
              Baholarim
            </Link>
          </div>
          <ProgramGroups name="mine" rows={courses} openId={current?.id}>
            {(c) => (
                <Link
                  href={`/tg/c/${c.id}`}
                  className="card lift flex min-h-16 items-center gap-3 p-3 text-ink no-underline!"
                >
                  <Ring percent={c.percent} />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[14px] font-medium">{c.title}</span>
                    <span className="mono subtle block text-[12px]">
                      {c.completed}/{c.total} · {c.percent}%
                    </span>
                  </span>
                  <ChevronRight className="size-4 shrink-0 text-ink3" aria-hidden />
                </Link>
            )}
          </ProgramGroups>
        </>
      )}

      {onSale.length > 0 && (
        <>
          <h2 className="pt-1 text-[15px] font-semibold text-ink">
            {courses.length > 0 ? "Boshqa kurslar" : "Kurslar"}
          </h2>
          <ProgramGroups name="shop" rows={onSale}>
            {(c) => (
                <Link
                  href={`/tg/shop/${c.id}`}
                  className="card lift flex min-h-16 items-center gap-3 p-3 text-ink no-underline!"
                >
                  <span className="chip size-10 shrink-0 justify-center p-0 [&_svg]:size-[18px]" aria-hidden>
                    <BookOpen />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[14px] font-medium">{c.title}</span>
                    <span className="subtle line-clamp-2 text-[12px]">
                      {c.outcome || contents(c) || "Tez orada to'ldiriladi"}
                    </span>
                  </span>
                  <span className="mono shrink-0 text-[13px] font-medium text-ink">
                    {c.priceUzs === 0 ? "Bepul" : formatPrice(c.priceUzs, "UZS")}
                  </span>
                </Link>
            )}
          </ProgramGroups>
        </>
      )}

      {courses.length === 0 && onSale.length === 0 && shop.state.kind === "ok" && (
        <EmptyState icon={<BookOpen />} title="Hozircha kurs yo'q" className="py-8">
          Promokodingiz bo&apos;lsa, pastga yozing.
        </EmptyState>
      )}
      <PromoForm fallbackCourseId={onSale.length === 1 ? onSale[0]!.id : null} />
    </Screen>
  );
}

/** A code typed here opens its course's offer page with the code applied. */
function PromoForm({ fallbackCourseId }: { fallbackCourseId: string | null }) {
  const router = useRouter();
  const post = useTgPost();
  const { haptic } = useTelegram();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!code.trim() || busy) return;
    setBusy(true);
    setMessage(null);
    const res = await post<{ code: string; courseId: string | null; percentOff: number }>("/api/tg/promo", { code });
    setBusy(false);
    if (!res.ok) {
      haptic("error");
      return setMessage({ ok: false, text: res.error });
    }
    haptic("success");
    const courseId = res.data.courseId ?? fallbackCourseId;
    if (courseId) return router.push(`/tg/shop/${courseId}?promo=${encodeURIComponent(res.data.code)}`);
    setMessage({
      ok: true,
      text: `Kod ishlaydi: ${res.data.percentOff}% chegirma. Kursni tanlab, o'sha yerda kodni kiriting.`,
    });
  }

  return (
    <form onSubmit={submit} className="card rise d4 flex flex-col gap-2.5 p-3.5">
      <label htmlFor="promo" className="flex items-center gap-2 text-[14px] font-medium text-ink">
        <Ticket className="size-4 text-ink3" aria-hidden />
        Promokod bormi?
      </label>
      <div className="flex gap-2">
        <input
          id="promo"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          placeholder="Masalan, KUZ2026"
          autoComplete="off"
          autoCapitalize="characters"
          maxLength={30}
          className="inp mono h-11 min-w-0 flex-1 text-[16px] uppercase placeholder:normal-case"
        />
        <button type="submit" disabled={busy || !code.trim()} className="btn h-11">
          {busy ? "…" : "Tekshirish"}
        </button>
      </div>
      {message && (
        <p role={message.ok ? "status" : "alert"} className={cn("text-[13px]", message.ok ? "text-ok" : "text-err")}>
          {message.text}
        </p>
      )}
    </form>
  );
}
