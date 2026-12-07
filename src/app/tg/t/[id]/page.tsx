"use client";

import { use, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { formatDue } from "@/lib/courses/due";
import { LoadScreen, invalidateTg, useTgJson, useTgPost } from "../../tg-load";
import { TgMarkdown } from "../../tg-markdown";
import { goBack, useBack } from "../../use-back";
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

const STATUS = { submitted: "Baholanmagan", graded: "Baholangan", returned: "Qaytarilgan" } as const;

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

  const input = "mt-1 min-h-11 w-full rounded-lg border border-input bg-background px-3 py-2 text-base";
  return (
    <main className="mx-auto w-full max-w-md flex-1 space-y-4 p-4">
      <header className="space-y-1">
        <h1 className="font-semibold">{s.studentName}</h1>
        <p className="text-xs text-muted-foreground">
          {s.courseTitle} · {s.pointTitle} · {s.attemptNo}-urinish · {formatDue(s.createdAt)}
          {s.late && <span className="text-destructive"> · kechikkan</span>} · {STATUS[s.status]}
        </p>
      </header>

      <div className="flex flex-wrap gap-2">
        {s.images.map((imageId, i) => (
          <SubmissionImage
            key={imageId}
            id={imageId}
            alt={`${s.studentName} yechimi, rasm ${i + 1}/${s.images.length}`}
            thumbClass="size-28"
          />
        ))}
      </div>

      <details className="rounded-xl bg-card p-3" open>
        <summary className="cursor-pointer py-2 text-sm font-medium">Masala sharti</summary>
        <TgMarkdown source={s.problemBodyMd} className="text-sm" />
      </details>
      {s.solutions.map((sol, i) => (
        <details key={i} className="rounded-xl bg-card p-3">
          <summary className="cursor-pointer py-2 text-sm font-medium">Yechim {s.solutions.length > 1 ? i + 1 : ""}</summary>
          <TgMarkdown source={sol} className="text-sm" />
        </details>
      ))}

      <form
        className="space-y-2 rounded-xl bg-card p-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (!score.trim()) return;
          void send("grade");
        }}
      >
        <label className="block text-sm">
          Ball (0–{s.maxPoints ?? 0})
          <input
            className={input}
            inputMode="decimal"
            value={score}
            onChange={(e) => setScore(e.target.value)}
            disabled={busy}
          />
        </label>
        <label className="block text-sm">
          Izoh <span className="text-muted-foreground">(qaytarishda majburiy)</span>
          <textarea
            ref={commentRef}
            className={`${input} ${needComment && !comment.trim() ? "border-destructive" : ""}`}
            rows={3}
            maxLength={2000}
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            disabled={busy}
            aria-invalid={needComment && !comment.trim()}
          />
        </label>
        {needComment && !comment.trim() && (
          <p role="alert" className="text-sm text-destructive">
            Qaytarish sababini izohda yozing.
          </p>
        )}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <PrimaryAction label="Baholash" onClick={() => void send("grade")} disabled={!score.trim()} busy={busy} />
        <div className="flex gap-2">
          <button type="button" disabled={busy} onClick={() => void send("return")} className="min-h-11 flex-1 rounded-lg bg-secondary px-3 py-2 text-sm disabled:opacity-40">
            Qaytarish (qayta yuborsin)
          </button>
          {next && (
            <button type="button" disabled={busy} onClick={() => router.replace(next)} className="flex-1 rounded-lg bg-secondary px-3 py-2 text-sm">
              Keyingisi →
            </button>
          )}
        </div>
      </form>
    </main>
  );
}
