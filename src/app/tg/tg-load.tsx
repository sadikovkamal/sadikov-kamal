"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Clock, Lock, RotateCw, Search, Send, TriangleAlert, WifiOff } from "lucide-react";
import { cn } from "@/lib/utils";
import { useTelegram } from "./telegram-provider";
import { Screen, ScreenSkeleton } from "./tg-ui";
import { goBack } from "./use-back";

export type Load<T> =
  | { kind: "loading" }
  | {
      kind: "ok";
      data: T;
      /** A background refresh is in flight (data may be a moment old). */
      refreshing?: boolean;
      /** The last refresh failed: data is shown as it was. */
      stale?: "offline" | "error";
    }
  | { kind: "error"; status?: number; message?: string; retryAfter?: number }
  | { kind: "offline" };

/** Server `error` strings that are not meant for the student's eyes. */
const INTERNAL = /^(unauthorized|forbidden|not found|internal server error)$|not configured/i;

/** A route's `{ error }` text, unless it is an untranslated internal one. */
export function publicError(body: unknown): string | undefined {
  const error = (body as { error?: unknown } | null)?.error;
  const text = typeof error === "string" ? error.trim() : "";
  return text && !INTERNAL.test(text) ? text : undefined;
}

async function serverMessage(res: Response): Promise<string | undefined> {
  return publicError(await res.json().catch(() => null));
}

function retryAfterOf(res: Response): number | undefined {
  const n = Number(res.headers.get("Retry-After"));
  return Number.isFinite(n) && n > 0 ? Math.min(Math.ceil(n), 600) : undefined;
}

export const SESSION_EXPIRED = "Sessiya tugadi. Ilovani yopib, qayta oching.";
const RATE_LIMITED = "Juda ko'p so'rov. Birozdan keyin qayta urinib ko'ring.";

// Stale-while-revalidate: the last good answer per URL for this webview
// session. A screen you come back to (course tree after a step, the queue
// after grading) paints at once and refreshes underneath. One Telegram
// account per webview, so the URL is a sufficient key.
const cache = new Map<string, unknown>();

/** Drop cached answers whose URL starts with any prefix (after a write). */
export function invalidateTg(...prefixes: string[]) {
  for (const key of cache.keys()) {
    if (prefixes.some((p) => key.startsWith(p))) cache.delete(key);
  }
}

function initial<T>(url: string): Load<T> {
  return cache.has(url) ? { kind: "ok", data: cache.get(url) as T, refreshing: true } : { kind: "loading" };
}

/**
 * GET an /api/tg/* JSON endpoint once the Telegram SDK is ready.
 * Loaded data is never thrown away: a failed refresh or a lost connection
 * only flags it `stale` (drafts on the screen survive). `keepPrevious`
 * keeps the old list on screen while a new URL (changed filters) loads.
 */
export function useTgJson<T>(url: string, { keepPrevious = false }: { keepPrevious?: boolean } = {}) {
  const { status, tgFetch } = useTelegram();
  const [entry, setEntry] = useState<{ url: string; state: Load<T> }>(() => ({ url, state: initial<T>(url) }));
  // Only the newest request may write state (fast filter changes, retries).
  const seq = useRef(0);
  const abort = useRef<AbortController | null>(null);

  const state: Load<T> =
    entry.url === url
      ? entry.state
      : keepPrevious && entry.state.kind === "ok" && !cache.has(url)
        ? { kind: "ok", data: entry.state.data, refreshing: true }
        : initial<T>(url);

  const reload = useCallback(async () => {
    const mine = ++seq.current;
    abort.current?.abort();
    const ctrl = new AbortController();
    abort.current = ctrl;
    const apply = (next: (prev: Load<T>) => Load<T>) => {
      if (mine !== seq.current) return;
      setEntry((e) => {
        const prev =
          e.url === url
            ? e.state
            : keepPrevious && e.state.kind === "ok" && !cache.has(url)
              ? e.state
              : initial<T>(url);
        return { url, state: next(prev) };
      });
    };
    // Refresh in place: keep showing loaded data instead of a full-screen spinner.
    apply((s) => (s.kind === "ok" ? { ...s, refreshing: true } : { kind: "loading" }));
    try {
      const res = await tgFetch(url, { signal: ctrl.signal });
      if (!res.ok) {
        const failure: Load<T> = {
          kind: "error",
          status: res.status,
          message: await serverMessage(res),
          retryAfter: res.status === 429 ? retryAfterOf(res) : undefined,
        };
        // Access is gone (expired session, hidden step): the old data is
        // no longer the student's to act on. Anything else keeps it.
        const fatal = res.status === 401 || res.status === 403 || res.status === 404;
        if (fatal) cache.delete(url);
        return apply((s) => (s.kind === "ok" && !fatal ? { kind: "ok", data: s.data, stale: "error" } : failure));
      }
      const data = (await res.json()) as T;
      cache.set(url, data);
      apply(() => ({ kind: "ok", data }));
    } catch {
      if (ctrl.signal.aborted) return;
      const offline = !navigator.onLine;
      apply((s) =>
        s.kind === "ok"
          ? { kind: "ok", data: s.data, stale: offline ? "offline" : "error" }
          : { kind: offline ? "offline" : "error" }
      );
    }
  }, [tgFetch, url, keepPrevious]);

  useEffect(() => {
    // Fetch-on-ready: state is set from the request's callbacks.
    if (status === "ready") void reload();
    return () => abort.current?.abort();
  }, [status, reload]);

  useEffect(() => {
    const onOffline = () =>
      setEntry((e) =>
        e.state.kind === "ok"
          ? { url: e.url, state: { kind: "ok", data: e.state.data, stale: "offline" } }
          : { url: e.url, state: { kind: "offline" } }
      );
    const onOnline = () => {
      if (status === "ready") void reload();
    };
    window.addEventListener("offline", onOffline);
    window.addEventListener("online", onOnline);
    return () => {
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("online", onOnline);
    };
  }, [status, reload]);

  return { state, reload };
}

