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
  /** "light" | "dark" — Telegram's own verdict on the active theme. */
  colorScheme?: "light" | "dark";
  ready(): void;
  expand(): void;
  close(): void;
  isVersionAtLeast?(version: string): boolean;
  enableClosingConfirmation?(): void;
  disableClosingConfirmation?(): void;
  /** Bot API 7.7+: stop a downward drag from minimizing the app. */
  disableVerticalSwipes?(): void;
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

// Telegram theme key -> app design token (globals.css). Unset keys keep
// the app's default, so the page still renders outside Telegram.
// Page = secondary_bg_color, cards = section_bg_color: Telegram's own
// list-screen pairing, so cards stay visible on themes where bg_color and
// section_bg_color are the same white.
const THEME_TOKENS: Record<string, string[]> = {
  text_color: ["--foreground", "--card-foreground", "--secondary-foreground", "--popover-foreground"],
  hint_color: ["--muted-foreground"],
  link_color: ["--accent-brand"],
  button_color: ["--primary"],
  button_text_color: ["--primary-foreground"],
  section_separator_color: ["--border"],
  destructive_text_color: ["--destructive"],
};

function isDark(theme: WebApp["themeParams"], scheme?: string): boolean {
  if (scheme === "dark" || scheme === "light") return scheme === "dark";
  const m = /^#([0-9a-f]{6})$/i.exec(theme.bg_color ?? "");
  if (!m) return false;
  const n = parseInt(m[1]!, 16);
  // Perceived luminance of bg_color.
  return 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255) < 128;
}

function themeVars(theme: WebApp["themeParams"]): Record<string, string> {
  const vars: Record<string, string> = {};
  for (const [key, tokens] of Object.entries(THEME_TOKENS)) {
    const color = theme[key];
    if (color) for (const t of tokens) vars[t] = color;
  }
  const page = theme.secondary_bg_color ?? theme.bg_color;
  const card = theme.section_bg_color ?? theme.bg_color;
  if (page) vars["--background"] = page;
  if (card) vars["--card"] = vars["--popover"] = card;
  // Telegram has no third surface color: tint the card with the text color
  // so tracks, skeletons and secondary buttons show on page and card alike.
  if (card && theme.text_color) {
    vars["--muted"] = vars["--secondary"] = `color-mix(in srgb, ${theme.text_color} 10%, ${card})`;
    vars["--input"] = `color-mix(in srgb, ${theme.text_color} 22%, ${card})`;
  }
  return vars;
}

/**
 * Put the Telegram theme on <html>: the tokens, the `.dark` class (so the
 * unmapped tokens and `dark:` variants follow) and `color-scheme` (native
 * selects, scrollbars). Returns the undo for unmount.
 */
function applyTheme(theme: WebApp["themeParams"], scheme?: string): () => void {
  const root = document.documentElement;
  const vars = themeVars(theme);
  const dark = isDark(theme, scheme);
  for (const [k, v] of Object.entries(vars)) root.style.setProperty(k, v);
  root.classList.toggle("dark", dark);
  root.style.colorScheme = dark ? "dark" : "light";
  return () => {
    for (const k of Object.keys(vars)) root.style.removeProperty(k);
    root.classList.remove("dark");
    root.style.colorScheme = "";
  };
}

/** Theme Telegram passes in the launch URL hash, readable before the SDK loads. */
function themeFromHash(): WebApp["themeParams"] | null {
  try {
    const raw = new URLSearchParams(location.hash.slice(1)).get("tgWebAppThemeParams");
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === "object" ? (parsed as WebApp["themeParams"]) : null;
  } catch {
    return null;
  }
}

export function TelegramProvider({ children }: { children: React.ReactNode }) {
  const [status, setStatus] = useState<Status>("loading");
  const [webApp, setWebApp] = useState<WebApp | null>(null);
  const undoTheme = useRef<(() => void) | null>(null);
  const setTheme = useCallback((theme: WebApp["themeParams"], scheme?: string) => {
    undoTheme.current?.();
    undoTheme.current = applyTheme(theme, scheme);
  }, []);

  // Before the SDK script arrives: theme from the launch hash, so a dark
  // client doesn't sit on a white page while telegram-web-app.js loads.
  useEffect(() => {
    const early = themeFromHash();
    if (early && !undoTheme.current) setTheme(early);
    return () => {
      undoTheme.current?.();
      undoTheme.current = null;
    };
  }, [setTheme]);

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
    if (wa.isVersionAtLeast?.("7.7")) wa.disableVerticalSwipes?.();
    setTheme(wa.themeParams, wa.colorScheme);
    setWebApp(wa);
    setStatus("ready");
  }, [setTheme]);

  useEffect(() => {
    if (!webApp) return;
    const onTheme = () => setTheme(webApp.themeParams, webApp.colorScheme);
    webApp.onEvent("themeChanged", onTheme);
    return () => webApp.offEvent("themeChanged", onTheme);
  }, [webApp, setTheme]);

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
        className="flex min-h-dvh flex-col bg-background text-foreground pt-[calc(var(--tg-safe-area-inset-top,env(safe-area-inset-top,0px))+var(--tg-content-safe-area-inset-top,0px))] pb-[calc(var(--tg-safe-area-inset-bottom,env(safe-area-inset-bottom,0px))+var(--tg-content-safe-area-inset-bottom,0px))] pl-[var(--tg-safe-area-inset-left,env(safe-area-inset-left,0px))] pr-[var(--tg-safe-area-inset-right,env(safe-area-inset-right,0px))]"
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
 * While `dirty` (picked photos, a typed answer): Telegram asks before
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
      className="w-full rounded-lg bg-primary px-4 py-3 text-primary-foreground disabled:opacity-40"
    >
      {busy ? "Yuborilmoqda…" : label}
    </button>
  );
}
