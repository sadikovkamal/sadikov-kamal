"use client";

import { use, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { formatDue } from "@/lib/courses/due";
import { LoadScreen, useTgJson } from "../../tg-load";
import { TgMarkdown } from "../../tg-markdown";
import { useBack } from "../../use-back";
import { PrimaryAction } from "../../telegram-provider";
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

const STATUS = { submitted: "Baholanmagan", graded: "Baholangan", returned: "Qaytarilgan" } as const;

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

  const input = "w-full rounded-lg border bg-card px-3 py-2";
  return (
    <main className="mx-auto max-w-md space-y-4 p-4">
      <header className="space-y-1">
        <h1 className="font-semibold">{s.studentName}</h1>
        <p className="text-xs text-muted-foreground">
          {s.courseTitle} · {s.pointTitle} · {s.attemptNo}-urinish · {formatDue(s.createdAt)}
          {s.late && <span className="text-destructive"> · kechikkan</span>} · {STATUS[s.status]}
        </p>
      </header>

      <div className="flex flex-wrap gap-2">
        {s.images.map((imageId) => (
          <SubmissionImage key={imageId} id={imageId} thumbClass="size-28" />
        ))}
      </div>

      <details className="rounded-xl bg-card p-3" open>
        <summary className="cursor-pointer text-sm font-medium">Masala sharti</summary>
        <TgMarkdown source={s.problemBodyMd} className="text-sm" />
      </details>
      {s.solutions.map((sol, i) => (
        <details key={i} className="rounded-xl bg-card p-3">
          <summary className="cursor-pointer text-sm font-medium">Yechim {s.solutions.length > 1 ? i + 1 : ""}</summary>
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
          Izoh
          <textarea className={input} rows={3} maxLength={2000} value={comment} onChange={(e) => setComment(e.target.value)} disabled={busy} />
        </label>
        {error && <p className="text-sm text-destructive">{error}</p>}
        <PrimaryAction label="Baholash" onClick={() => void send("grade")} disabled={!score.trim()} busy={busy} />
        <div className="flex gap-2">
          <button type="button" disabled={busy} onClick={() => void send("return")} className="flex-1 rounded-lg bg-secondary px-3 py-2 text-sm">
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
