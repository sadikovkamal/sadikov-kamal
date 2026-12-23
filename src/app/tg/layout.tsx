import type { Metadata } from "next";
import { TabBar } from "./tab-bar";
import { TelegramProvider } from "./telegram-provider";

// Telegram Mini App shell. Keep this tree light: no Tiptap, MathLive,
// CodeMirror, recharts or admin components (Stage 4.2.2).
// The SDK script loads inside TelegramProvider via next/script
// (afterInteractive): `beforeInteractive` is only allowed in the root
// layout, which would ship telegram-web-app.js to every page.

export const metadata: Metadata = {
  title: "Sadikov Kamal",
  robots: { index: false, follow: false },
};

export default function TelegramLayout({ children }: { children: React.ReactNode }) {
  return (
    <TelegramProvider>
      {children}
      <TabBar />
    </TelegramProvider>
  );
}
