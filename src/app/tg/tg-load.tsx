"use client";

import { useCallback, useEffect, useState } from "react";
import { useTelegram } from "./telegram-provider";

export type Load<T> =
  | { kind: "loading" }
  | { kind: "ok"; data: T }
  | { kind: "error"; status?: number }
  | { kind: "offline" };

/** GET an /api/tg/* JSON endpoint once the Telegram SDK is ready. */
export function useTgJson<T>(url: string) {
  const { status, tgFetch } = useTelegram();
  const [state, setState] = useState<Load<T>>({ kind: "loading" });

  const reload = useCallback(async () => {
    // Refresh in place: keep showing loaded data instead of a full-screen spinner.
    setState((s) => (s.kind === "ok" ? s : { kind: "loading" }));
    try {
      const res = await tgFetch(url);
      if (!res.ok) return setState({ kind: "error", status: res.status });
      setState({ kind: "ok", data: (await res.json()) as T });
    } catch {
      setState({ kind: navigator.onLine ? "error" : "offline" });
    }
  }, [tgFetch, url]);

  useEffect(() => {
    // Fetch-on-ready: setState runs after the awaited request, not synchronously.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (status === "ready") void reload();
  }, [status, reload]);

  useEffect(() => {
    const onOffline = () => setState({ kind: "offline" });
    window.addEventListener("offline", onOffline);
    return () => window.removeEventListener("offline", onOffline);
  }, []);

  return { state, reload };
}

/** Screen for any `state` that isn't "ok": loading, error, offline, outside Telegram. */
export function LoadScreen({
  state,
  reload,
}: {
  state: Load<unknown>;
  reload: () => void;
}) {
  const { status } = useTelegram();
  if (status === "outside") {
    return (
      <Message
        glyph="√sk"
        title="Ilovani Telegram orqali oching"
        text="Bu sahifa Sadikov Kamal botining Mini App'i. Botni oching va menyudagi tugmani bosing."
      />
    );
  }
  // status "error" = the Telegram SDK script failed to load: reload the page.
  const retry = status === "ready" ? reload : () => location.reload();
  if (state.kind === "offline" || (status === "error" && !navigator.onLine)) {
    return (
      <Message
        glyph="⌀"
        title="Internet aloqasi yo'q"
        text="Aloqani tekshirib, qayta urinib ko'ring."
        onRetry={retry}
      />
    );
  }
  if (state.kind === "error" && state.status === 403) {
    return <Message glyph="⊘" title="Ruxsat yo'q" text="Bu bo'lim sizning hisobingiz uchun emas." />;
  }
  if (status === "error" || state.kind === "error") {
    return (
      <Message glyph="÷0" title="Xatolik yuz berdi" text="Ma'lumotni yuklab bo'lmadi." onRetry={retry} />
    );
  }
  return <SkeletonScreen />;
}

/** Loading placeholder shaped like a typical list screen. */
export function SkeletonScreen() {
  return (
    <main className="mx-auto flex max-w-md flex-col gap-4 px-4 pt-5" aria-busy="true" aria-label="Yuklanmoqda">
      <div className="skeleton h-4 w-24" />
      <div className="skeleton h-10 w-2/3" />
      <div className="skeleton h-32 rounded-2xl" />
      {[0, 1, 2].map((i) => (
        <div key={i} className="flex items-center gap-3">
          <div className="skeleton size-12 rounded-full" />
          <div className="flex-1 space-y-2">
            <div className="skeleton h-4 w-3/4" />
            <div className="skeleton h-3 w-1/3" />
          </div>
        </div>
      ))}
    </main>
  );
}

export function Message({
  glyph,
  title,
  text,
  busy,
  onRetry,
  children,
}: {
  /** Large serif glyph above the title. */
  glyph?: string;
  title: string;
  text?: string;
  busy?: boolean;
  onRetry?: () => void;
  children?: React.ReactNode;
}) {
  return (
    <main
      className="animate-rise mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-4 p-6 text-center"
      aria-busy={busy}
    >
      {glyph && (
        <p aria-hidden className="font-display text-7xl leading-none text-accent-brand">
          {glyph}
        </p>
      )}
      <h1 className="font-display text-[34px] leading-tight" role={busy ? undefined : "status"}>
        {title}
      </h1>
      {text && <p className="leading-relaxed text-muted-foreground">{text}</p>}
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="mt-1 inline-flex h-12 items-center rounded-xl bg-primary px-6 font-semibold text-primary-foreground transition-transform active:scale-[0.98]"
        >
          Qayta urinish
        </button>
      )}
      {children}
    </main>
  );
}
