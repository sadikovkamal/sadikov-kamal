import Link from "next/link";
import {
  ArrowRight,
  ArrowUpRight,
  BookOpenCheck,
  Camera,
  CircleCheckBig,
  LineChart,
  Send,
  Sigma,
} from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { ThemeToggle } from "@/components/theme/theme-toggle";
import { HeroFigure } from "./_landing/hero-figure";

// Bot deep link. Without a configured bot the CTA scrolls to "how it works".
const botUser = process.env.TELEGRAM_BOT_USERNAME?.replace(/^@/, "");
const BOT_URL = botUser ? `https://t.me/${botUser}` : "#qanday";

const NAV = [
  { href: "#kurslar", label: "Yo'nalishlar" },
  { href: "#qanday", label: "Qanday ishlaydi" },
  { href: "#imkoniyatlar", label: "Imkoniyatlar" },
  { href: "#ustoz", label: "Ustoz haqida" },
];

const TRACKS = [
  {
    grade: "5–7 sinf",
    tone: "brand" as const,
    title: "Olimpiadaga birinchi qadam",
    text: "Mantiq, sonlar nazariyasi asoslari, kombinatorika va geometriyaga kirish.",
    art: (
      <svg viewBox="0 0 120 110" className="h-28 w-auto" aria-hidden>
        <path d="M10 100 L60 10 L110 100 Z" fill="none" stroke="currentColor" strokeWidth="2.5" className="text-accent-brand animate-draw" style={{ "--len": 330 } as React.CSSProperties} />
        <circle cx="60" cy="70" r="28" fill="none" stroke="var(--gold)" strokeWidth="2" className="animate-draw" style={{ "--len": 180, "--i": 2 } as React.CSSProperties} />
      </svg>
    ),
  },
  {
    grade: "8–9 sinf",
    tone: "gold" as const,
    title: "Algebra va tengsizliklar",
    text: "Viloyat va respublika bosqichi uchun: AM-GM, Koshi–Shvarts, funksional tenglamalar.",
    art: (
      <svg viewBox="0 0 140 110" className="h-28 w-auto" aria-hidden>
        <path d="M10 100 H130 M70 5 V105" stroke="var(--gold)" strokeWidth="1.5" />
        <path d="M10 100 C40 100 50 10 70 10 S100 100 130 100" fill="none" stroke="currentColor" strokeWidth="2.5" className="text-accent-brand animate-draw" style={{ "--len": 300 } as React.CSSProperties} />
      </svg>
    ),
  },
  {
    grade: "10–11 sinf",
    tone: "success" as const,
    title: "Geometriya va isbot san'ati",
    text: "Aylanalar, o'xshashlik, vektorlar va xalqaro olimpiada masalalari.",
    art: (
      <svg viewBox="0 0 120 110" className="h-28 w-auto" aria-hidden>
        <circle cx="60" cy="55" r="45" fill="none" stroke="var(--gold)" strokeWidth="2" className="animate-draw" style={{ "--len": 290 } as React.CSSProperties} />
        <path d="M20 75 L60 10 L100 75 Z" fill="none" stroke="currentColor" strokeWidth="2" className="text-accent-brand animate-draw" style={{ "--len": 260, "--i": 2 } as React.CSSProperties} />
      </svg>
    ),
  },
];

const TONES = {
  brand: { chip: "bg-accent-brand-soft text-accent-brand-strong", art: "bg-accent-brand-soft/70" },
  gold: { chip: "bg-gold-soft text-gold-strong", art: "bg-gold-soft/70" },
  success: { chip: "bg-success-soft text-success", art: "bg-success-soft/70" },
};

const STEPS = [
  { title: "Taklif havolasi", text: "Ustozdan havola olasiz va Telegram bot orqali guruhga qo'shilasiz." },
  { title: "Qadam-baqadam dars", text: "Matn, video va formulalar — telefoningizda, surib o'tiladi." },
  { title: "Test va yechim", text: "Test darhol tekshiriladi, masala yechimini rasm bilan yuborasiz." },
  { title: "Baho va izoh", text: "Ustoz baholaydi va izoh qoldiradi — natija “Baholarim”da." },
];

