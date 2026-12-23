"use client";

import { useState } from "react";
import { CircleAlert, GraduationCap } from "lucide-react";
import { useTelegram } from "../../telegram-provider";
import { useTgPost } from "../../tg-load";

/** Who checks this student's problems; naming them = sending a one-time link. */
export function MentorCard({
  courseId,
  mentorName,
  onChange,
}: {
  courseId: string;
  mentorName: string | null;
  onChange: () => void;
}) {
  const post = useTgPost();
  const { webApp, haptic, confirm } = useTelegram();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** The link, shown to copy by hand if Telegram's share sheet didn't open. */
  const [link, setLink] = useState<string | null>(null);

  async function share() {
    setBusy(true);
    setError(null);
    const res = await post<{ url: string; text: string }>(`/api/tg/student/courses/${courseId}/mentor`, {
      action: "link",
    });
    setBusy(false);
    if (!res.ok) {
      haptic("error");
      return setError(res.error);
    }
    haptic("tap");
    setLink(res.data.url);
    const target = `https://t.me/share/url?url=${encodeURIComponent(res.data.url)}&text=${encodeURIComponent(res.data.text)}`;
    try {
      if (webApp?.openTelegramLink) webApp.openTelegramLink(target);
      else window.open(target, "_blank", "noopener");
    } catch {
      // Old client: the link below can still be copied.
    }
  }

  async function remove() {
    if (!(await confirm(`${mentorName} ustozlikdan olib tashlansinmi? U natijalaringizni ko'rmay qoladi.`))) return;
    setBusy(true);
    setError(null);
    const res = await post(`/api/tg/student/courses/${courseId}/mentor`, { action: "remove" });
    setBusy(false);
    if (!res.ok) setError(res.error);
    else onChange();
  }

  return (
    <section className="card rise d1 flex flex-col gap-2.5 p-3.5" aria-label="Ustoz">
      <div className="flex items-center gap-3">
        <span className={`chip ${mentorName ? "a" : ""} size-9 shrink-0 justify-center p-0 [&_svg]:size-4`} aria-hidden>
          <GraduationCap />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[14px] font-medium text-ink">{mentorName ?? "Ustoz belgilanmagan"}</p>
          <p className="subtle text-[12px]">
            {mentorName ? "Masalalaringizni tekshiradi" : "Masalalarni ustozingiz tekshiradi. Unga havola yuboring."}
          </p>
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn h-11 flex-1" disabled={busy} onClick={() => void share()}>
          {mentorName ? "Almashtirish" : "Ustozni belgilash"}
        </button>
        {mentorName && (
          <button type="button" className="btn g h-11" disabled={busy} onClick={() => void remove()}>
            Olib tashlash
          </button>
        )}
      </div>
      {link && (
        <p className="subtle text-[12px]">
          Havola 7 kun amal qiladi va bir marta ishlaydi:{" "}
          <span className="mono text-ink2 select-all [overflow-wrap:anywhere]">{link}</span>
        </p>
      )}
      {error && (
        <p role="alert" className="flex items-center gap-2 text-[13px] text-err">
          <CircleAlert className="size-4 shrink-0" aria-hidden />
          {error}
        </p>
      )}
    </section>
  );
}
