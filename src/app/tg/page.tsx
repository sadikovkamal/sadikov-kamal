"use client";

import { useCallback, useEffect, useState } from "react";
import { useTelegram } from "./telegram-provider";

type State =
  | { kind: "loading" }
  | { kind: "ok"; firstName: string }
  | { kind: "error" }
  | { kind: "offline" };

export default function TelegramHome() {
  const { status, tgFetch } = useTelegram();
  const [state, setState] = useState<State>({ kind: "loading" });

  const load = useCallback(async () => {
    setState({ kind: "loading" });
    try {
      const res = await tgFetch("/api/tg/me");
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const me = (await res.json()) as { firstName: string };
      setState({ kind: "ok", firstName: me.firstName });
    } catch {
      setState({ kind: navigator.onLine ? "error" : "offline" });
    }
  }, [tgFetch]);

  useEffect(() => {
    // Fetch-on-ready: setState runs after the awaited request, not synchronously.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (status === "ready") void load();
  }, [status, load]);

  useEffect(() => {
    const onOffline = () => setState({ kind: "offline" });
    window.addEventListener("offline", onOffline);
    return () => window.removeEventListener("offline", onOffline);
  }, []);

  if (status === "outside") {
    return <Message title="Ilovani Telegram orqali oching" />;
  }
  // status "error" = the Telegram SDK script failed to load: reload the page.
  const retry = status === "ready" ? load : () => location.reload();
  if (state.kind === "offline" || (status === "error" && !navigator.onLine)) {
    return (
      <Message
        title="Internet aloqasi yo'q"
        text="Aloqani tekshirib, qayta urinib ko'ring."
        onRetry={retry}
      />
    );
  }
  if (status === "error" || state.kind === "error") {
    return (
      <Message title="Xatolik yuz berdi" text="Ma'lumotni yuklab bo'lmadi." onRetry={retry} />
    );
  }
  if (status === "loading" || state.kind === "loading") {
    return <Message title="Yuklanmoqda…" busy />;
  }
  return <Message title={`Salom, ${state.firstName}!`} />;
}

function Message({
  title,
  text,
  busy,
  onRetry,
}: {
  title: string;
  text?: string;
  busy?: boolean;
  onRetry?: () => void;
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
    </main>
  );
}
