"use client";

import Script from "next/script";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type CSSProperties,
} from "react";

/** The slice of window.Telegram.WebApp this app uses. */
interface WebApp {
  initData: string;
  themeParams: Record<string, string | undefined>;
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

// Telegram theme key -> app design token (globals.css). Unset keys keep
// the app's default, so the page still renders outside Telegram.
const THEME_TOKENS: Record<string, string[]> = {
  bg_color: ["--background"],
  text_color: ["--foreground", "--card-foreground"],
  hint_color: ["--muted-foreground"],
  link_color: ["--accent-brand"],
  button_color: ["--primary"],
  button_text_color: ["--primary-foreground"],
  secondary_bg_color: ["--secondary", "--muted"],
  section_bg_color: ["--card"],
  section_separator_color: ["--border"],
  destructive_text_color: ["--destructive"],
};

function themeStyle(theme: WebApp["themeParams"]): CSSProperties {
  const style: Record<string, string> = {};
  for (const [key, tokens] of Object.entries(THEME_TOKENS)) {
    const color = theme[key];
    if (color) for (const t of tokens) style[t] = color;
  }
  return style as CSSProperties;
}

export function TelegramProvider({ children }: { children: React.ReactNode }) {
  const [status, setStatus] = useState<Status>("loading");
  const [webApp, setWebApp] = useState<WebApp | null>(null);
  const [style, setStyle] = useState<CSSProperties>({});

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
    setStyle(themeStyle(wa.themeParams));
    setWebApp(wa);
    setStatus("ready");
  }, []);

  useEffect(() => {
    if (!webApp) return;
    const onTheme = () => setStyle(themeStyle(webApp.themeParams));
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
      <div style={style} className="min-h-dvh bg-background text-foreground">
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
