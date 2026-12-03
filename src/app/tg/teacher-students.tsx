"use client";

import { useState } from "react";
import Link from "next/link";
import { useTelegram } from "./telegram-provider";
import { LoadScreen, useTgJson } from "./tg-load";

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

  const input = "w-full rounded-lg border bg-card px-3 py-2";
  return (
    <main className="mx-auto max-w-md space-y-5 p-4">
      <div className="flex items-center justify-between">
        <h1 className="text-lg font-semibold">O&apos;quvchilar ({students.length})</h1>
        <Link href="/tg/t" className="text-sm text-accent-brand">
          Topshiriqlar
        </Link>
      </div>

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
        {error && <p className="text-sm text-destructive">{error}</p>}
        <button
          type="submit"
          disabled={saving || !fullName.trim() || !telegramId.trim()}
          className="w-full rounded-lg bg-primary px-4 py-2 text-primary-foreground disabled:opacity-50"
        >
          {saving ? "Qo'shilmoqda…" : "O'quvchi qo'shish"}
        </button>
      </form>

      {students.length === 0 ? (
        <p className="text-center text-sm text-muted-foreground">Hali o&apos;quvchi yo&apos;q.</p>
      ) : (
        <ul className="divide-y rounded-xl bg-card">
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
