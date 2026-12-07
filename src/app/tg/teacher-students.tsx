"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronRight, CircleAlert, Search, UserPlus } from "lucide-react";
import { EmptyState } from "@/components/grafit";
import { cn } from "@/lib/utils";
import { useTelegram } from "./telegram-provider";
import { LoadScreen, StaleBanner, useTgJson, useTgPost } from "./tg-load";
import { initials, Screen, ScreenTitle } from "./tg-ui";

interface StudentRow {
  id: string;
  telegramId: number;
  fullName: string;
  tgUsername: string | null;
  botStartedAt: string | null;
  botBlockedAt: string | null;
}

interface RequestRow {
  id: string;
  telegramId: number;
  fullName: string;
}

/** Teacher in the Mini App: the group list + add by Telegram ID. */
export function TeacherStudents() {
  const { haptic } = useTelegram();
  const post = useTgPost();
  const { state, reload } = useTgJson<{ students: StudentRow[]; requests?: RequestRow[] }>("/api/tg/students");
  // Unmarked solutions (the queue's default filter).
  const pending = useTgJson<{ total: number }>("/api/tg/teacher/submissions?");
  const pendingCount = pending.state.kind === "ok" ? pending.state.data.total : null;
  const [added, setAdded] = useState<string | null>(null);
  const [fullName, setFullName] = useState("");
  const [telegramId, setTelegramId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState("");

  if (state.kind !== "ok") return <LoadScreen state={state} reload={reload} />;
  const { students, requests = [] } = state.data;

  async function onAdd(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    setError(null);
    setAdded(null);
    setSaving(true);
    const res = await post("/api/tg/students", { fullName, telegramId });
    setSaving(false);
    if (!res.ok) {
      setError(res.error);
      haptic("error");
      return;
    }
    haptic("success");
    setAdded(`${fullName.trim()}ga so'rov yuborildi — u ilovada tasdiqlagach ro'yxatga qo'shiladi.`);
    setFullName("");
    setTelegramId("");
    void reload();
  }

  const q = search.trim().toLowerCase();
  const shown = q
    ? students.filter(
        (s) =>
          s.fullName.toLowerCase().includes(q) ||
          (s.tgUsername ?? "").toLowerCase().includes(q) ||
          String(s.telegramId).includes(q)
      )
    : students;

  return (
    <Screen className="gap-3.5">
      <ScreenTitle
        aside={<span className="mono subtle pb-1 text-[13px]">{students.length} ta</span>}
      >
        O&apos;quvchilar
      </ScreenTitle>
      <StaleBanner state={state} reload={reload} />

      <Link
        href="/tg/t"
        className="rise d1 card lift flex min-h-16 items-center justify-between gap-3 p-4 text-ink no-underline!"
      >
        <span className="min-w-0">
          <span className="block text-[14px] font-semibold">Topshiriqlar</span>
          <span className="subtle block text-[12.5px]">
            {pendingCount === null
              ? "Yuborilgan yechimlarni baholash"
              : pendingCount > 0
                ? `${pendingCount} ta baholanmagan`
                : "Hammasi baholangan"}
          </span>
        </span>
        <span className={cn("btn sm shrink-0", pendingCount !== 0 && "p")}>
          Baholash
          <ChevronRight aria-hidden />
        </span>
      </Link>

      <form onSubmit={onAdd} className="rise d2 card flex flex-col gap-3 p-4" aria-labelledby="tg-add-student">
        <h2 id="tg-add-student" className="cap">
          O&apos;quvchi qo&apos;shish
        </h2>
        <label className="lbl">
          Ism-familiya
          <input
            placeholder="Masalan, Aziz Rahimov"
            autoComplete="off"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            className="inp h-11 text-[16px]"
          />
        </label>
        <label className="lbl">
          Telegram ID
          <input
            placeholder="123456789"
            inputMode="numeric"
            autoComplete="off"
            value={telegramId}
            onChange={(e) => setTelegramId(e.target.value)}
            aria-invalid={error ? true : undefined}
            className="inp mono h-11 text-[16px]"
          />
        </label>
        {error && (
          <p role="alert" className="shake flex items-center gap-2 text-[13px] text-err">
            <CircleAlert className="size-4 shrink-0" aria-hidden />
            {error}
          </p>
        )}
        {added && (
          <p role="status" className="text-[13px] text-ok">
            {added}
          </p>
        )}
        <button
          type="submit"
          disabled={saving || !fullName.trim() || !telegramId.trim()}
          className="btn lg w-full"
        >
          {saving ? <span className="spin" aria-hidden /> : <UserPlus aria-hidden />}
          {saving ? "Yuborilmoqda…" : "O'quvchi qo'shish"}
        </button>
      </form>

      {requests.length > 0 && (
        <section aria-labelledby="tg-requests" className="flex flex-col gap-2">
          <h2 id="tg-requests" className="cap px-1">
            Tasdiq kutilmoqda · {requests.length}
          </h2>
          <ul className="card overflow-hidden">
            {requests.map((r) => (
              <li
                key={r.id}
                className="flex min-h-[52px] items-center gap-3 border-b border-line px-3 py-2 last:border-b-0"
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[14px] text-ink">{r.fullName}</span>
                  <span className="subtle mono block truncate text-[12px]">{r.telegramId}</span>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {students.length === 0 ? (
        <EmptyState glyph="∅" title="Hali o'quvchi yo'q" className="py-8">
          Yuqoridagi shakl orqali o&apos;quvchini Telegram ID bilan qo&apos;shing.
        </EmptyState>
      ) : (
        <>
          {students.length > 5 && (
            <label className="relative block">
              <span className="sr-only">Qidirish</span>
              <Search
                className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-ink3"
                aria-hidden
              />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Ism bo'yicha qidirish"
                className="inp h-11 pl-10 text-[16px]"
              />
            </label>
          )}
          {shown.length === 0 ? (
            <p className="subtle py-6 text-center text-[13px]">Hech kim topilmadi.</p>
          ) : (
            <ul className="card overflow-hidden">
              {shown.map((s) => (
                <li
                  key={s.id}
                  className="flex min-h-[60px] items-center gap-3 border-b border-line px-3 py-2.5 last:border-b-0"
                >
                  <span className={cn("av size-9 text-[12px]", s.botBlockedAt && "opacity-60")} aria-hidden>
                    {initials(s.fullName)}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14px] text-ink">{s.fullName}</span>
                    <span className="block truncate text-[12px]">
                      {s.botBlockedAt ? (
                        <span className="text-err">Botni bloklagan</span>
                      ) : !s.botStartedAt ? (
                        <span className="text-warn">Botni ochmagan — taklif havolasini yuboring</span>
                      ) : (
                        <span className="subtle mono">{s.tgUsername ? `@${s.tgUsername}` : s.telegramId}</span>
                      )}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </Screen>
  );
}