export type PostResult<T = unknown> =
  | { ok: true; data: T }
  | { ok: false; status?: number; error: string; retryAfter?: number };

/** User-facing text for a failed write. */
export function postErrorText(status: number | undefined, message: string | undefined): string {
  if (status === 401) return SESSION_EXPIRED;
  if (status === 429) return message ?? RATE_LIMITED;
  if (status === 403) return message ?? "Bu amal uchun ruxsat yo'q.";
  return message ?? "Yuborib bo'lmadi. Qayta urinib ko'ring.";
}

const POST_TIMEOUT_MS = 30_000;

/** POST JSON to an /api/tg/* route. Never throws: failures come back as text. */
export function useTgPost() {
  const { tgFetch } = useTelegram();
  return useCallback(
    async <T = unknown,>(url: string, body: object, method: "POST" | "DELETE" = "POST"): Promise<PostResult<T>> => {
      try {
        const res = await tgFetch(url, {
          method,
          body: JSON.stringify(body),
          headers: { "content-type": "application/json" },
          signal: AbortSignal.timeout(POST_TIMEOUT_MS),
        });
        if (res.ok) return { ok: true, data: (await res.json().catch(() => null)) as T };
        return {
          ok: false,
          status: res.status,
          error: postErrorText(res.status, await serverMessage(res)),
          retryAfter: res.status === 429 ? retryAfterOf(res) : undefined,
        };
      } catch (e) {
        if (e instanceof DOMException && e.name === "TimeoutError") {
          return { ok: false, error: "Javob kelmadi. Aloqani tekshirib, qayta urinib ko'ring." };
        }
        return { ok: false, error: navigator.onLine ? "Yuborib bo'lmadi. Qayta urinib ko'ring." : "Internet aloqasi yo'q" };
      }
    },
    [tgFetch]
  );
}

/** Seconds left until `seconds` from mount have passed (0 = may retry). */
function useCountdown(seconds: number | undefined) {
  const [left, setLeft] = useState(seconds ?? 0);
  useEffect(() => {
    if (left <= 0) return;
    const t = setTimeout(() => setLeft((n) => n - 1), 1000);
    return () => clearTimeout(t);
  }, [left]);
  return left;
}

