"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, CircleAlert, CloudOff, LayoutGrid, LoaderCircle } from "lucide-react";
import { formatClock, formatPoints } from "@/lib/exams/rules";
import { cn } from "@/lib/utils";
import { Choices } from "../../choices";
import { PrimaryAction, useClosingConfirmation, useTelegram } from "../../telegram-provider";
import { invalidateTg, useTgPost } from "../../tg-load";
import { TgMarkdown } from "../../tg-markdown";
import { Screen } from "../../tg-ui";
import { useBack } from "../../use-back";
import { useNow } from "../../use-now";
import { useSwipe } from "../../use-swipe";
import type { Attempt } from "./page";

type Answer = { optionId: string | null; text: string };
const EMPTY: Answer = { optionId: null, text: "" };
const isAnswered = (a: Answer | undefined) => !!a && (!!a.optionId || !!a.text.trim());

/** Typed answers go out after a short pause; failed ones are sent again. */
const TYPE_DELAY_MS = 700;
const RETRY_MS = 4000;

/**
 * An exam in progress: one question at a time, every answer saved on the
 * server as it is given. The clock on screen only mirrors the server's.
 */
export function Runner({ id, a, reload }: { id: string; a: Attempt; reload: () => void }) {
  const questions = a.questions ?? [];
  const post = useTgPost();
  const { haptic, confirm } = useTelegram();
  const [deadline] = useState(() => (a.secondsLeft === null ? null : Date.now() + a.secondsLeft * 1000));
  const now = useNow();
  const left = deadline === null ? null : Math.max(0, (deadline - now) / 1000);
  const [answers, setAnswers] = useState<Record<string, Answer>>(() =>
    Object.fromEntries(
      questions.flatMap((q) =>
        q.answer ? [[q.id, { optionId: q.answer.optionId, text: q.answer.text ?? "" }]] : []
      )
    )
  );
  // Come back to the first question still open.
  const [index, setIndex] = useState(() => Math.max(0, questions.findIndex((q) => !q.answer)));
  const [map, setMap] = useState(false);
  const [unsaved, setUnsaved] = useState(0);
  const [offline, setOffline] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useClosingConfirmation(true);
  useBack(`/tg/o/${a.exam.id}`, deadline === null ? null : "Vaqt to'xtamaydi, javoblar saqlangan. Chiqasizmi?");
  // The next visit must not start from this one's clock and answers.
  useEffect(() => () => invalidateTg("/api/tg/attempts", "/api/tg/exams", "/api/tg/home", "/api/tg/profile"), []);

  // --- saving: a queue of the latest answer per question, sent one by one ---
  const queue = useRef(new Map<string, Answer>());
  const sending = useRef<Promise<boolean> | null>(null);
  const flush = useCallback((): Promise<boolean> => {
    sending.current ??= (async () => {
      const q = queue.current;
      while (q.size) {
        const [questionId, answer] = q.entries().next().value!;
        const res = await post(`/api/tg/attempts/${id}/answer`, { questionId, ...answer });
        if (!res.ok) {
          if (res.status === 409 || res.status === 404) {
            // Handed in meanwhile (time is up, another device): show that.
            q.clear();
            setUnsaved(0);
            reload();
            return false;
          }
          if (res.status !== 400) {
            setOffline(true);
            return false;
          }
          setError(res.error);
        }
        // Changed again while it was on its way: keep the newer one.
        if (q.get(questionId) === answer) q.delete(questionId);
        setUnsaved(q.size);
      }
      setOffline(false);
      return true;
    })().finally(() => {
      sending.current = null;
    });
    return sending.current;
  }, [id, post, reload]);

  useEffect(() => {
    const pending = queue.current;
    const t = setInterval(() => {
      if (pending.size) void flush();
    }, RETRY_MS);
    // Leaving the screen sends what a typing pause still held back.
    return () => {
      clearInterval(t);
      if (pending.size) void flush();
    };
  }, [flush]);

  const typing = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  function answer(questionId: string, next: Answer, wait = false) {
    setError(null);
    setAnswers((all) => ({ ...all, [questionId]: next }));
    queue.current.set(questionId, next);
    setUnsaved(queue.current.size);
    clearTimeout(typing.current);
    if (wait) typing.current = setTimeout(() => void flush(), TYPE_DELAY_MS);
    else void flush();
  }

  // --- handing in ---
  const submitting = useRef(false);
  const submit = useCallback(async () => {
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setError(null);
    clearTimeout(typing.current);
    // One request may already be out with an older answer: go round again.
    let saved = await flush();
    if (saved && queue.current.size) saved = await flush();
    // Answers that could not be sent must not be lost silently.
    const res = saved || !queue.current.size ? await post(`/api/tg/attempts/${id}/submit`, {}) : null;
    submitting.current = false;
    setBusy(false);
    if (res?.ok) {
      haptic("success");
      invalidateTg("/api/tg/exams", "/api/tg/home", "/api/tg/profile");
      return reload();
    }
    haptic("error");
    setError(res ? res.error : "Oxirgi javoblar yuborilmadi. Internetni tekshirib, qayta urinib ko'ring.");
  }, [flush, haptic, id, post, reload]);

  // Time is up: hand in by itself; the server does the same without us.
  const over = left === 0;
  useEffect(() => {
    if (!over) return;
    void submit();
    const t = setInterval(() => void submit(), RETRY_MS);
    return () => clearInterval(t);
  }, [over, submit]);

  const done = questions.filter((q) => isAnswered(answers[q.id])).length;
  async function finish() {
    const blank = questions.length - done;
    const text = blank ? `${blank} ta savol javobsiz qoldi. Baribir topshirasizmi?` : "Ishni topshirasizmi? Keyin javobni o'zgartirib bo'lmaydi.";
    if (await confirm(text)) await submit();
  }

  const go = (i: number) => {
    if (i < 0 || i >= questions.length) return;
    haptic("tap");
    setMap(false);
    setIndex(i);
    window.scrollTo({ top: 0 });
  };
  const swipe = useSwipe(index > 0 ? () => go(index - 1) : null, index < questions.length - 1 ? () => go(index + 1) : null);

  const q = questions[index];
  if (!q) return null;
  const mine = answers[q.id] ?? EMPTY;
  const last = index === questions.length - 1;
  const hurry = left !== null && left <= 60;

  return (
    <>
      <header className="sticky top-0 z-20 border-b border-line bg-bg/95 backdrop-blur-md">
        <div className="mx-auto flex w-full max-w-[560px] flex-col gap-2 px-4 pt-2.5 pb-2.5">
          <div className="flex h-11 items-center gap-2.5">
            <button
              type="button"
              className={cn("btn h-11 px-3!", map && "border-acc text-acc-ink")}
              aria-expanded={map}
              aria-controls="question-map"
              onClick={() => setMap((v) => !v)}
            >
              <LayoutGrid aria-hidden />
              <span className="tnum">
                {index + 1} / {questions.length}
              </span>
            </button>
            <span className="min-w-0 flex-1 text-center text-[12px]" role="status">
              {offline ? (
                <span className="inline-flex items-center gap-1.5 text-warn">
                  <CloudOff className="size-3.5" aria-hidden />
                  Aloqa yo&apos;q, saqlanmoqda…
                </span>
              ) : unsaved ? (
                <span className="subtle inline-flex items-center gap-1.5">
                  <LoaderCircle className="spin size-3.5" aria-hidden />
                  Saqlanmoqda
                </span>
              ) : (
                <span className="subtle tnum">{done} ta javob saqlandi</span>
              )}
            </span>
            {left !== null && (
              <span
                role="timer"
                aria-label={`Qolgan vaqt ${formatClock(left)}`}
                className={cn(
                  "tnum flex h-11 items-center rounded-[10px] px-3 text-[17px] font-semibold",
                  hurry ? "bg-err-soft text-err" : "bg-s2 text-ink"
                )}
              >
                {formatClock(Math.ceil(left))}
              </span>
            )}
          </div>
          <span className="bar h-1!" aria-hidden>
            <i style={{ width: `${(100 * done) / questions.length}%` }} />
          </span>
          {map && (
            <div id="question-map" className="rise flex max-h-[45dvh] flex-col gap-2.5 overflow-y-auto pt-1 pb-1">
              <ol className="grid grid-cols-[repeat(auto-fill,minmax(44px,1fr))] gap-2">
                {questions.map((x, i) => {
                  const on = isAnswered(answers[x.id]);
                  return (
                    <li key={x.id}>
                      <button
                        type="button"
                        onClick={() => go(i)}
                        aria-current={i === index || undefined}
                        aria-label={`${i + 1}-savol, ${on ? "javob berilgan" : "javobsiz"}`}
                        className={cn(
                          "tnum h-11 w-full rounded-[10px] border text-[14px] font-medium",
                          on ? "border-transparent bg-acc-soft text-acc-ink" : "border-line bg-s1 text-ink2",
                          i === index && "outline-2 outline-offset-1 outline-acc-ink"
                        )}
                      >
                        {i + 1}
                      </button>
                    </li>
                  );
                })}
              </ol>
            </div>
          )}
        </div>
      </header>

      <Screen {...swipe}>
        <h1 className="sr-only">{a.exam.title}</h1>
        <section key={q.id} className="rise flex flex-col gap-4" aria-label={`${index + 1}-savol`}>
          <p className="flex items-baseline justify-between gap-2">
            <span className="disp text-[20px] text-ink">{index + 1}-savol</span>
            <span className="subtle tnum text-[13px]">{formatPoints(q.points)} ball</span>
          </p>
          <TgMarkdown source={q.bodyMd} className="read [&>:first-child]:mt-0 [&>:last-child]:mb-0" />
          {q.kind === "closed" ? (
            <Choices
              name={q.id}
              options={q.options}
              value={mine.optionId}
              onPick={(optionId) => {
                haptic("tap");
                answer(q.id, { optionId, text: "" });
              }}
              disabled={busy || over}
              toneOf={(x) => (x === mine.optionId ? "sel" : null)}
            />
          ) : (
            <label className="lbl">
              Javobingiz
              <input
                value={mine.text}
                onChange={(e) => answer(q.id, { optionId: null, text: e.target.value }, true)}
                disabled={busy || over}
                autoComplete="off"
                enterKeyHint="done"
                maxLength={200}
                placeholder={q.numeric ? "Masalan: 12, 0,5 yoki 3/4" : "Javob"}
                className="inp h-12 text-[16px]"
              />
            </label>
          )}
          {q.kind === "closed" && mine.optionId && !over && (
            <button type="button" className="btn g h-11 self-start" disabled={busy} onClick={() => answer(q.id, EMPTY)}>
              Javobni bekor qilish
            </button>
          )}
        </section>

        {over && (
          <p role="status" className="rounded-[12px] bg-warn-soft px-3.5 py-3 text-[14px] text-warn">
            Vaqt tugadi. Ishingiz topshirilmoqda…
          </p>
        )}
        {error && (
          <p role="alert" className="flex items-center gap-2 text-[13px] text-err">
            <CircleAlert className="size-4 shrink-0" aria-hidden />
            {error}
          </p>
        )}

        <nav className="mt-auto grid grid-cols-2 gap-2 pt-2" aria-label="Savollar">
          <button type="button" className="btn lg w-full" disabled={index === 0} onClick={() => go(index - 1)}>
            <ChevronLeft aria-hidden />
            Oldingi
          </button>
          <button type="button" className={cn("btn lg w-full", !last && "p")} disabled={last} onClick={() => go(index + 1)}>
            Keyingi
            <ChevronRight aria-hidden />
          </button>
        </nav>
        {(last || done === questions.length) ? (
          <PrimaryAction label="Topshirish" onClick={() => void finish()} busy={busy} disabled={over} />
        ) : (
          <button type="button" className="btn g h-11 self-center" disabled={busy || over} onClick={() => void finish()}>
            Ishni yakunlash
          </button>
        )}
      </Screen>
    </>
  );
}
