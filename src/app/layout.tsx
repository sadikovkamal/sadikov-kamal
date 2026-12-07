import type { Metadata, Viewport } from "next";
import {
  Inter,
  Inter_Tight,
  JetBrains_Mono,
  STIX_Two_Text,
} from "next/font/google";
import "./globals.css";

// KaTeX + highlight.js CSS are imported only in the route segments that
// render problem markdown (src/app/admin/problems/layout.tsx etc.), so the
// landing and login pages don't pay for them.

// Grafit type system: Inter — UI, Inter Tight — headings,
// JetBrains Mono — codes & labels, STIX Two — formulas.
const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin", "cyrillic"],
  display: "swap",
});

const interTight = Inter_Tight({
  variable: "--font-inter-tight",
  subsets: ["latin", "cyrillic"],
  weight: ["500", "600", "700"],
  display: "swap",
});

const jetbrains = JetBrains_Mono({
  variable: "--font-jetbrains",
  subsets: ["latin", "cyrillic"],
  weight: ["400", "500"],
  display: "swap",
});

const stix = STIX_Two_Text({
  variable: "--font-stix",
  subsets: ["latin"],
  style: ["normal", "italic"],
  display: "swap",
});

export const metadata: Metadata = {
  title: "Sadikov Kamal — matematika o'qituvchisi",
  description:
    "Matematika o'qituvchisi. Prezident maktabi, Al-Xorazmiy nomidagi maktab va ixtisoslashtirilgan maktablarda dars berib, o'quvchilarni olimpiadalarga tayyorlaydi.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#0B0C10" },
    { media: "(prefers-color-scheme: light)", color: "#F6F7F9" },
  ],
};

// Runs before paint: applies the saved theme (dark is the default Grafit
// theme) so there is no light/dark flash. Keep in sync with
// src/components/theme.tsx. In the Telegram Mini App the launch hash
// carries themeParams, so the bg colour decides dark/light instead.
const THEME_SCRIPT = `(function(){try{var d=document.documentElement;var h=location.hash||'';var m=h.match(/tgWebAppThemeParams=([^&]+)/);if(m){var p=JSON.parse(decodeURIComponent(m[1]));var c=(p.bg_color||'').replace('#','');if(c.length===6){var r=parseInt(c.slice(0,2),16),g=parseInt(c.slice(2,4),16),b=parseInt(c.slice(4,6),16);d.classList.toggle('dark',(0.299*r+0.587*g+0.114*b)<128);return}}var t=localStorage.getItem('theme');if(t==='light'){d.classList.remove('dark')}else{d.classList.add('dark')}}catch(e){}})();`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="uz"
      suppressHydrationWarning
      className={`${inter.variable} ${interTight.variable} ${jetbrains.variable} ${stix.variable} dark h-full antialiased`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="min-h-full flex flex-col bg-bg text-ink">
        {children}
      </body>
    </html>
  );
}
