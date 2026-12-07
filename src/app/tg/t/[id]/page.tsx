"use client";

import { use, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronRight, CircleAlert, RotateCcw } from "lucide-react";
import { StatusChip, type Tone } from "@/components/grafit";
import { formatDue } from "@/lib/courses/due";
import { LoadScreen, invalidateTg, useTgJson, useTgPost } from "../../tg-load";
import { TgMarkdown } from "../../tg-markdown";
import { goBack, useBack } from "../../use-back";
import { Screen } from "../../tg-ui";
import { PrimaryAction, useTelegram } from "../../telegram-provider";
import { SubmissionImage } from "../../s/[id]/problem-panel";

interface View {
  submission: {
    id: string;
    status: "submitted" | "graded" | "returned";
    score: number | null;
    comment: string | null;
    attemptNo: number;
    createdAt: string;
    late: boolean;
    maxPoints: number | null;
    pointTitle: string;
    courseTitle: string;
    studentName: string;
    problemBodyMd: string;
    solutions: string[];
    images: string[];
  };
  nextId: string | null;
}

const STATUS: Record<View["submission"]["status"], { tone: Tone; text: string }> = {
  submitted: { tone: "warn", text: "Baholanmagan" },
  graded: { tone: "ok", text: "Baholangan" },
  returned: { tone: "err", text: "Qaytarilgan" },
};

const DETAILS = "group card overflow-hidden";
const SUMMARY =
  "flex min-h-12 cursor-pointer list-none items-center gap-2 px-3.5 text-[14px] font-medium text-ink [&::-webkit-details-marker]:hidden";

/** Grade one solution on the phone: photos, problem, solutions, score + comment. */
export default function TeacherGradePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  useBack("/tg/t");
  const { id } = use(params);
  const sp = use(searchParams);
  const query = new URLSearchParams(
    Object.entries(sp).filter((e): e is [string, string] => typeof e[1] === "string" && e[1] !== "")
  ).toString();
  const { state, reload } = useTgJson<View>(`/api/tg/teacher/submissions/${id}?${query}`);
  if (state.kind !== "ok") return <LoadScreen state={state} reload={reload} skeleton="page" />;
  return <Grade key={id} view={state.data} query={query} />;
}

