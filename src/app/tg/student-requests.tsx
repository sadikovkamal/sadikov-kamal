"use client";

import { useState } from "react";
import { UserPlus } from "lucide-react";
import { useTelegram } from "./telegram-provider";
import { useTgPost } from "./tg-load";
import { Screen } from "./tg-ui";

export interface StudentRequest {
  id: string;
  teacherName: string;
}

/**
 * Teachers who asked to add this account by Telegram ID. Nothing is
 * shared with them until the student accepts here.
 */
export function StudentRequests({
  requests,
  onDone,
}: {
  requests: StudentRequest[];
  /** Called after every answer: the caller reloads /me. */
  onDone: () => void;
}) {
  const post = useTgPost();
  const { haptic } = useTelegram();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function answer(id: string, accept: boolean) {
    setBusy(id);
    setError(null);
    const res = await post(`/api/tg/requests/${id}`, { accept });
    setBusy(null);
    if (!res.ok && res.status !== 404) {
      haptic("error");
      setError(res.error);
      return;
    }
    haptic(accept ? "success" : "tap");
    onDone();
  }

  return (
    <Screen className="justify-center gap-4 px-5 py-10">
      <span className="chip a size-12 self-center justify-center p-0 [&_svg]:size-5" aria-hidden>
        <UserPlus />
      </span>
      <div className="rise flex flex-col gap-1.5 text-center">
        <h1 className="disp text-[24px] leading-tight text-ink">Guruhga taklif</h1>
        <p className="muted text-[13.5px]">
          Tasdiqlasangiz, o&apos;qituvchi ismingiz va Telegram profilingizni ko&apos;radi,
          kurslar va topshiriqlar shu ilovaga keladi.
        </p>
      </div>
      {error && (
        <p role="alert" className="text-center text-[13px] text-err">
          {error}
        </p>
      )}
      <ul className="flex flex-col gap-2.5">
        {requests.map((r) => (
          <li key={r.id} className="card rise d1 flex flex-col gap-3 p-4">
            <p className="text-[14px] text-ink">
              <span className="font-semibold">{r.teacherName}</span> sizni o&apos;quvchilari
              ro&apos;yxatiga qo&apos;shmoqchi.
            </p>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                className="btn g lg"
                disabled={busy !== null}
                onClick={() => answer(r.id, false)}
              >
                Rad etish
              </button>
              <button
                type="button"
                className="btn p lg"
                disabled={busy !== null}
                onClick={() => answer(r.id, true)}
              >
                {busy === r.id ? "Yuborilmoqda…" : "Tasdiqlash"}
              </button>
            </div>
          </li>
        ))}
      </ul>
    </Screen>
  );
}
