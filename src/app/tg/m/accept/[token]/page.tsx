"use client";

import { useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { GraduationCap, Unlink } from "lucide-react";
import { askWriteAccess, useTelegram } from "../../../telegram-provider";
import { invalidateTg, LoadScreen, Message, useTgJson, useTgPost } from "../../../tg-load";
import { useBack } from "../../../use-back";
import { Screen } from "../../../tg-ui";

/** A student's link opened by their teacher: agree to check their problems. */
export default function AcceptMentorPage() {
  const { token } = useParams<{ token: string }>();
  const router = useRouter();
  const post = useTgPost();
  const { haptic, webApp } = useTelegram();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useBack("/tg");
  const url = `/api/tg/mentor/link/${encodeURIComponent(token)}`;
  const { state, reload } = useTgJson<{ courseTitle: string; studentName: string; own: boolean }>(url);

  if (state.kind === "error" && state.status === 404) {
    return (
      <Message icon={<Unlink />} title="Havola ishlamaydi" text={state.message}>
        <button type="button" className="btn lg mt-1 w-full max-w-sm" onClick={() => router.replace("/tg")}>
          Bosh sahifa
        </button>
      </Message>
    );
  }
  if (state.kind !== "ok") return <LoadScreen state={state} reload={reload} />;
  const { courseTitle, studentName, own } = state.data;
  if (own) {
    return (
      <Message
        icon={<GraduationCap />}
        title="Bu — sizning havolangiz"
        text="Uni ustozingizga yuboring: u ochib tasdiqlagach, masalalaringizni tekshira oladi."
      />
    );
  }

  async function accept() {
    setBusy(true);
    setError(null);
    const res = await post<{ studentId: string; courseId: string }>(url, {});
    if (!res.ok) {
      setBusy(false);
      haptic("error");
      return setError(res.error);
    }
    haptic("success");
    askWriteAccess(webApp);
    invalidateTg("/api/tg/me", "/api/tg/mentor");
    router.replace(`/tg/m/${res.data.studentId}/${res.data.courseId}`);
  }

  return (
    <Screen className="justify-center gap-4 px-5 py-10">
      <span className="chip a size-12 self-center justify-center p-0 [&_svg]:size-5" aria-hidden>
        <GraduationCap />
      </span>
      <div className="rise flex flex-col gap-1.5 text-center">
        <h1 className="disp text-[24px] leading-tight text-ink">Ustoz bo&apos;lasizmi?</h1>
        <p className="muted text-[14px]">
          <span className="font-medium text-ink">{studentName}</span> sizdan &ldquo;{courseTitle}&rdquo; kursidagi
          masalalarini tekshirib borishingizni so&apos;rayapti.
        </p>
      </div>
      <ul className="card rise d1 flex flex-col gap-2 p-4 text-[13.5px] text-ink2">
        <li>Masalalarning javobi va yechimi sizga ko&apos;rinadi, o&apos;quvchiga — yo&apos;q.</li>
        <li>O&apos;quvchi daftarini ko&apos;rib, ball va izoh qo&apos;yasiz.</li>
        <li>Testlar avtomatik tekshiriladi, natijasini ko&apos;rasiz.</li>
      </ul>
      {error && (
        <p role="alert" className="text-center text-[13px] text-err">
          {error}
        </p>
      )}
      <button type="button" className="btn p lg w-full" disabled={busy} onClick={() => void accept()}>
        {busy ? "Yuborilmoqda…" : "Roziman"}
      </button>
    </Screen>
  );
}
