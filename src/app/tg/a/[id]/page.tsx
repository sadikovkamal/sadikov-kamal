"use client";

import { useParams } from "next/navigation";
import type { getAttempt } from "@/lib/exams/student";
import { LoadScreen, useTgJson } from "../../tg-load";
import { AttemptResult } from "./result";
import { Runner } from "./runner";

export type Attempt = Awaited<ReturnType<typeof getAttempt>>;

/** One attempt: the questions while it runs, the result once handed in. */
export default function AttemptPage() {
  const { id } = useParams<{ id: string }>();
  const { state, reload } = useTgJson<Attempt>(`/api/tg/attempts/${id}`);
  if (state.kind !== "ok") return <LoadScreen state={state} reload={reload} />;
  const a = state.data;
  return a.result ? (
    <AttemptResult a={a} result={a.result} state={state} reload={reload} />
  ) : (
    <Runner key={id} id={id} a={a} reload={reload} />
  );
}
