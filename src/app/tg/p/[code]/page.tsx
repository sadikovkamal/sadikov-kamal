"use client";

import { useRef, useState } from "react";
import { useParams } from "next/navigation";
import { Check, CircleAlert, Eye, GraduationCap, X } from "lucide-react";
import type { getPublicProblem } from "@/lib/practice/bank";
import { cn } from "@/lib/utils";
import { invalidatePractice, ItemHeader, ItemNav } from "../../item-frame";
import { PrimaryAction, useTelegram } from "../../telegram-provider";
import { LoadScreen, StaleBanner, useTgJson, useTgPost } from "../../tg-load";
import { TgMarkdown } from "../../tg-markdown";
import { Screen } from "../../tg-ui";
import { useBack } from "../../use-back";

type Problem = Awaited<ReturnType<typeof getPublicProblem>> & { link: string | null };

export default function PublicProblemPage() {
  const { code } = useParams<{ code: string }>();
  useBack("/tg/p");
  const { state, reload } = useTgJson<Problem>(`/api/tg/bank/${code}`);
  if (state.kind !== "ok") return <LoadScreen state={state} reload={reload} />;
  const p = state.data;
  return (
    <Screen>
      <StaleBanner state={state} reload={reload} />
      <ItemHeader title="Masala" code={p.code} level={p.level} topics={p.topics} source={p.source} link={p.link} />
      <div className="card rise d1 p-4">
        <TgMarkdown source={p.bodyMd} className="read [&>:first-child]:mt-0 [&>:last-child]:mb-0" />
      </div>
      {p.original && (
        <details className="card rise d1 px-3.5 py-2.5">
          <summary className="cap cursor-pointer select-none">
            Asl matn{p.original.lang && <span className="mono ml-2 normal-case">{p.original.lang}</span>}
          </summary>
          <TgMarkdown source={p.original.md} className="read mt-2 [&>:first-child]:mt-0" />
        </details>
      )}
      <Work key={p.code} p={p} reload={reload} />
      <ItemNav base="p" prev={p.prev} next={p.next} done={p.solved} />
    </Screen>
  );
}

function Work({ p, reload }: { p: Problem; reload: () => void }) {
  const post = useTgPost();
  const { haptic, confirm } = useTelegram();
  const [answer, setAnswer] = useState("");
  const [busy, setBusy] = useState(false);
  const [wrong, setWrong] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);

  async function act(action: "check" | "solved" | "reveal") {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    setWrong(null);
    const res = await post<{ correct?: boolean }>(`/api/tg/bank/${p.code}`, { action, answer });
    inFlight.current = false;
    setBusy(false);
    if (!res.ok) {
      haptic("warning");
      return setError(res.error);
    }
    invalidatePractice();
    if (action === "check" && !res.data.correct) {
      haptic("error");
      return setWrong(answer);
    }
    haptic(action === "reveal" ? "tap" : "success");
    reload();
  }
  async function reveal() {
    const text = p.numeric && !p.solved
      ? "Javob ochilsa, bu masala reytingga ball bermaydi. Ochilsinmi?"
      : "Avval o'zingiz yechib ko'rdingizmi? Javob ochilsinmi?";
    if (await confirm(text)) await act("reveal");
  }

  const open = p.answerMd || p.solutions.length > 0;
  return (
    <section className="rise d2 flex flex-col gap-3" aria-label="Yechish">
      {p.solved && (
        <p role="status" className="flex items-center gap-2.5 rounded-[12px] bg-ok-soft px-3.5 py-3 text-[14px] font-medium text-ok">
          <Check className="size-4 shrink-0" aria-hidden />
          <span className="flex-1">{p.verified ? "To'g'ri! Masala yechildi" : "Yechilgan deb belgilangan"}</span>
          {p.verified && <span className="tnum">+{Math.max(1, p.level ?? 1)} ball</span>}
        </p>
      )}

      {!p.solved && p.numeric && !p.revealed && (
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (answer.trim()) void act("check");
          }}
        >
          <label className="lbl">
            Javobingiz
            <input
              value={answer}
              onChange={(e) => {
                setAnswer(e.target.value);
                setWrong(null);
              }}
              // Not "decimal": a fraction or a minus must be typeable on iPhones.
              inputMode="text"
              autoComplete="off"
              maxLength={100}
              placeholder="Masalan: 12, 0,5 yoki 3/4"
              className={cn("inp h-12 text-[16px]", wrong !== null && "shake border-err!")}
            />
          </label>
          {wrong !== null && (
            <p role="alert" className="flex items-center gap-2 text-[13.5px] text-err">
              <X className="size-4 shrink-0" aria-hidden />
              <span>
                <span className="mono">{wrong}</span> to&apos;g&apos;ri emas. Yana o&apos;ylab ko&apos;ring.
              </span>
            </p>
          )}
          <PrimaryAction label="Tekshirish" onClick={() => void act("check")} disabled={!answer.trim()} busy={busy} />
        </form>
      )}
      {!p.solved && (!p.numeric || p.revealed) && (
        <>
          <p className="muted text-[13px]">
            {p.revealed ? "Javob ochilgan. Mustaqil yechib chiqqach belgilang." : "Daftaringizda yeching, so'ng belgilang."}
          </p>
          <PrimaryAction label="Yechdim" onClick={() => void act("solved")} busy={busy} />
        </>
      )}
      {error && (
        <p role="alert" className="flex items-center gap-2 text-[13px] text-err">
          <CircleAlert className="size-4 shrink-0" aria-hidden />
          {error}
        </p>
      )}
      {p.tries > 0 && !p.solved && (
        <p className="subtle text-[12.5px]">
          Urinishlar: <span className="tnum">{p.tries}</span>
        </p>
      )}

      {open ? (
        <div className="card flex flex-col gap-3 p-4">
          {p.answerMd && (
            <div className="flex flex-col gap-1">
              <h2 className="cap">Javob</h2>
              <TgMarkdown source={p.answerMd} className="read [&>:first-child]:mt-0 [&>:last-child]:mb-0" />
            </div>
          )}
          {p.solutions.map((s, i) => (
            <div key={i} className="flex flex-col gap-1 border-t border-line pt-3 first:border-t-0 first:pt-0">
              <h2 className="cap">{p.solutions.length > 1 ? `${i + 1}-yechim` : "Yechim"}</h2>
              <TgMarkdown source={s} className="read [&>:first-child]:mt-0 [&>:last-child]:mb-0" />
            </div>
          ))}
        </div>
      ) : p.inCourse ? (
        <p className="subtle flex items-center gap-2 text-[12.5px]">
          <GraduationCap className="size-4 shrink-0" aria-hidden />
          Bu masala kursda ham bor, shuning uchun yechimi bu yerda ko&apos;rsatilmaydi.
        </p>
      ) : (
        p.hasAnswer && !p.revealed && (
          <button type="button" className="btn g h-11 self-center" disabled={busy} onClick={() => void reveal()}>
            <Eye aria-hidden />
            Javobni ko&apos;rish
          </button>
        )
      )}
    </section>
  );
}
