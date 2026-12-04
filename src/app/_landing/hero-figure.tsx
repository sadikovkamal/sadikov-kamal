/**
 * Landing hero illustration: a problem card as it looks in the Mini App,
 * a parabola being drawn, and a floating progress badge. Static markup +
 * CSS animations (globals.css), so no client JS.
 */
export function HeroFigure() {
  return (
    <div className="relative mx-auto h-[440px] w-full max-w-[480px] sm:h-[480px]" aria-hidden>
      <div className="animate-rise absolute inset-x-0 top-4 bottom-10 ml-6 flex flex-col gap-4 rounded-3xl border bg-card p-6 shadow-[0_40px_80px_-40px_rgb(22_27_46/0.45)] sm:p-7" style={{ "--i": 2 } as React.CSSProperties}>
        <div className="flex items-center justify-between gap-3">
          <span className="font-mono text-xs text-muted-foreground">P0001204 · Algebra</span>
          <span className="rounded-full bg-gold-soft px-2.5 py-0.5 text-xs text-gold-strong">Viloyat bosqichi</span>
        </div>
        <p className="text-[17px] leading-relaxed">
          Musbat <i className="font-display text-xl">a, b, c</i> sonlar uchun{" "}
          <i className="font-display text-xl">a + b + c = 3</i>. Isbotlang:
        </p>
        <p className="text-center font-display text-3xl italic">a² + b² + c² + abc ≥ 4</p>
        <svg viewBox="0 0 320 140" className="h-32 w-full">
          <path d="M16 124 H304" stroke="var(--border)" strokeWidth="1.5" />
          <path d="M160 10 V124" stroke="var(--border)" strokeWidth="1.5" />
          <path
            d="M40 124 Q160 -24 280 124"
            fill="none"
            stroke="var(--accent-brand)"
            strokeWidth="2.5"
            strokeLinecap="round"
            className="animate-draw"
            style={{ "--len": 340, "--i": 4 } as React.CSSProperties}
          />
          <path d="M160 50 V124" stroke="var(--gold)" strokeWidth="1.5" strokeDasharray="4 4" />
          <circle cx="160" cy="50" r="5" fill="var(--gold)" className="animate-float" />
        </svg>
        <div className="mt-auto grid grid-cols-2 gap-2 text-[13px]">
          <span className="flex h-10 items-center justify-center rounded-[10px] bg-muted">Yechim yuborish</span>
          <span className="flex h-10 items-center justify-center rounded-[10px] bg-primary text-primary-foreground">Keyingi qadam</span>
        </div>
      </div>
      <div className="animate-float absolute bottom-0 left-0 flex items-center gap-3 rounded-2xl bg-[#161b2e] px-4 py-3 text-[#eee9dd] shadow-[0_20px_40px_-20px_rgb(0_0_0/0.6)]">
        <svg width="40" height="40" viewBox="0 0 40 40">
          <circle cx="20" cy="20" r="16" stroke="#2b3350" strokeWidth="5" fill="none" />
          <circle
            cx="20"
            cy="20"
            r="16"
            stroke="#d9ae5b"
            strokeWidth="5"
            fill="none"
            strokeLinecap="round"
            strokeDasharray="70 101"
            transform="rotate(-90 20 20)"
          />
        </svg>
        <div>
          <p className="text-[13px] font-semibold">Bugungi progress</p>
          <p className="text-xs text-[#a3a8b8]">7 / 10 qadam bajarildi</p>
        </div>
      </div>
      <div className="animate-float absolute -right-1 top-0 rounded-xl border bg-card px-3 py-2 text-xs shadow-lg [animation-delay:1.5s]">
        <span className="font-semibold text-success">✓ To&apos;g&apos;ri</span>
        <span className="text-muted-foreground"> · +5 ball</span>
      </div>
    </div>
  );
}
