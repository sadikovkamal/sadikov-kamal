"use client";

import Script from "next/script";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

/** The slice of window.Telegram.WebApp this app uses. */
interface WebApp {
  initData: string;
  themeParams: Record<string, string | undefined>;
  colorScheme?: "light" | "dark";
  setHeaderColor?(color: string): void;
  setBackgroundColor?(color: string): void;
  HapticFeedback?: {
    notificationOccurred(type: "error" | "success" | "warning"): void;
    impactOccurred(style: "light" | "medium" | "heavy" | "rigid" | "soft"): void;
    selectionChanged(): void;
  };
  ready(): void;
  expand(): void;
  onEvent(event: "themeChanged", cb: () => void): void;
  offEvent(event: "themeChanged", cb: () => void): void;
  BackButton: {
    show(): void;
    hide(): void;
    onClick(cb: () => void): void;
    offClick(cb: () => void): void;
  };
  MainButton: {
    setParams(p: {
      text?: string;
      color?: string;
      text_color?: string;
      is_active?: boolean;
      is_visible?: boolean;
    }): void;
    readonly isProgressVisible: boolean;
    showProgress(leaveActive?: boolean): void;
    /** Note: also re-enables the button, so call it before setParams. */
    hideProgress(): void;
    onClick(cb: () => void): void;
    offClick(cb: () => void): void;
  };
}

declare global {
  interface Window {
    Telegram?: { WebApp?: WebApp };
  }
}

type Status = "loading" | "outside" | "ready" | "error";

interface TelegramContextValue {
  status: Status;
  initData: string;
  webApp: WebApp | null;
  /** fetch with `Authorization: tma <initData>` for /api/tg/* calls. */
  tgFetch: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
}

const TelegramContext = createContext<TelegramContextValue | null>(null);

/**
 * The Mini App keeps the brand palette (paper / ink / gold) and follows
 * Telegram's light or dark scheme, instead of adopting the client's
 * accent colors. Telegram's own header and background are painted to
 * match, so the webview has no seam.
 */
function applyScheme(wa: WebApp) {
  const dark = wa.colorScheme === "dark";
  document.documentElement.classList.toggle("dark", dark);
  const bg = dark ? "#0e1220" : "#faf7f0";
  try {
    wa.setHeaderColor?.(bg);
    wa.setBackgroundColor?.(bg);
  } catch {
    /* older clients: header stays Telegram's */
  }
}

