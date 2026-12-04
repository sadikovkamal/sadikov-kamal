import Link from "next/link";
import { Logo } from "@/components/brand/logo";

/**
 * Split-screen frame for /login and /set-password: the form on paper,
 * a night-ink panel with a geometry "problem of the day" on the right
 * (hidden below lg).
 */
export function AuthShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      <div className="flex flex-col justify-between gap-10 px-6 py-8 sm:px-12 lg:px-16">
        <Link href="/" aria-label="Sadikov Kamal — bosh sahifa" className="w-fit">
          <Logo />
        </Link>
        <main className="animate-rise mx-auto w-full max-w-sm">{children}</main>
        <p className="text-xs text-muted-foreground">
          O&apos;quvchilar Telegram bot orqali kiradi ·{" "}
          <Link href="/" className="underline underline-offset-4 hover:text-foreground">
            Bosh sahifa
          </Link>
        </p>
      </div>
      <aside
        aria-hidden
        className="relative hidden overflow-hidden bg-[#161b2e] text-[#eee9dd] lg:flex lg:flex-col lg:justify-end lg:p-16"
        style={{
          backgroundImage:
            "linear-gradient(#1e2538 1px,transparent 1px),linear-gradient(90deg,#1e2538 1px,transparent 1px)",
          backgroundSize: "40px 40px",
        }}
      >
        <svg viewBox="0 0 560 420" className="absolute left-1/2 top-16 w-[min(560px,90%)] -translate-x-1/2">
          <circle cx="280" cy="210" r="160" fill="none" stroke="#2f3958" strokeWidth="1.5" className="animate-draw" style={{ "--len": 1010 } as React.CSSProperties} />
          <path d="M150 304 L280 50 L410 304 Z" fill="none" stroke="#8fb0f0" strokeWidth="2" className="animate-draw" style={{ "--len": 830, "--i": 2 } as React.CSSProperties} />
          <path d="M280 50 L280 304" stroke="#d9ae5b" strokeWidth="1.5" strokeDasharray="6 6" />
          <circle cx="280" cy="210" r="4" fill="#d9ae5b" className="animate-float" />
          {[
            [280, 50, "A", 290, 42],
            [150, 304, "B", 124, 326],
            [410, 304, "C", 418, 326],
          ].map(([cx, cy, l, tx, ty]) => (
            <g key={l as string}>
              <circle cx={cx} cy={cy} r="4" fill="#eee9dd" />
              <text x={tx} y={ty} fill="#a3a8b8" fontSize="22" fontStyle="italic" style={{ fontFamily: "var(--font-display)" }}>
                {l}
              </text>
            </g>
          ))}
        </svg>
        <p className="relative mb-4 font-mono text-xs uppercase tracking-[0.16em] text-[#d9ae5b]">Kun masalasi</p>
        <p className="relative max-w-md font-display text-4xl leading-tight">
          Teng yonli uchburchakda balandlik, mediana va bissektrisa ustma-ust tushishini{" "}
          <em className="text-[#d9ae5b]">isbotlang</em>.
        </p>
      </aside>
    </div>
  );
}
