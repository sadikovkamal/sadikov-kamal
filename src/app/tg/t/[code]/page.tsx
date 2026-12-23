"use client";

import { useRef, useState } from "react";
import { useParams } from "next/navigation";
import { Check, CircleAlert, X } from "lucide-react";
import type { getPublicQuestion } from "@/lib/practice/bank";
import { cn } from "@/lib/utils";
import { Choices } from "../../choices";
import { invalidatePractice, ItemHeader, ItemNav } from "../../item-frame";
import { SolutionBox } from "../../solution-box";
import { PrimaryAction, useTelegram } from "../../telegram-provider";
import { LoadScreen, StaleBanner, useTgJson, useTgPost } from "../../tg-load";
import { TgMarkdown } from "../../tg-markdown";
import { Screen } from "../../tg-ui";
import { useBack } from "../../use-back";

type Question = Awaited<ReturnType<typeof getPublicQuestion>> & { link: string | null };

export default function PublicQuestionPage() {
  const { code } = useParams<{ code: string }>();
  useBack("/tg/p?kind=test");
  const { state, reload } = useTgJson<Question>(`/api/tg/bank/${code}`);
  if (state.kind !== "ok") return <LoadScreen state={state} reload={reload} />;
  const q = state.data;
  return (
    <Screen>
      <StaleBanner state={state} reload={reload} />
      <ItemHeader title="Test" code={q.code} level={q.level} topics={q.topics} link={q.link} />
      <TgMarkdown source={q.bodyMd} className="read rise d1 [&>:first-child]:mt-0 [&>:last-child]:mb-0" />
      <Answer key={q.code} q={q} reload={reload} />
      <ItemNav base="t" prev={q.prev} next={q.next} done={!!q.answer} />
    </Screen>
  );
}

function Answer({ q, reload }: { q: Question; reload: () => void }) {
  const post = useTgPost();
  const { haptic } = useTelegram();
  const [optionId, setOptionId] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);
  const done = q.answer;
  const ready = q.kind === "closed" ? !!optionId : !!text.trim();

  async function submit() {
    if (!ready || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    const res = await post<{ isCorrect: boolean }>(`/api/tg/bank/${q.code}`, q.kind === "closed" ? { optionId } : { text });
    inFlight.current = false;
    setBusy(false);
    if (res.ok) {
      haptic(res.data.isCorrect ? "success" : "error");
      invalidatePractice();
      return reload();
    }
    haptic("warning");
    setError(res.error);
    if (res.status === 409) reload();
  }

  return (
    <form
      className="rise d2 flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      {q.kind === "closed" ? (
        <Choices
          options={q.options}
          value={done ? done.optionId : optionId}
          onPick={setOptionId}
          disabled={!!done || busy}
          faded={!!done}
          toneOf={(id) =>
            done
              ? id === done.optionId
                ? done.isCorrect
                  ? "ok"
                  : "err"
                : id === q.solution?.correctOptionId
                  ? "ok"
                  : null
              : id === optionId
                ? "sel"
                : null
          }
        />
      ) : (
        <label className="lbl">
          Javobingiz
          <input
            value={done ? (done.text ?? "") : text}
            onChange={(e) => setText(e.target.value)}
            disabled={!!done || busy}
            autoComplete="off"
            maxLength={200}
            placeholder={q.numeric ? "Masalan: 12, 0,5 yoki 3/4" : "Javob"}
            className={cn("inp h-12 text-[16px] disabled:opacity-100", done && (done.isCorrect ? "border-ok! text-ok" : "border-err! text-err"))}
          />
        </label>
      )}
      {done && (
        <p
          role="status"
          className={cn(
            "flex items-center gap-2.5 rounded-[12px] px-3.5 py-3 text-[14px] font-medium",
            done.isCorrect ? "bg-ok-soft text-ok" : "bg-err-soft text-err"
          )}
        >
          {done.isCorrect ? <Check className="size-4 shrink-0" aria-hidden /> : <X className="size-4 shrink-0" aria-hidden />}
          <span className="flex-1">{done.isCorrect ? "To'g'ri!" : "Noto'g'ri"}</span>
          {done.isCorrect && <span className="tnum">+{Math.max(1, q.level ?? 1)} ball</span>}
        </p>
      )}
      {error && (
        <p role="alert" className="flex items-center gap-2 text-[13px] text-err">
          <CircleAlert className="size-4 shrink-0" aria-hidden />
          {error}
        </p>
      )}
      {q.solution && <SolutionBox solution={q.solution} options={q.options} />}
      {!done && (
        <>
          <p className="subtle text-[12.5px]">Bitta javob beriladi, keyin to&apos;g&apos;ri javob ochiladi.</p>
          <PrimaryAction label="Javob berish" onClick={() => void submit()} disabled={!ready} busy={busy} />
        </>
      )}
    </form>
  );
}