/** Screen for any `state` that isn't "ok": loading, error, offline, outside Telegram. */
export function LoadScreen({
  state,
  reload,
  skeleton = "list",
}: {
  state: Load<unknown>;
  reload: () => void;
  /** Shape of the placeholder while loading (kept for callers; one Grafit skeleton). */
  skeleton?: "list" | "page";
}) {
  void skeleton;
  const { status, webApp } = useTelegram();
  const router = useRouter();
  if (status === "outside") {
    return (
      <Message
        icon={<Send />}
        title="Ilovani Telegram orqali oching"
        text="Bu sahifa Telegram Mini App ichida ishlaydi."
      />
    );
  }
  // status "error" = the Telegram SDK script failed to load: reload the page.
  const retry = status === "ready" ? reload : () => location.reload();
  if (state.kind === "offline" || (status === "error" && !navigator.onLine)) {
    return (
      <Message
        icon={<WifiOff />}
        title="Internet aloqasi yo'q"
        text="Aloqani tekshirib, qayta urinib ko'ring."
        onRetry={retry}
      />
    );
  }
  if (state.kind === "error") {
    const back = (
      <button type="button" onClick={() => goBack(router)} className={BUTTON_SECONDARY}>
        Orqaga
      </button>
    );
    if (state.status === 401) {
      // initData is fixed at launch and expires: only reopening renews it.
      return (
        <Message icon={<Clock />} title="Sessiya tugadi" text="Ilovani yopib, qayta oching.">
          {webApp && (
            <button type="button" onClick={() => webApp.close()} className={BUTTON_PRIMARY}>
              Ilovani yopish
            </button>
          )}
        </Message>
      );
    }
    if (state.status === 403) {
      return state.message ? (
        <Message icon={<Lock />} title="Hozircha yopiq" text={state.message}>
          {back}
        </Message>
      ) : (
        <Message icon={<Lock />} title="Ruxsat yo'q" text="Bu bo'lim sizning hisobingiz uchun emas.">
          {back}
        </Message>
      );
    }
    if (state.status === 404) {
      return (
        <Message icon={<Search />} title="Topilmadi" text="Bu sahifa o'chirilgan yoki siz uchun yopilgan.">
          {back}
        </Message>
      );
    }
    if (state.status === 429) {
      return <RateLimited key={state.retryAfter} seconds={state.retryAfter} text={state.message} onRetry={retry} />;
    }
  }
  if (status === "error" || state.kind === "error") {
    return (
      <Message
        icon={<TriangleAlert />}
        tone="err"
        title="Xatolik yuz berdi"
        text="Ma'lumotni yuklab bo'lmadi."
        onRetry={retry}
      />
    );
  }
  return <ScreenSkeleton />;
}

function RateLimited({ seconds, text, onRetry }: { seconds?: number; text?: string; onRetry: () => void }) {
  const left = useCountdown(seconds);
  return (
    <Message
      icon={<Clock />}
      title="Juda ko'p so'rov"
      text={text ?? "Birozdan keyin qayta urinib ko'ring."}
      onRetry={onRetry}
      retryDisabled={left > 0}
      retryLabel={left > 0 ? `Qayta urinish (${left} s)` : undefined}
    />
  );
}

/** Thin notice above loaded data whose last refresh failed. */
export function StaleBanner({ state, reload }: { state: Load<unknown>; reload: () => void }) {
  if (state.kind !== "ok" || !state.stale) return null;
  return (
    <div
      role="status"
      className="flex items-center justify-between gap-3 rounded-[10px] border border-line bg-s2 px-3 py-2 text-[13px] text-ink2"
    >
      <span className="flex items-center gap-2">
        {state.stale === "offline" ? (
          <WifiOff className="size-4 shrink-0 text-ink3" aria-hidden />
        ) : (
          <TriangleAlert className="size-4 shrink-0 text-warn" aria-hidden />
        )}
        {state.stale === "offline" ? "Internet aloqasi yo'q" : "Ma'lumot yangilanmadi"}
      </span>
      <button type="button" onClick={reload} className="acc -mr-1 inline-flex min-h-9 shrink-0 items-center px-1 font-medium">
        Yangilash
      </button>
    </div>
  );
}

const BUTTON_PRIMARY = "btn p lg mt-1 w-full max-w-sm";
const BUTTON_SECONDARY = "btn lg mt-1 w-full max-w-sm";

/** Full-screen centered message: icon tile, title, text, optional retry/actions. */
export function Message({
  title,
  text,
  busy,
  icon,
  tone = "neutral",
  onRetry,
  retryDisabled,
  retryLabel,
  children,
}: {
  title: string;
  text?: string;
  busy?: boolean;
  /** lucide icon (or BrandMark) shown in a 64px tile above the title. */
  icon?: React.ReactNode;
  tone?: "neutral" | "err";
  onRetry?: () => void;
  retryDisabled?: boolean;
  retryLabel?: string;
  children?: React.ReactNode;
}) {
  return (
    <Screen className="items-center justify-center gap-3.5 px-6 py-10 text-center" aria-busy={busy}>
      {icon && (
        <span
          className={cn(
            "rise flex size-16 items-center justify-center rounded-[16px] border [&_svg]:size-7",
            tone === "err" ? "border-transparent bg-err-soft text-err" : "border-line bg-s2 text-ink2"
          )}
          aria-hidden
        >
          {icon}
        </span>
      )}
      <h1 className="disp text-[24px] leading-tight text-ink" role={busy ? undefined : "status"}>
        {title}
      </h1>
      {text && <p className="muted max-w-sm text-[14px]">{text}</p>}
      {busy && <span className="spin" aria-hidden />}
      {onRetry && (
        <button type="button" onClick={onRetry} disabled={retryDisabled} className={cn(BUTTON_PRIMARY, "disabled:opacity-50")}>
          <RotateCw aria-hidden />
          {retryLabel ?? "Qayta urinish"}
        </button>
      )}
      {children}
    </Screen>
  );
}