/** Current value of a CSS custom property on <html> (theme-aware). */
export function cssVar(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

/** Light haptic tick / result feedback; silently a no-op outside Telegram. */
export function haptic(kind: "success" | "error" | "tap") {
  const h = window.Telegram?.WebApp?.HapticFeedback;
  if (!h) return;
  try {
    if (kind === "tap") h.selectionChanged();
    else h.notificationOccurred(kind);
  } catch {
    /* unsupported client */
  }
}

export function TelegramProvider({ children }: { children: React.ReactNode }) {
  const [status, setStatus] = useState<Status>("loading");
  const [webApp, setWebApp] = useState<WebApp | null>(null);

  // onReady also re-fires on remount, so keep it idempotent.
  const init = useCallback(() => {
    const wa = window.Telegram?.WebApp;
    // The SDK loads in a normal browser too, but initData is empty there.
    if (!wa?.initData) {
      setStatus("outside");
      return;
    }
    wa.ready();
    wa.expand();
    applyScheme(wa);
    setWebApp(wa);
    setStatus("ready");
  }, []);

  useEffect(() => {
    if (!webApp) return;
    const onTheme = () => applyScheme(webApp);
    webApp.onEvent("themeChanged", onTheme);
    return () => webApp.offEvent("themeChanged", onTheme);
  }, [webApp]);

  const initData = webApp?.initData ?? "";
  const tgFetch = useCallback(
    (input: RequestInfo | URL, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      headers.set("Authorization", `tma ${initData}`);
      return fetch(input, { ...init, headers });
    },
    [initData]
  );

  const value = useMemo(
    () => ({ status, initData, webApp, tgFetch }),
    [status, initData, webApp, tgFetch]
  );

  return (
    <TelegramContext.Provider value={value}>
      <Script
        src="https://telegram.org/js/telegram-web-app.js"
        onReady={init}
        onError={() => setStatus("error")}
      />
      {/* Telegram (Bot API 8.0+) sets these inset variables: the device's
          safe area and the area under Telegram's own header. Unset (older
          clients, a plain browser) they fall back to the CSS env() insets. */}
      <div
        className="min-h-dvh bg-background text-foreground pt-[calc(var(--tg-safe-area-inset-top,env(safe-area-inset-top,0px))+var(--tg-content-safe-area-inset-top,0px))] pb-[calc(var(--tg-safe-area-inset-bottom,env(safe-area-inset-bottom,0px))+var(--tg-content-safe-area-inset-bottom,0px))] pl-[var(--tg-safe-area-inset-left,env(safe-area-inset-left,0px))] pr-[var(--tg-safe-area-inset-right,env(safe-area-inset-right,0px))]"
      >
        {children}
      </div>
    </TelegramContext.Provider>
  );
}

export function useTelegram(): TelegramContextValue {
  const ctx = useContext(TelegramContext);
  if (!ctx) throw new Error("useTelegram must be used inside <TelegramProvider>");
  return ctx;
}

/** Show Telegram's native back button while `onBack` is set. */
export function useTelegramBackButton(onBack: (() => void) | null) {
  const { webApp } = useTelegram();
  useEffect(() => {
    if (!webApp || !onBack) return;
    webApp.BackButton.onClick(onBack);
    webApp.BackButton.show();
    return () => {
      webApp.BackButton.offClick(onBack);
      webApp.BackButton.hide();
    };
  }, [webApp, onBack]);
}

/**
 * The screen's primary action. Inside Telegram it is the native MainButton
 * (bottom bar, shows a spinner while `busy`); in a plain browser (preview)
 * the same action is an ordinary full-width button.
 */
export function PrimaryAction({
  label,
  onClick,
  disabled = false,
  busy = false,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  busy?: boolean;
}) {
  const { webApp } = useTelegram();
  const main = webApp?.MainButton;
  // Latest props for the native handler: subscribing once per `main` avoids
  // an offClick/onClick gap (and a stale closure) on every parent render.
  const latest = useRef({ onClick, disabled, busy });
  useEffect(() => {
    latest.current = { onClick, disabled, busy };
  });
  useEffect(() => {
    if (!main) return;
    const click = () => {
      const { onClick, disabled, busy } = latest.current;
      if (!disabled && !busy) onClick();
    };
    main.onClick(click);
    return () => main.offClick(click);
  }, [main]);
  useEffect(() => {
    if (!main) return;
    // Progress first: the SDK's hideProgress() switches the button back on.
    if (busy) main.showProgress(false);
    else if (main.isProgressVisible) main.hideProgress();
    main.setParams({
      text: label,
      color: cssVar("--primary") || undefined,
      text_color: cssVar("--primary-foreground") || undefined,
      is_visible: true,
      is_active: !disabled && !busy,
    });
  }, [main, label, disabled, busy]);
  useEffect(() => {
    if (!main) return;
    return () => {
      main.hideProgress();
      main.setParams({ is_visible: false });
    };
  }, [main]);

  if (main) return null;
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled || busy}
      className="sticky bottom-3 inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 font-semibold text-primary-foreground shadow-[0_12px_30px_-14px_var(--primary)] transition-all active:scale-[0.98] disabled:opacity-40"
    >
      {busy && <span className="size-4 animate-spin rounded-full border-2 border-current border-t-transparent" aria-hidden />}
      {busy ? "Yuborilmoqda…" : label}
    </button>
  );
}
