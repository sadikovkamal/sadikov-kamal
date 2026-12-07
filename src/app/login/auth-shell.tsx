import type { CSSProperties, ReactNode } from "react";
import Link from "next/link";
import { BrandMark } from "@/components/brand-mark";
import { ThemeToggle } from "@/components/theme";

/**
 * Shared Grafit auth layout (login, set-password): form column on the
 * left, a quiet geometry "proof" panel on the right from 1024px up.
 */
export function AuthShell({ children }: { children: ReactNode }) {
  return (
    <div className="grid min-h-dvh flex-1 lg:grid-cols-[minmax(0,600px)_minmax(0,1fr)]">
      <div className="safe-t safe-b flex min-w-0 flex-col gap-10 px-4 py-6 sm:px-10 sm:py-10 lg:border-r lg:border-line lg:px-[72px]">
        <div className="flex items-center justify-between gap-4">
          <Link
            href="/"
            className="flex items-center gap-2.5 text-ink"
            aria-label="Sadikov Kamal — bosh sahifa"
          >
            <BrandMark size={44} />
            <span className="disp text-base">Sadikov Kamal</span>
          </Link>
          <ThemeToggle className="max-sm:size-11" />
        </div>

        <main className="flex w-full max-w-[400px] flex-1 flex-col justify-center self-center sm:self-start">
          {children}
        </main>

        <p className="subtle text-[12.5px]">
          O&apos;quvchilar Telegram bot orqali kiradi ·{" "}
          <Link href="/" className="text-acc-ink hover:underline">
            Bosh sahifa
          </Link>
        </p>
      </div>

      <AuthArt />
    </div>
  );
}

/** Decorative right panel: isosceles triangle + "problem of the day". */
function AuthArt() {
  return (
    <aside
      className="relative hidden flex-col justify-center gap-6 overflow-hidden bg-s1 p-14 lg:flex"
      aria-hidden
    >
      <div className="gridpaper absolute inset-0 opacity-60" />
      <svg viewBox="0 0 840 260" className="relative block h-[220px] w-full">
        <path
          d="M40 220L420 30 800 220z"
          className="draw fill-acc-soft stroke-acc-ink"
          strokeWidth="2"
          style={{ "--len": 1300 } as CSSProperties}
        />
        <path d="M420 30V220" className="stroke-acc" strokeWidth="1.6" strokeDasharray="6 6" />
        <path d="M405 220v-15h15" className="stroke-ink3" fill="none" />
        <circle cx="420" cy="220" r="5" className="fill-bg stroke-acc-ink" strokeWidth="2" />
        <text x="432" y="130" className="fill-ink2 font-mono" fontSize="13">
          h = m = l
        </text>
      </svg>
      <div className="pane relative flex max-w-[560px] flex-col gap-2.5 px-6 py-5">
        <p className="cap acc">Namuna masala · geometriya</p>
        <p className="text-lg leading-[1.55] text-ink">
          Teng yonli uchburchakda asosga tushirilgan balandlik, mediana va
          bissektrisa ustma-ust tushishini isbotlang.
        </p>
      </div>
    </aside>
  );
}

/** Page title block used at the top of each auth form. */
export function AuthTitle({
  title,
  children,
}: {
  title: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-2">
      <h1 className="disp text-[28px] leading-tight sm:text-[36px]">{title}</h1>
      {children && <p className="muted">{children}</p>}
    </div>
  );
}
