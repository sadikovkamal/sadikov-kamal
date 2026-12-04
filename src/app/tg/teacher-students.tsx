"use client";

import { useState } from "react";
import Link from "next/link";
import { useTelegram } from "./telegram-provider";
import { ChevronRight, Search, UserPlus } from "lucide-react";
import { LoadScreen, useTgJson } from "./tg-load";
import { Avatar, Chip, Screen, ScreenTitle, tgField } from "./tg-ui";

interface StudentRow {
  id: string;
  telegramId: number;
  fullName: string;
  tgUsername: string | null;
  botStartedAt: string | null;
  botBlockedAt: string | null;
}

/** Teacher in the Mini App: the group list + add by Telegram ID. */
export function TeacherStudents() {
  const { tgFetch } = useTelegram();
  const { state, reload } = useTgJson<{ students: StudentRow[] }>("/api/tg/students");
  const [fullName, setFullName] = useState("");
  const [telegramId, setTelegramId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState("");

  if (state.kind !== "ok") return <LoadScreen state={state} reload={reload} />;
  const { students } = state.data;

  async function onAdd(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      const res = await tgFetch("/api/tg/students", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ fullName, telegramId }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null;
        setError(body?.error ?? "O'quvchini qo'shib bo'lmadi");
        return;
      }
      setFullName("");
      setTelegramId("");
      await reload();
    } catch {
      setError(navigator.onLine ? "O'quvchini qo'shib bo'lmadi" : "Internet aloqasi yo'q");
    } finally {
      setSaving(false);
    }
  }

  const shown = search.trim()
    ? students.filter((s) => s.fullName.toLowerCase().includes(search.trim().toLowerCase()))
    : students;

  return (
    <Screen>
      <ScreenTitle eyebrow="O'qituvchi" title="O'quvchilar">
        <p className="text-sm text-muted-foreground">{students.length} ta o&apos;quvchi guruhda</p>
      </ScreenTitle>

      <Link
        href="/tg/t"
        className="animate-rise relative flex items-center justify-between overflow-hidden rounded-[20px] bg-[#1e3a6e] bg-[radial-gradient(circle_at_100%_0%,rgb(217_174_91/0.45),transparent_55%)] p-5 text-white transition-transform active:scale-[0.99]"
        style={{ "--i": 1 } as React.CSSProperties}
      >
        <span className="relative">
          <span className="block text-sm text-[#c9d4ec]">Yechimlar navbati</span>
          <span className="block font-display text-3xl">Topshiriqlar</span>
        </span>
        <span className="relative inline-flex items-center gap-1 font-medium text-[#d9ae5b]">
          Baholash
          <ChevronRight className="size-4" aria-hidden />
        </span>
      </Link>

      {students.length > 4 && (
        <label className="relative block">
          <span className="sr-only">Ism bo&apos;yicha qidirish</span>
          <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Ism bo'yicha qidirish"
            className={`${tgField} pl-10`}
          />
        </label>
      )}

      {students.length === 0 ? (
        <p className="rounded-2xl bg-muted px-4 py-8 text-center text-sm text-muted-foreground">
          Hali o&apos;quvchi yo&apos;q. Quyida qo&apos;shing yoki taklif havolasini yuboring.
        </p>
      ) : shown.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted-foreground">Hech kim topilmadi.</p>
      ) : (
        <ul className="surface-card divide-y divide-border overflow-hidden">
          {shown.map((s) => (
            <li key={s.id} className="flex items-center gap-3 px-3.5 py-3">
              <Avatar name={s.fullName} />
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{s.fullName}</p>
                <p className="truncate text-xs text-muted-foreground">
                  {s.tgUsername ? `@${s.tgUsername}` : s.telegramId}
                </p>
              </div>
              {s.botBlockedAt ? (
                <Chip tone="danger">bloklagan</Chip>
              ) : (
                !s.botStartedAt && <Chip tone="warning">botni ochmagan</Chip>
              )}
            </li>
          ))}
        </ul>
      )}

      <details className="surface-card group overflow-hidden" open={students.length === 0}>
        <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-3.5 font-medium">
          <span className="inline-flex items-center gap-2">
            <UserPlus className="size-4 text-accent-brand" aria-hidden />
            O&apos;quvchi qo&apos;shish
          </span>
          <ChevronRight className="size-4 text-muted-foreground transition-transform group-open:rotate-90" aria-hidden />
        </summary>
        <form onSubmit={onAdd} className="space-y-2.5 border-t border-border p-4">
          <input
            aria-label="Ism-familiya"
            placeholder="Ism-familiya"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            className={tgField}
          />
          <input
            aria-label="Telegram ID"
            placeholder="Telegram ID"
            inputMode="numeric"
            value={telegramId}
            onChange={(e) => setTelegramId(e.target.value)}
            className={tgField}
          />
          {error && (
            <p role="alert" className="animate-shake rounded-xl bg-danger-soft px-3.5 py-3 text-sm text-destructive">
              {error}
            </p>
          )}
          <button
            type="submit"
            disabled={saving || !fullName.trim() || !telegramId.trim()}
            className="inline-flex h-12 w-full items-center justify-center rounded-xl bg-primary font-semibold text-primary-foreground transition-transform active:scale-[0.98] disabled:opacity-50"
          >
            {saving ? "Qo'shilmoqda…" : "O'quvchi qo'shish"}
          </button>
        </form>
      </details>
    </Screen>
  );
}
