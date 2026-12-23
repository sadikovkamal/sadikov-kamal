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
  /** Telegram's current theme; we follow it with Grafit's own tokens. */
  colorScheme?: "light" | "dark";
  /** Bot API 6.1+; may be missing on old clients. */
  setHeaderColor?: (color: string) => void;
  setBackgroundColor?: (color: string) => void;
  ready(): void;
  expand(): void;
  close(): void;
  isVersionAtLeast?(version: string): boolean;
  enableClosingConfirmation?(): void;
  disableClosingConfirmation?(): void;
  /** Bot API 7.7+: stop a downward drag from minimizing the app. */
  disableVerticalSwipes?(): void;
  /** Bot API 6.1+: the native payment sheet for a createInvoiceLink URL. */
  openInvoice?(url: string, cb?: (status: InvoiceStatus) => void): void;
  /** Bot API 6.9+: ask to let the bot message this user. */
  requestWriteAccess?(cb?: (allowed: boolean) => void): void;
  /** Bot API 6.1+: open a t.me link inside Telegram. */
  openTelegramLink?(url: string): void;
  showConfirm?(message: string, cb?: (ok: boolean) => void): void;
  HapticFeedback?: {
    impactOccurred(style: "light" | "medium" | "heavy"): void;
    notificationOccurred(type: "success" | "error" | "warning"): void;
  };
  onEvent(event: "themeChanged", cb: () => void): void;
  offEvent(event: "themeChanged", cb: () => void): void;
  BackButton: {
    show(): void;
    hide(): void;
    onClick(cb: () => void): void;
    offClick(cb: () => void): void;
  };
  MainButton: {
    setParams(p: { text?: string; is_active?: boolean; is_visible?: boolean }): void;
    readonly isProgressVisible: boolean;
    showProgress(leaveActive?: boolean): void;
    /** Note: also re-enables the button, so call it before setParams. */
    hideProgress(): void;
    onClick(cb: () => void): void;
    offClick(cb: () => void): void;
  };
}

export type InvoiceStatus = "paid" | "cancelled" | "failed" | "pending";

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
  /** Vibration feedback; a no-op outside Telegram and on old clients. */
  haptic: (kind: Haptic) => void;
  /** Native confirm (Telegram popup, else window.confirm). */
  confirm: (message: string) => Promise<boolean>;
}

export type Haptic = "success" | "error" | "warning" | "tap";

const TelegramContext = createContext<TelegramContextValue | null>(null);

// Grafit page background per theme (globals.css --g-bg). Read from the
// computed token when possible so the two can't drift; these are fallbacks.
const BG_FALLBACK = { dark: "#0B0C10", light: "#F6F7F9" } as const;

/**
 * Follow Telegram's colorScheme with Grafit's light/dark tokens (not raw
 * themeParams, so the Mini App matches the design). Deliberately does not
 * write localStorage "theme": that is the website's own choice.
 */
function applyTelegramTheme(wa: WebApp) {
  const dark = wa.colorScheme !== "light";
  const root = document.documentElement;
  root.classList.toggle("dark", dark);
  window.dispatchEvent(new Event("grafit-theme"));
  const token = getComputedStyle(root).getPropertyValue("--g-bg").trim();
  const bg = /^#[0-9a-f]{6}$/i.test(token) ? token : BG_FALLBACK[dark ? "dark" : "light"];
  try {
    if (typeof wa.setHeaderColor === "function") wa.setHeaderColor(bg);
    if (typeof wa.setBackgroundColor === "function") wa.setBackgroundColor(bg);
  } catch {
    /* old client: unsupported color API */
  }
}

/**
 * Light/dark from the theme Telegram passes in the launch URL hash, readable
 * before the SDK loads — so a dark client doesn't sit on a light page while
 * telegram-web-app.js arrives. null when the hash has no usable theme.
 */
function darkFromHash(): boolean | null {
  try {
    const raw = new URLSearchParams(location.hash.slice(1)).get("tgWebAppThemeParams");
    const theme = raw ? (JSON.parse(raw) as { bg_color?: unknown }) : null;
    const m = typeof theme?.bg_color === "string" ? /^#([0-9a-f]{6})$/i.exec(theme.bg_color) : null;
    if (!m) return null;
    const n = parseInt(m[1]!, 16);
    // Perceived luminance of bg_color.
    return 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255) < 128;
  } catch {
    return null;
  }
}

