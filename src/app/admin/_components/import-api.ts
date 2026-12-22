// Browser side of the ZIP imports (POST /api/admin/import for problems,
// /api/admin/course-import for courses: same operations) and the chunk
// loop shared by the uploaders and the "Davom ettirish" button in
// /admin/imports.
import type { CourseFinishResult, CoursePreviewResult } from "@/lib/courses/import/api-types";
import type {
  ChunkResult,
  FinishResult,
  ImportMode,
  ImportRequest,
  PreviewResult,
  ResumeResult,
  StartResult,
  UploadUrlResult,
} from "@/lib/import/api-types";

/** A run in progress (or stopped): the batch and how far it got. */
export interface RunState {
  batchId: string;
  processed: number;
  total: number;
  created: number;
  updated: number;
  skipped: number;
  /** Set when the run stopped; it can be resumed from `processed`. */
  error: string | null;
}

export type ImportSummary = Extract<FinishResult, { success: true }>;

/** Not worth retrying (signed out, refused, bad request). */
class FinalError extends Error {}

async function call<T>(endpoint: string, req: ImportRequest): Promise<T> {
  const res = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "same-origin",
    body: JSON.stringify(req),
  });
  const isJson = (res.headers.get("content-type") ?? "").includes("application/json");
  // 5xx / HTML error pages (Worker limits, deploy switch-over): retry.
  if (!isJson) throw new Error(`HTTP ${res.status}`);
  const data = (await res.json()) as T & { error?: string };
  if (res.status >= 500) throw new Error(data.error ?? `HTTP ${res.status}`);
  if (res.status === 401 || res.status === 403) throw new FinalError(data.error ?? "Ruxsat yo'q");
  return data;
}

/**
 * Each step is safe to repeat on the server (a chunk writes only when
 * `from` equals the stored progress), so failed requests are retried.
 */
export async function withRetry<T>(fn: () => Promise<T>, tries = 4): Promise<T> {
  let last: unknown;
  for (let i = 0; i < tries; i++) {
    try {
      return await fn();
    } catch (e) {
      if (e instanceof FinalError) throw e;
      last = e;
      if (i < tries - 1) await new Promise((r) => setTimeout(r, 1500 * (i + 1)));
    }
  }
  throw last;
}

/** `P`: preview answer, `F`: finish answer of one importer. */
function client<P, F>(endpoint: string) {
  const send = <T>(req: ImportRequest) => withRetry(() => call<T>(endpoint, req));
  return {
    uploadUrl: () => send<UploadUrlResult>({ op: "upload-url" }),
    preview: (storageKey: string, from: number) => send<P>({ op: "preview", storageKey, from }),
    start: (storageKey: string, opts: { mode: ImportMode; filename?: string; bundleSha: string }) =>
      send<StartResult>({ op: "start", storageKey, ...opts }),
    chunk: (batchId: string, from: number) => send<ChunkResult>({ op: "chunk", batchId, from }),
    stop: (batchId: string, reason: string) => call<{ success: true }>(endpoint, { op: "stop", batchId, reason }),
    resume: (batchId: string) => send<ResumeResult>({ op: "resume", batchId }),
    finish: (batchId: string) => send<F>({ op: "finish", batchId }),
  };
}

export const importApi = client<PreviewResult, FinishResult>("/api/admin/import");
export const courseImportApi = client<CoursePreviewResult, CourseFinishResult>("/api/admin/course-import");

type RunApi<F> = Pick<ReturnType<typeof client<unknown, F>>, "chunk" | "stop" | "resume" | "finish">;
type Success<F> = Extract<F, { success: true }>;
export type RunOutcome<F> = { done: true; summary: Success<F> } | { done: false; state: RunState };

/** Message for a step that failed after its retries. */
export function failureMessage(e: unknown): string {
  return e instanceof FinalError ? e.message : "Server javob bermadi";
}

/**
 * Write chunks from `start.processed` until the run is done or stops.
 * Reports every step through `onUpdate`.
 */
export async function runImport<F extends { success: true } | { error: string }>(
  api: RunApi<F>,
  start: RunState,
  onUpdate: (s: RunState) => void
): Promise<RunOutcome<F>> {
  let state: RunState = { ...start, error: null };
  onUpdate(state);
  while (state.processed < state.total) {
    let res: ChunkResult;
    try {
      res = await api.chunk(state.batchId, state.processed);
    } catch (e) {
      const msg = failureMessage(e);
      await api.stop(state.batchId, msg).catch(() => {});
      state = { ...state, error: `${msg}. Yozilganlar saqlandi — davom ettirishingiz mumkin.` };
      onUpdate(state);
      return { done: false, state };
    }
    if ("error" in res) {
      state = { ...state, error: res.error };
      onUpdate(state);
      return { done: false, state };
    }
    const { processed, total, created, updated, skipped } = res;
    state = { ...state, processed, total, created, updated, skipped, error: null };
    onUpdate(state);
    if (res.done) break;
  }
  let fin: F | { error: string };
  try {
    fin = await api.finish(state.batchId);
  } catch (e) {
    fin = { error: failureMessage(e) };
  }
  if ("error" in fin) {
    state = { ...state, error: fin.error };
    onUpdate(state);
    return { done: false, state };
  }
  return { done: true, summary: fin as Success<F> };
}

/** Continue a stopped run from where it stopped. */
export async function resumeImport<F extends { success: true } | { error: string }>(
  api: RunApi<F>,
  batchId: string,
  onUpdate: (s: RunState) => void
): Promise<RunOutcome<F>> {
  let r: ResumeResult;
  try {
    r = await api.resume(batchId);
  } catch (e) {
    r = { error: failureMessage(e) };
  }
  if ("error" in r) {
    const state: RunState = { batchId, processed: 0, total: 0, created: 0, updated: 0, skipped: 0, error: r.error };
    onUpdate(state);
    return { done: false, state };
  }
  const { processed, total, created, updated, skipped } = r;
  return runImport(api, { batchId, processed, total, created, updated, skipped, error: null }, onUpdate);
}