function Grade({ view, query }: { view: View; query: string }) {
  const router = useRouter();
  const post = useTgPost();
  const { confirm, haptic } = useTelegram();
  const s = view.submission;
  const [score, setScore] = useState(s.score === null ? "" : String(s.score));
  const [comment, setComment] = useState(s.comment ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [needComment, setNeedComment] = useState(false);
  const commentRef = useRef<HTMLTextAreaElement>(null);
  // MainButton's handler can fire twice before `busy` re-renders: guard synchronously.
  const inFlight = useRef(false);
  // replace: Telegram's back button returns to the queue, not through every graded one.
  const next = view.nextId ? `/tg/t/${view.nextId}${query ? `?${query}` : ""}` : null;

  async function send(action: "grade" | "return") {
    if (inFlight.current) return;
    if (action === "return") {
      // The student must learn what to fix: the server refuses an empty reason too.
      if (!comment.trim()) {
        setNeedComment(true);
        setError(null);
        commentRef.current?.focus();
        return haptic("warning");
      }
      inFlight.current = true;
      const ok = await confirm(`Yechim ${s.studentName}ga qaytarilsinmi? U qayta yuborishi kerak bo'ladi.`);
      inFlight.current = false;
      if (!ok) return;
    }
    inFlight.current = true;
    setBusy(true);
    setError(null);
    const res = await post(`/api/tg/teacher/submissions/${s.id}`, { action, score, comment });
    inFlight.current = false;
    setBusy(false);
    if (!res.ok) {
      haptic("error");
      return setError(res.error);
    }
    haptic("success");
    // The queue (and this solution's own view) changed.
    invalidateTg("/api/tg/teacher/submissions");
    if (next) router.replace(next);
    else goBack(router, "/tg/t");
  }

  return (
    <Screen className="gap-3.5">
      <header className="rise flex flex-col gap-1.5">
        <p className="subtle truncate text-[12px]">
          {s.courseTitle} · {s.pointTitle}
        </p>
        <h1 className="disp text-[24px] leading-[1.2] text-ink">{s.studentName}</h1>
        <div className="flex flex-wrap items-center gap-1.5">
          <StatusChip tone={STATUS[s.status].tone}>{STATUS[s.status].text}</StatusChip>
          <span className="chip o">
            <span className="mono">{s.attemptNo}</span>-urinish
          </span>
          <span className="chip o mono">{formatDue(s.createdAt)}</span>
          {s.late && <StatusChip tone="err">Kechikkan</StatusChip>}
        </div>
      </header>

      {s.images.length > 0 && (
        <div className="rise d1 grid grid-cols-3 gap-2 [&>button]:block [&>button]:w-full">
          {s.images.map((imageId, i) => (
            <SubmissionImage
              key={imageId}
              id={imageId}
              alt={`${s.studentName} yechimi, rasm ${i + 1}/${s.images.length}`}
              thumbClass="aspect-[3/4] h-auto w-full"
            />
          ))}
        </div>
      )}

      <details className={DETAILS} open>
        <summary className={SUMMARY}>
          <ChevronRight className="size-4 text-ink3 transition-transform group-open:rotate-90" aria-hidden />
          Masala sharti
        </summary>
        <div className="border-t border-line px-3.5 py-3">
          <TgMarkdown source={s.problemBodyMd} className="read [&>:first-child]:mt-0 [&>:last-child]:mb-0" />
        </div>
      </details>
      {s.solutions.map((sol, i) => (
        <details key={i} className={DETAILS}>
          <summary className={SUMMARY}>
            <ChevronRight className="size-4 text-ink3 transition-transform group-open:rotate-90" aria-hidden />
            Yechim {s.solutions.length > 1 ? i + 1 : ""}
          </summary>
          <div className="border-t border-line px-3.5 py-3">
            <TgMarkdown source={sol} className="read [&>:first-child]:mt-0 [&>:last-child]:mb-0" />
          </div>
        </details>
      ))}

      <form
        className="card flex flex-col gap-3 p-3.5"
        onSubmit={(e) => {
          e.preventDefault();
          if (!score.trim()) return;
          void send("grade");
        }}
      >
        <label className="lbl">
          <span>
            Ball <span className="mono subtle">(0–{s.maxPoints ?? 0})</span>
          </span>
          <input
            className="inp mono h-12 text-[18px]"
            inputMode="decimal"
            autoComplete="off"
            value={score}
            onChange={(e) => setScore(e.target.value)}
            disabled={busy}
            aria-invalid={error ? true : undefined}
          />
        </label>
        <label className="lbl">
          <span>
            Izoh <span className="subtle">(qaytarishda majburiy)</span>
          </span>
          <textarea
            ref={commentRef}
            className={`inp text-[16px] ${needComment && !comment.trim() ? "border-err" : ""}`}
            aria-invalid={needComment && !comment.trim() ? true : undefined}
            rows={3}
            maxLength={2000}
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            disabled={busy}
            placeholder="O'quvchiga izoh"
          />
        </label>
        {needComment && !comment.trim() && (
          <p role="alert" className="shake flex items-center gap-2 text-[13px] text-err">
            <CircleAlert className="size-4 shrink-0" aria-hidden />
            Qaytarish sababini izohda yozing.
          </p>
        )}
        {error && (
          <p role="alert" className="shake flex items-center gap-2 text-[13px] text-err">
            <CircleAlert className="size-4 shrink-0" aria-hidden />
            {error}
          </p>
        )}
        <PrimaryAction label="Baholash" onClick={() => void send("grade")} disabled={!score.trim()} busy={busy} />
        <div className="flex gap-2">
          <button type="button" disabled={busy} onClick={() => void send("return")} className="btn lg flex-1">
            <RotateCcw aria-hidden />
            Qaytarish
          </button>
          {next && (
            <button type="button" disabled={busy} onClick={() => router.replace(next)} className="btn g lg flex-1">
              Keyingisi
              <ChevronRight aria-hidden />
            </button>
          )}
        </div>
        <p className="subtle text-[12px]">Qaytarish — o&apos;quvchi yechimni qayta yuboradi.</p>
      </form>
    </Screen>
  );
}
