"use client";

import { useState } from "react";
import Link from "next/link";
import { useTelegram } from "./telegram-provider";
import { LoadScreen, StaleBanner, useTgJson, useTgPost } from "./tg-load";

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
  const { haptic } = useTelegram();
  const post = useTgPost();
  const { state, reload } = useTgJson<{ students: StudentRow[] }>("/api/tg/students");
  // Unmarked solutions (the queue's default filter; the API caps it at 100).
  const pending = useTgJson<{ queue: unknown[] }>("/api/tg/teacher/submissions?");
  const pendingCount = pending.state.kind === "ok" ? pending.state.data.queue.length : null;
  const [added, setAdded] = useState<string | null>(null);
  const [fullName, setFullName] = useState("");
  const [telegramId, setTelegramId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  if (state.kind !== "ok") return <LoadScreen state={state} reload={reload} />;
  const { students } = state.data;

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
    setAdded(`${fullName.trim()} qo'shildi.`);
    setFullName("");
    setTelegramId("");
    void reload();
  }

  const input = "min-h-11 w-full rounded-lg border border-input bg-background px-3 py-2 text-base";
  return (
    <main className="mx-auto w-full max-w-md flex-1 space-y-5 p-4">
      <StaleBanner state={state} reload={reload} />
      <Link
        href="/tg/t"
        className="flex min-h-12 items-center justify-between gap-3 rounded-xl bg-card px-3 py-3 font-medium"
      >
        <span>Topshiriqlar</span>
        {pendingCount === null ? (
          <span className="text-sm font-normal text-muted-foreground">Ochish →</span>
        ) : pendingCount > 0 ? (
          <span className="rounded-full bg-primary px-2.5 py-0.5 text-sm text-primary-foreground">
            {pendingCount >= 100 ? "100+" : pendingCount} ta baholanmagan
          </span>
        ) : (
          <span className="text-sm font-normal text-muted-foreground">Hammasi baholangan</span>
        )}
      </Link>

      <h1 className="text-lg font-semibold">O&apos;quvchilar ({students.length})</h1>

      <form onSubmit={onAdd} className="space-y-2 rounded-xl bg-card p-3">
        <input
          aria-label="Ism-familiya"
          placeholder="Ism-familiya"
          value={fullName}
          onChange={(e) => setFullName(e.target.value)}
          className={input}
        />
        <input
          aria-label="Telegram ID"
          placeholder="Telegram ID"
          inputMode="numeric"
          value={telegramId}
          onChange={(e) => setTelegramId(e.target.value)}
          className={input}
        />
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        {added && (
          <p role="status" className="text-sm text-muted-foreground">
            {added}
          </p>
        )}
        <button
          type="submit"
          disabled={saving || !fullName.trim() || !telegramId.trim()}
          className="min-h-11 w-full rounded-lg bg-primary px-4 py-2 text-primary-foreground disabled:opacity-50"
        >
          {saving ? "Qo'shilmoqda…" : "O'quvchi qo'shish"}
        </button>
      </form>

      {students.length === 0 ? (
        <p className="text-center text-sm text-muted-foreground">Hali o&apos;quvchi yo&apos;q.</p>
      ) : (
        <ul className="divide-y divide-border rounded-xl bg-card">
          {students.map((s) => (
            <li key={s.id} className="px-3 py-2">
              <p className="font-medium">{s.fullName}</p>
              <p className="text-xs text-muted-foreground">
                {s.tgUsername ? `@${s.tgUsername}` : s.telegramId}
                {s.botBlockedAt ? (
                  <span className="text-destructive"> · botni bloklagan</span>
                ) : (
                  !s.botStartedAt && <span> · botni ochmagan, taklif havolasini yuboring</span>
                )}
              </p>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
