"use client";

import { useCallback, useEffect, useState } from "react";
import { Lock, RotateCw, Send, TriangleAlert, WifiOff } from "lucide-react";
import { cn } from "@/lib/utils";
import { useTelegram } from "./telegram-provider";
import { Screen, ScreenSkeleton } from "./tg-ui";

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
  if (state.kind === "error" && state.status === 403) {
    return <Message icon={<Lock />} title="Ruxsat yo'q" text="Bu bo'lim sizning hisobingiz uchun emas." />;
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

/** Full-screen centered message: icon tile, title, text, optional retry/actions. */
export function Message({
  title,
  text,
  busy,
  icon,
  tone = "neutral",
  onRetry,
  children,
}: {
  title: string;
  text?: string;
  busy?: boolean;
  /** lucide icon (or BrandMark) shown in a 64px tile above the title. */
  icon?: React.ReactNode;
  tone?: "neutral" | "err";
  onRetry?: () => void;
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
        <button type="button" onClick={onRetry} className="btn p lg mt-1 w-full max-w-sm">
          <RotateCw aria-hidden />
          Qayta urinish
        </button>
      )}
      {children}
    </Screen>
  );
}