export function TelegramProvider({ children }: { children: React.ReactNode }) {
  const [status, setStatus] = useState<Status>("loading");
  const [webApp, setWebApp] = useState<WebApp | null>(null);

  useEffect(() => {
    const dark = darkFromHash();
    if (dark === null) return;
    document.documentElement.classList.toggle("dark", dark);
    window.dispatchEvent(new Event("grafit-theme"));
  }, []);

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
    // A downward drag at the top of a long step must scroll, not close the app.
    try {
      if (wa.isVersionAtLeast?.("7.7")) wa.disableVerticalSwipes?.();
    } catch {
      /* old client */
    }
    applyTelegramTheme(wa);
    setWebApp(wa);
    setStatus("ready");
  }, []);

  useEffect(() => {
    if (!webApp) return;
    const onTheme = () => applyTelegramTheme(webApp);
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

  const haptic = useCallback(
    (kind: Haptic) => {
      const h = webApp?.HapticFeedback;
      if (!h) return;
      try {
        if (kind === "tap") h.impactOccurred("light");
        else h.notificationOccurred(kind);
      } catch {
        // Old clients throw on unsupported methods: feedback is optional.
      }
    },
    [webApp]
  );

  const confirm = useCallback(
    (message: string) =>
      new Promise<boolean>((resolve) => {
        if (webApp?.showConfirm && webApp.isVersionAtLeast?.("6.2")) {
          try {
            return webApp.showConfirm(message, resolve);
          } catch {
            // fall through to the browser dialog
          }
        }
        resolve(window.confirm(message));
      }),
    [webApp]
  );

  const value = useMemo(
    () => ({ status, initData, webApp, tgFetch, haptic, confirm }),
    [status, initData, webApp, tgFetch, haptic, confirm]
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
        className="flex min-h-dvh flex-col bg-bg text-ink pt-[calc(var(--tg-safe-area-inset-top,env(safe-area-inset-top,0px))+var(--tg-content-safe-area-inset-top,0px))] pb-[calc(var(--tg-safe-area-inset-bottom,env(safe-area-inset-bottom,0px))+var(--tg-content-safe-area-inset-bottom,0px))] pl-[var(--tg-safe-area-inset-left,env(safe-area-inset-left,0px))] pr-[var(--tg-safe-area-inset-right,env(safe-area-inset-right,0px))]"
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

/**
 * While `dirty` (a typed answer): Telegram asks before
 * closing the Mini App, so a stray swipe doesn't throw the draft away.
 */
export function useClosingConfirmation(dirty: boolean) {
  const { webApp } = useTelegram();
  useEffect(() => {
    if (!webApp || !dirty) return;
    try {
      webApp.enableClosingConfirmation?.();
    } catch {
      return;
    }
    return () => {
      try {
        webApp.disableClosingConfirmation?.();
      } catch {
        // optional API
      }
    };
  }, [webApp, dirty]);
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
    main.setParams({ text: label, is_visible: true, is_active: !disabled && !busy });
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
      aria-busy={busy || undefined}
      className="btn p lg w-full text-[15px] font-semibold"
    >
      {busy && <span className="spin border-primary-foreground/35 border-t-primary-foreground" aria-hidden />}
      {busy ? "Yuborilmoqda…" : label}
    </button>
  );
}

/** Send a link to someone: Telegram's own chat picker. */
export function shareLink(webApp: WebApp | null, url: string, text: string): void {
  const share = `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}`;
  try {
    if (webApp?.openTelegramLink) return webApp.openTelegramLink(share);
  } catch {
    /* old client */
  }
  window.open(share, "_blank", "noopener");
}

/**
 * Ask once to let the bot write to this user (results, new students to
 * check). Someone who came by a link has never pressed /start, so the bot
 * couldn't reach them. Telegram skips the popup when it is already allowed.
 */
export function askWriteAccess(webApp: WebApp | null): void {
  try {
    if (webApp?.isVersionAtLeast?.("6.9")) webApp.requestWriteAccess?.();
  } catch {
    /* old client or already asked */
  }
}
