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
    return <Message title="Ilovani Telegram orqali oching" />;
  }
  // status "error" = the Telegram SDK script failed to load: reload the page.
  const retry = status === "ready" ? reload : () => location.reload();
  if (state.kind === "offline" || (status === "error" && !navigator.onLine)) {
    return (
      <Message
        title="Internet aloqasi yo'q"
        text="Aloqani tekshirib, qayta urinib ko'ring."
        onRetry={retry}
      />
    );
  }
  if (state.kind === "error" && state.status === 403) {
    return <Message title="Ruxsat yo'q" text="Bu bo'lim sizning hisobingiz uchun emas." />;
  }
  if (status === "error" || state.kind === "error") {
    return (
      <Message title="Xatolik yuz berdi" text="Ma'lumotni yuklab bo'lmadi." onRetry={retry} />
    );
  }
  return <Message title="Yuklanmoqda…" busy />;
}

export function Message({
  title,
  text,
  busy,
  onRetry,
  children,
}: {
  title: string;
  text?: string;
  busy?: boolean;
  onRetry?: () => void;
  children?: React.ReactNode;
}) {
  return (
    <main
      className="flex min-h-dvh flex-col items-center justify-center gap-3 p-6 text-center"
      aria-busy={busy}
    >
      <h1 className="text-xl font-semibold" role={busy ? undefined : "status"}>
        {title}
      </h1>
      {text && <p className="text-muted-foreground">{text}</p>}
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="rounded-lg bg-primary px-4 py-2 text-primary-foreground"
        >
          Qayta urinish
        </button>
      )}
      {children}
    </main>
  );
}
