"use client";

import { use, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { formatDue } from "@/lib/courses/due";
import { LoadScreen, useTgJson } from "../../tg-load";
import { TgMarkdown } from "../../tg-markdown";
import { useBack } from "../../use-back";
import { haptic, PrimaryAction } from "../../telegram-provider";
import { ChevronDown, ChevronRight, Undo2 } from "lucide-react";
import { Avatar, Chip, Screen, tgField } from "../../tg-ui";
import { SubmissionImage } from "../../s/[id]/problem-panel";
import { useStudentPost } from "../../s/[id]/test-panel";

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

const STATUS = {
  submitted: { label: "Baholanmagan", tone: "warning" },
  graded: { label: "Baholangan", tone: "success" },
  returned: { label: "Qaytarilgan", tone: "danger" },
} as const;

/** Quick score buttons: every point up to 10, otherwise ~6 even steps. */
function quickScores(max: number): number[] {
  if (max <= 0) return [0];
  if (max <= 10) return Array.from({ length: max + 1 }, (_, i) => i);
  const step = Math.ceil(max / 5);
  const out: number[] = [];
  for (let v = 0; v < max; v += step) out.push(v);
  return [...out, max];
}

/** Grade one solution on the phone: photos, problem, solutions, score + comment. */
export default function TeacherGradePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  useBack();
  const { id } = use(params);
  const sp = use(searchParams);
  const query = new URLSearchParams(
    Object.entries(sp).filter((e): e is [string, string] => typeof e[1] === "string" && e[1] !== "")
  ).toString();
  const { state, reload } = useTgJson<View>(`/api/tg/teacher/submissions/${id}?${query}`);
  if (state.kind !== "ok") return <LoadScreen state={state} reload={reload} />;
  return <Grade key={id} view={state.data} query={query} />;
}

function Grade({ view, query }: { view: View; query: string }) {
  const router = useRouter();
  const post = useStudentPost();
  const s = view.submission;
  const [score, setScore] = useState(s.score === null ? "" : String(s.score));
  const [comment, setComment] = useState(s.comment ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // MainButton's handler can fire twice before `busy` re-renders: guard synchronously.
  const inFlight = useRef(false);
  // replace: Telegram's back button returns to the queue, not through every graded one.
  const next = view.nextId ? `/tg/t/${view.nextId}${query ? `?${query}` : ""}` : null;

  async function send(action: "grade" | "return") {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    const err = await post(`/api/tg/teacher/submissions/${s.id}`, { action, score, comment });
    inFlight.current = false;
    setBusy(false);
    if (err) return setError(err);
    if (next) router.replace(next);
    else router.back();
  }

  const st = STATUS[s.status];
  const max = s.maxPoints ?? 0;
  return (
    <Screen>
      <header className="animate-rise flex items-center gap-3">
        <Avatar name={s.studentName} className="size-12 text-sm" />
        <div className="min-w-0 flex-1">
          <h1 className="truncate font-display text-[30px] leading-tight">{s.studentName}</h1>
          <p className="truncate text-xs text-muted-foreground">
            {s.courseTitle} · {s.pointTitle}
          </p>
        </div>
      </header>
      <div className="-mt-2 flex flex-wrap gap-1.5">
        <Chip tone={st.tone}>{st.label}</Chip>
        <Chip>{s.attemptNo}-urinish</Chip>
        <Chip>{formatDue(s.createdAt)}</Chip>
        {s.late && <Chip tone="danger">kechikkan</Chip>}
      </div>

      <div className="grid grid-cols-3 gap-2">
        {s.images.map((imageId) => (
          <SubmissionImage key={imageId} id={imageId} thumbClass="aspect-square w-full" />
        ))}
      </div>

      <details className="surface-card group p-4" open>
        <summary className="flex cursor-pointer list-none items-center justify-between font-mono text-[11px] uppercase tracking-[0.12em] text-gold-strong">
          Masala sharti
          <ChevronDown className="size-4 transition-transform group-open:rotate-180" aria-hidden />
        </summary>
        <TgMarkdown source={s.problemBodyMd} className="mt-2 text-sm" />
      </details>
      {s.solutions.map((sol, i) => (
        <details key={i} className="group rounded-2xl bg-gold-soft/70 p-4">
          <summary className="flex cursor-pointer list-none items-center justify-between font-mono text-[11px] uppercase tracking-[0.12em] text-gold-strong">
            Namuna yechim {s.solutions.length > 1 ? i + 1 : ""}
            <ChevronDown className="size-4 transition-transform group-open:rotate-180" aria-hidden />
          </summary>
          <TgMarkdown source={sol} className="mt-2 text-sm" />
        </details>
      ))}

      <form
        className="surface-card space-y-4 p-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (!score.trim()) return;
          void send("grade");
        }}
      >
        <fieldset className="space-y-2" disabled={busy}>
          <legend className="text-sm font-semibold">
            Ball <span className="font-normal text-muted-foreground">(0–{max})</span>
          </legend>
          <div className="flex flex-wrap gap-1.5">
            {quickScores(max).map((v) => {
              const active = score === String(v);
              return (
                <button
                  key={v}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    haptic("tap");
                    setScore(String(v));
                  }}
                  className={`h-11 min-w-11 rounded-xl px-3 text-[15px] tabular-nums transition-all active:scale-95 ${
                    active ? "bg-primary font-semibold text-primary-foreground" : "border border-input bg-background"
                  }`}
                >
                  {v}
                </button>
              );
            })}
          </div>
          <input
            aria-label="Ball (qo'lda)"
            className={`${tgField} h-11`}
            inputMode="decimal"
            placeholder="yoki qo'lda kiriting"
            value={score}
            onChange={(e) => setScore(e.target.value)}
          />
        </fieldset>
        <label className="block space-y-1.5 text-sm font-semibold">
          Izoh o&apos;quvchiga
          <textarea
            className={`${tgField} h-auto py-3 font-normal`}
            rows={3}
            maxLength={2000}
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            disabled={busy}
          />
        </label>
        {error && (
          <p role="alert" className="animate-shake rounded-xl bg-danger-soft px-3.5 py-3 text-sm text-destructive">
            {error}
          </p>
        )}
        <PrimaryAction label={next ? "Baholash va keyingisi" : "Baholash"} onClick={() => void send("grade")} disabled={!score.trim()} busy={busy} />
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => void send("return")}
            className="inline-flex h-11 items-center justify-center gap-1.5 rounded-xl border border-input bg-card text-sm font-medium transition-transform active:scale-[0.98] disabled:opacity-50"
          >
            <Undo2 className="size-4" aria-hidden />
            Qaytarish
          </button>
          {next ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => router.replace(next)}
              className="inline-flex h-11 items-center justify-center gap-1.5 rounded-xl bg-secondary text-sm font-medium transition-transform active:scale-[0.98] disabled:opacity-50"
            >
              O&apos;tkazib yuborish
              <ChevronRight className="size-4" aria-hidden />
            </button>
          ) : (
            <span />
          )}
        </div>
      </form>
    </Screen>
  );
}