const FEATURES = [
  { icon: Sigma, title: "Formulalar daftardagidek", text: "Har bir ifoda KaTeX bilan aniq va chiroyli chiqadi — telefon ekranida ham." },
  { icon: BookOpenCheck, title: "Olimpiada masalalari bazasi", text: "Mavzu, manba, yosh toifasi va metod bo'yicha tartiblangan masalalar." },
  { icon: CircleCheckBig, title: "Darhol tekshiriladigan testlar", text: "Javob berishingiz bilan to'g'ri-noto'g'riligi va izoh ko'rinadi." },
  { icon: Camera, title: "Yechimni rasm bilan yuborish", text: "Daftardagi yechimni 1–5 ta rasm qilib yuborasiz, ustoz tekshiradi." },
  { icon: LineChart, title: "Shaffof progress", text: "Har kurs bo'yicha foiz, ballar va muddatlar bir joyda." },
  { icon: Send, title: "Hammasi Telegram ichida", text: "Alohida ilova o'rnatish shart emas — bot va Mini App yetarli." },
];

export default function Home() {
  return (
    <div className="flex min-h-screen flex-col">
      <a
        href="#asosiy"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-card focus:px-4 focus:py-2 focus:ring-2 focus:ring-ring"
      >
        Asosiy kontentga o&apos;tish
      </a>

      <header className="sticky top-0 z-40 border-b bg-background/80 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-5 sm:px-8">
          <Link href="/" aria-label="Sadikov Kamal — bosh sahifa" className="shrink-0">
            <Logo markClassName="size-8" textClassName="hidden text-[22px] sm:inline" />
          </Link>
          <nav aria-label="Bo'limlar" className="hidden items-center gap-7 text-sm md:flex">
            {NAV.map((n) => (
              <a key={n.href} href={n.href} className="text-muted-foreground transition-colors hover:text-foreground">
                {n.label}
              </a>
            ))}
          </nav>
          <div className="flex items-center gap-2">
            <ThemeToggle compact />
            <Link
              href="/login"
              className="inline-flex h-9 items-center rounded-[10px] px-3 text-sm font-medium transition-colors hover:bg-muted"
            >
              Kirish
            </Link>
            <a
              href={BOT_URL}
              className="hidden h-9 items-center gap-1.5 rounded-[10px] bg-primary px-4 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90 sm:inline-flex"
            >
              Botga qo&apos;shilish
            </a>
          </div>
        </div>
      </header>

      <main id="asosiy" className="flex-1">
        {/* Hero */}
        <section className="paper-grid relative overflow-hidden border-b">
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top_left,transparent_30%,var(--background)_75%)]"
          />
          <div className="relative mx-auto grid max-w-6xl items-center gap-14 px-5 pb-20 pt-16 sm:px-8 md:pt-24 lg:grid-cols-[1.1fr_0.9fr] lg:pb-28">
            <div className="space-y-7">
              <p className="animate-rise inline-flex items-center gap-2 rounded-full border bg-card px-3 py-1.5 font-mono text-xs text-gold-strong">
                <span className="size-1.5 rounded-full bg-gold" aria-hidden />
                Olimpiada · DTM · Prezident maktablari
              </p>
              <h1
                className="animate-rise font-display text-[52px] leading-[0.95] tracking-tight sm:text-7xl lg:text-[84px]"
                style={{ "--i": 1 } as React.CSSProperties}
              >
                Matematikani <em className="text-accent-brand">tushunib</em> o&apos;rganing —{" "}
                <em className="text-gold">isbot</em>gacha.
              </h1>
              <p
                className="animate-rise max-w-xl text-lg leading-relaxed text-muted-foreground"
                style={{ "--i": 2 } as React.CSSProperties}
              >
                Sadikov Kamal kurslari: qadam-baqadam darslar, olimpiada masalalari, darhol
                tekshiriladigan testlar va ustoz baholaydigan yechimlar — barchasi Telegram ichida.
              </p>
              <div className="animate-rise flex flex-wrap gap-3" style={{ "--i": 3 } as React.CSSProperties}>
                <a
                  href={BOT_URL}
                  className="group inline-flex h-12 items-center gap-2 rounded-xl bg-primary px-6 font-semibold text-primary-foreground shadow-[0_12px_30px_-14px_var(--primary)] transition-all hover:-translate-y-0.5 hover:bg-primary/90"
                >
                  Telegram&apos;da boshlash
                  <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" aria-hidden />
                </a>
                <a
                  href="#kurslar"
                  className="inline-flex h-12 items-center rounded-xl border border-input bg-card px-6 font-medium transition-colors hover:bg-muted"
                >
                  Yo&apos;nalishlarni ko&apos;rish
                </a>
              </div>
              <dl className="animate-rise flex flex-wrap gap-x-10 gap-y-4 pt-2" style={{ "--i": 4 } as React.CSSProperties}>
                {[
                  ["5–11", "sinflar uchun"],
                  ["4 tur", "matn, video, test, masala"],
                  ["1 joy", "Telegram ichida"],
                ].map(([v, l]) => (
                  <div key={l}>
                    <dt className="sr-only">{l}</dt>
                    <dd className="font-display text-4xl leading-none">{v}</dd>
                    <dd className="mt-1 text-[13px] text-muted-foreground">{l}</dd>
                  </div>
                ))}
              </dl>
            </div>
            <HeroFigure />
          </div>
        </section>

        {/* Schools strip */}
        <section aria-label="Ustoz dars bergan maktablar" className="border-b bg-card">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-10 gap-y-3 px-5 py-6 text-sm text-muted-foreground sm:px-8">
            <span className="font-mono text-[11px] uppercase tracking-[0.16em]">Ustoz dars bergan maktablar</span>
            <span>Prezident maktabi</span>
            <span>Al-Xorazmiy nomidagi maktab</span>
            <span>Ixtisoslashtirilgan maktablar</span>
          </div>
        </section>

        {/* Tracks */}
        <section id="kurslar" className="mx-auto max-w-6xl scroll-mt-20 space-y-10 px-5 py-20 sm:px-8 md:py-28">
          <div className="flex flex-wrap items-end justify-between gap-6">
            <div>
              <p className="mb-3 font-mono text-xs uppercase tracking-[0.16em] text-gold-strong">Yo&apos;nalishlar</p>
              <h2 className="font-display text-5xl leading-none md:text-6xl">
                Daraja bo&apos;yicha <em>kurslar</em>
              </h2>
            </div>
            <p className="max-w-sm leading-relaxed text-muted-foreground">
              Har kurs boblar → bosqichlar → qadamlarga bo&apos;lingan. Matn, video, test va masala
              aralash keladi.
            </p>
          </div>
          <div className="grid gap-5 md:grid-cols-3">
            {TRACKS.map((t, i) => (
              <article
                key={t.title}
                className="surface-card lift animate-rise flex flex-col overflow-hidden"
                style={{ "--i": i } as React.CSSProperties}
              >
                <div className={`flex h-44 items-center justify-center ${TONES[t.tone].art}`}>{t.art}</div>
                <div className="flex flex-1 flex-col gap-3 p-6">
                  <span className={`w-fit rounded-full px-2.5 py-0.5 text-xs font-medium ${TONES[t.tone].chip}`}>
                    {t.grade}
                  </span>
                  <h3 className="text-xl font-semibold tracking-tight">{t.title}</h3>
                  <p className="text-[15px] leading-relaxed text-muted-foreground">{t.text}</p>
                </div>
              </article>
            ))}
          </div>
        </section>

        {/* How it works */}
        <section id="qanday" className="scroll-mt-20 border-y bg-card">
          <div className="mx-auto max-w-6xl space-y-12 px-5 py-20 sm:px-8 md:py-24">
            <h2 className="font-display text-5xl leading-none md:text-6xl">
              Qanday <em>ishlaydi</em>
            </h2>
            <ol className="grid gap-8 sm:grid-cols-2 lg:grid-cols-4">
              {STEPS.map((s, i) => (
                <li key={s.title} className="space-y-2 border-t-2 border-primary pt-5">
                  <span className="font-display text-4xl text-gold">{String(i + 1).padStart(2, "0")}</span>
                  <h3 className="text-lg font-semibold">{s.title}</h3>
                  <p className="text-[15px] leading-relaxed text-muted-foreground">{s.text}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* Features */}
        <section id="imkoniyatlar" className="mx-auto max-w-6xl scroll-mt-20 space-y-10 px-5 py-20 sm:px-8 md:py-28">
          <h2 className="font-display text-5xl leading-none md:text-6xl">
            O&apos;quvchi uchun <em>hammasi</em> tayyor
          </h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map(({ icon: Icon, title, text }) => (
              <div key={title} className="surface-card lift space-y-3 p-6">
                <span className="inline-flex size-11 items-center justify-center rounded-xl bg-accent-brand-soft text-accent-brand">
                  <Icon className="size-5" aria-hidden />
                </span>
                <h3 className="text-lg font-semibold">{title}</h3>
                <p className="text-[15px] leading-relaxed text-muted-foreground">{text}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Teacher */}
        <section id="ustoz" className="scroll-mt-20 bg-[#161b2e] text-[#eee9dd]">
          <div className="mx-auto grid max-w-6xl items-center gap-12 px-5 py-20 sm:px-8 md:grid-cols-[0.8fr_1.2fr] md:py-28">
            <div className="relative mx-auto aspect-square w-full max-w-sm">
              <svg viewBox="0 0 300 300" className="size-full" aria-hidden>
                <circle cx="150" cy="150" r="120" fill="none" stroke="#2b3350" strokeWidth="1.5" />
                <circle cx="150" cy="150" r="80" fill="none" stroke="#2b3350" strokeWidth="1.5" />
                <path d="M50 230 L150 40 L250 230 Z" fill="none" stroke="#8fb0f0" strokeWidth="2" className="animate-draw" style={{ "--len": 700 } as React.CSSProperties} />
                <path d="M150 40 V230" stroke="#d9ae5b" strokeWidth="1.5" strokeDasharray="6 6" />
                <circle cx="150" cy="150" r="5" fill="#d9ae5b" className="animate-float" />
              </svg>
              <div className="absolute inset-0 flex items-center justify-center">
                <span className="font-display text-8xl italic text-[#d9ae5b]">sk</span>
              </div>
            </div>
            <div className="space-y-6">
              <p className="font-mono text-xs uppercase tracking-[0.16em] text-[#d9ae5b]">Ustoz haqida</p>
              <h2 className="font-display text-6xl leading-none md:text-7xl">
                Sadikov <em className="text-[#d9ae5b]">Kamal</em>
              </h2>
              <p className="max-w-xl text-lg leading-relaxed text-[#c9ccd6]">
                Matematika o&apos;qituvchisi. Prezident maktabi, Al-Xorazmiy nomidagi maktab va
                ixtisoslashtirilgan maktablarda dars berib, o&apos;quvchilarni olimpiadalarga
                tayyorlaydi. Shogirdlari viloyat bosqichida sovrinli o&apos;rinlarni muntazam
                egallab kelmoqda.
              </p>
              <ul className="flex flex-wrap gap-2 text-sm">
                {["Prezident maktabi", "Al-Xorazmiy maktabi", "Ixtisoslashtirilgan maktablar"].map((s) => (
                  <li key={s} className="rounded-full border border-[#333b57] px-3 py-1 text-[#c9ccd6]">
                    {s}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        {/* CTA */}
        <section className="mx-auto max-w-6xl px-5 py-20 sm:px-8 md:py-24">
          <div className="relative overflow-hidden rounded-[28px] bg-[#1e3a6e] px-8 py-14 text-white md:px-16">
            <div
              aria-hidden
              className="pointer-events-none absolute -right-20 -top-24 size-80 rounded-full bg-[#d9ae5b]/30 blur-3xl"
            />
            <div className="relative flex flex-wrap items-center justify-between gap-8">
              <div className="max-w-xl space-y-3">
                <h2 className="font-display text-5xl leading-none">Bugun birinchi masalani yeching.</h2>
                <p className="text-lg text-[#c9d4ec]">Ustozingizdan taklif havolasini oling yoki botni oching.</p>
              </div>
              <a
                href={BOT_URL}
                className="group inline-flex h-14 items-center gap-2 rounded-xl bg-[#d9ae5b] px-7 font-semibold text-[#161b2e] transition-all hover:-translate-y-0.5 hover:bg-[#e3bd72]"
              >
                Botni ochish
                <ArrowUpRight className="size-4 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" aria-hidden />
              </a>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-5 py-8 text-sm text-muted-foreground sm:px-8">
          <Logo markClassName="size-6" textClassName="text-base text-foreground" />
          <div className="flex items-center gap-6">
            <Link href="/login" className="hover:text-foreground">
              O&apos;qituvchilar uchun kirish
            </Link>
            <span className="font-mono text-xs">© 2026 Sadikov Kamal</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
