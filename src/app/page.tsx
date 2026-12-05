import type { CSSProperties, ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { connection } from "next/server";
import { ArrowRight, BookOpen, Check, ListChecks, PenLine } from "lucide-react";
import { BrandMark } from "@/components/brand-mark";
import { ThemeToggle } from "@/components/theme";
import { LandingMenu, type LandingLink } from "./_public/landing-menu";

const NAV: LandingLink[] = [
  { href: "#platforma", label: "Platforma" },
  { href: "#qanday", label: "Qanday ishlaydi" },
  { href: "#ustoz", label: "Ustoz" },
];

const SCHOOLS = [
  "Prezident maktabi",
  "Al-Xorazmiy nomidagi maktab",
  "Ixtisoslashtirilgan maktablar",
];

/** Student flow — mirrors the bot's /help guide (src/lib/telegram/webhook.ts). */
const STEPS = [
  {
    title: "Taklif havolasi",
    text: "Ustozdan havola olasiz va Telegram bot orqali kursga qo'shilasiz.",
  },
  {
    title: "Qadam-baqadam dars",
    text: "Matn, video va formulalar telefoningizda — tugmalar yoki ekranni surish bilan o'tasiz.",
  },
  {
    title: "Test va masala",
    text: "Test javobi darhol tekshiriladi. Masala yechimini qog'ozga yozib, 1–5 ta rasm qilib yuborasiz.",
  },
  {
    title: "Baho va izoh",
    text: "Ustoz baholaydi — natija “Baholarim” bo'limida, xabari Telegram'da keladi.",
  },
];

const TG_LINK = { target: "_blank", rel: "noopener noreferrer" } as const;

export default async function Home() {
  // TELEGRAM_BOT_USERNAME is a runtime Worker secret, not a build-time
  // variable, so read it per request instead of baking it into the HTML.
  await connection();
  // Public bot link (same env as the invite links). Optional: without it
  // the Telegram CTAs fall back to the "how it works" section.
  const bot = process.env.TELEGRAM_BOT_USERNAME?.replace(/^@/, "");
  const botUrl = bot ? `https://t.me/${bot}` : null;

  return (
    <div className="flex min-h-screen flex-col overflow-x-clip">
      {/* ---------------- Header ---------------- */}
      <header className="safe-t sticky top-0 z-30 border-b border-line bg-bg/85 backdrop-blur-md">
        <div className="mx-auto flex h-[60px] max-w-[1200px] items-center gap-6 px-4 sm:px-6 lg:gap-8">
          <Link
            href="/"
            className="flex items-center gap-2.5 text-ink"
            aria-label="Sadikov Kamal — bosh sahifa"
          >
            <BrandMark />
            <span className="disp text-base tracking-[-0.01em]">Sadikov Kamal</span>
          </Link>

          <nav aria-label="Bo'limlar" className="hidden flex-1 gap-1 lg:flex">
            {NAV.map((l) => (
              <a key={l.href} href={l.href} className="btn sm g">
                {l.label}
              </a>
            ))}
          </nav>

          <div className="ml-auto flex items-center gap-2 lg:ml-0">
            <ThemeToggle className="max-md:size-11" />
            <Link href="/login" className="btn sm hidden md:inline-flex">
              Kirish
            </Link>
            {botUrl && (
              <a href={botUrl} {...TG_LINK} className="btn sm p hidden md:inline-flex">
                Telegram&apos;da boshlash
              </a>
            )}
            <LandingMenu links={NAV} botUrl={botUrl} />
          </div>
        </div>
      </header>

      <main className="flex-1">
        {/* ---------------- Hero ---------------- */}
        <section className="relative border-b border-line">
          <div
            className="gridpaper pointer-events-none absolute inset-0 opacity-55"
            style={{
              maskImage:
                "radial-gradient(ellipse 70% 80% at 70% 40%, black 30%, transparent 75%)",
              WebkitMaskImage:
                "radial-gradient(ellipse 70% 80% at 70% 40%, black 30%, transparent 75%)",
            }}
            aria-hidden
          />
          <div className="relative mx-auto grid max-w-[1200px] items-center gap-12 px-4 py-14 sm:px-6 sm:py-20 lg:grid-cols-2 lg:gap-14 lg:py-24">
            <div className="rise flex min-w-0 flex-col gap-6">
              <a
                href="#ustoz"
                className="inline-flex h-9 items-center gap-2 self-start sm:h-7 rounded-[7px] border border-line2 bg-s1 pr-1 pl-2.5 text-[12.5px] text-ink2 transition-colors hover:text-ink"
              >
                <span className="dot pulse text-ok" aria-hidden />
                Matematika · Olimpiada tayyorgarligi
                <span className="chip h-5" aria-hidden>
                  <ArrowRight className="size-3" />
                </span>
              </a>

              <h1 className="disp text-[40px] leading-[1.02] tracking-[-0.045em] sm:text-[56px] lg:text-[length:clamp(56px,6vw,76px)] lg:leading-[0.98]">
                Matematikani tushunib o&apos;rganing —{" "}
                <span className="acc">isbotgacha.</span>
              </h1>

              <p className="muted max-w-[540px] text-base leading-relaxed sm:text-lg">
                Qadam-baqadam darslar, olimpiada masalalari, testlar va ustoz
                tekshiradigan yechimlar. Hammasi Telegram ichida — ilova
                o&apos;rnatish shart emas.
              </p>

              <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap">
                {botUrl ? (
                  <a href={botUrl} {...TG_LINK} className="btn lg p">
                    Telegram&apos;da boshlash
                    <ArrowRight aria-hidden />
                  </a>
                ) : null}
                <a href="#qanday" className={botUrl ? "btn lg" : "btn lg p"}>
                  Qanday ishlaydi
                  {!botUrl && <ArrowRight aria-hidden />}
                </a>
              </div>
            </div>

            <HeroVisual />
          </div>
        </section>

        {/* ---------------- Schools strip ---------------- */}
        <section aria-labelledby="maktablar" className="border-b border-line">
          <div className="mx-auto flex max-w-[1200px] flex-col gap-3 px-4 py-5 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-10 sm:px-6">
            <h2 id="maktablar" className="cap">
              Ustoz dars bergan maktablar
            </h2>
            <ul className="flex flex-col gap-1.5 sm:flex-row sm:flex-wrap sm:gap-x-10">
              {SCHOOLS.map((s) => (
                <li key={s} className="muted font-medium">
                  {s}
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* ---------------- 01 · Platforma ---------------- */}
        <section
          id="platforma"
          className="mx-auto flex max-w-[1200px] scroll-mt-16 flex-col gap-8 px-4 pt-16 pb-10 sm:gap-9 sm:px-6 sm:pt-24 lg:pt-28 lg:pb-14"
        >
          <div className="flex flex-wrap items-end justify-between gap-6">
            <div className="flex flex-col gap-3">
              <p className="cap acc">01 · Platforma</p>
              <h2 className="disp text-[30px] leading-[1.08] sm:text-[44px] sm:leading-[1.05]">
                Dars, test va masala — bitta ketma-ketlikda
              </h2>
            </div>
            <p className="muted max-w-[420px]">
              Har kurs: bob → bosqich → qadam. Ustoz biriktirgan kurslarni
              ketma-ket o&apos;tasiz.
            </p>
          </div>

          <ul className="grid gap-4 md:grid-cols-3">
            <FeatureCard
              icon={<BookOpen />}
              tag="Dars"
              title="Qadam-baqadam darslar"
              text="Matn, video va formulalar — har qadam alohida, telefonda qulay o'qiladi."
              art={
                <svg width="120" height="90" viewBox="0 0 120 90" aria-hidden>
                  <path d="M20 70h80M20 70V20" className="stroke-line2" fill="none" />
                  <circle cx="40" cy="50" r="4" className="fill-acc-ink" />
                  <circle cx="60" cy="38" r="4" className="fill-acc-ink" />
                  <circle cx="80" cy="28" r="4" className="fill-acc-ink" />
                  <path
                    d="M40 50L60 38 80 28"
                    className="draw stroke-acc"
                    strokeWidth="2"
                    fill="none"
                    style={{ "--len": 60 } as CSSProperties}
                  />
                </svg>
              }
            />
            <FeatureCard
              icon={<ListChecks />}
              tag="Test"
              title="Darhol tekshiriladigan testlar"
              text="Javobni tanlaysiz yoki yozasiz — natija shu zahoti chiqadi."
              art={
                <p className="math text-[28px] text-acc-ink sm:text-[30px]">
                  √(ab) ≤ ½(a+b)
                </p>
              }
            />
            <FeatureCard
              icon={<PenLine />}
              tag="Masala"
              title="Ustoz tekshiradigan yechimlar"
              text="Olimpiada masalasini yechib, rasm qilib yuborasiz — ustoz baho va izoh qoldiradi."
              art={
                <svg width="120" height="100" viewBox="0 0 120 100" aria-hidden>
                  <circle cx="60" cy="52" r="38" className="stroke-line2" fill="none" />
                  <path
                    d="M28 72L60 14 94 70z"
                    className="draw stroke-acc-ink"
                    strokeWidth="2"
                    fill="none"
                    style={{ "--len": 200 } as CSSProperties}
                  />
                  <circle cx="60" cy="52" r="3" className="fill-acc" />
                </svg>
              }
            />
          </ul>
        </section>

        {/* ---------------- 02 · Qanday ishlaydi ---------------- */}
        <section
          id="qanday"
          className="mx-auto grid max-w-[1200px] scroll-mt-16 items-center gap-12 px-4 py-14 sm:px-6 sm:py-20 lg:grid-cols-2 lg:gap-14"
        >
          <div className="flex min-w-0 flex-col gap-7">
            <div className="flex flex-col gap-3">
              <p className="cap acc">02 · Qanday ishlaydi</p>
              <h2 className="disp text-[30px] leading-[1.08] sm:text-[44px] sm:leading-[1.05]">
                Havoladan bahogacha — to&apos;rt qadam
              </h2>
            </div>
            <ol className="flex flex-col">
              {STEPS.map((s, i) => (
                <li
                  key={s.title}
                  className="grid grid-cols-[36px_minmax(0,1fr)] gap-3 border-t border-line py-4 last:border-b sm:grid-cols-[44px_minmax(0,1fr)] sm:gap-3.5"
                >
                  <span className="mono acc pt-0.5 text-[13px]" aria-hidden>
                    {String(i + 1).padStart(2, "0")}
                  </span>
                  <div>
                    <h3 className="text-base font-semibold text-ink">{s.title}</h3>
                    <p className="muted text-sm">{s.text}</p>
                  </div>
                </li>
              ))}
            </ol>
            <p className="subtle text-[13px]">
              Muddat tugashidan bir kun oldin bot eslatma yuboradi.
            </p>
          </div>

          <PhoneMock />
        </section>

        {/* ---------------- 03 · Ustoz ---------------- */}
        <section id="ustoz" className="scroll-mt-16 border-y border-line bg-s1">
          <div className="mx-auto grid max-w-[1200px] items-center gap-10 px-4 py-14 sm:px-6 sm:py-20 md:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-14 lg:py-[88px]">
            <div
              className="dots relative mx-auto flex aspect-[4/5] w-full max-w-[300px] flex-col items-center justify-center gap-4 rounded-[14px] border border-line2 bg-bg md:max-w-[420px]"
              aria-hidden
            >
              <Image
                src="/brand/sk-logo.webp"
                alt=""
                width={120}
                height={120}
                className="size-24 sm:size-28"
              />
              <p className="math text-[22px] text-acc-ink sm:text-[26px]">
                ∀ masala ∃ yechim
              </p>
            </div>

            <div className="flex min-w-0 flex-col gap-5">
              <p className="cap acc">03 · Ustoz haqida</p>
              <h2 className="disp text-[36px] leading-none sm:text-[48px]">
                Sadikov Kamal
              </h2>
              <div className="muted flex max-w-[560px] flex-col gap-3 text-base leading-[1.65] sm:text-[17px]">
                <p>
                  Matematika o&apos;qituvchisi. Prezident maktabi, Al-Xorazmiy
                  nomidagi maktab va ixtisoslashtirilgan maktablarda dars berib,
                  o&apos;quvchilarni olimpiadalarga tayyorlaydi.
                </p>
                <p>
                  Shogirdlari viloyat bosqichida sovrinli o&apos;rinlarni
                  muntazam egallab kelmoqda.
                </p>
              </div>
              <ul className="flex flex-wrap gap-1.5 border-t border-line pt-5">
                {SCHOOLS.map((s) => (
                  <li key={s} className="chip">
                    {s}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        {/* ---------------- CTA ---------------- */}
        <section className="mx-auto max-w-[1200px] px-4 pt-14 pb-16 sm:px-6 sm:pt-16 sm:pb-24 lg:pb-28">
          <div className="relative flex flex-col gap-6 overflow-hidden rounded-[14px] border border-line2 bg-s1 p-6 sm:p-10 md:flex-row md:items-center md:justify-between lg:p-14">
            <div
              className="gridpaper pointer-events-none absolute inset-0 opacity-50"
              style={{
                maskImage: "linear-gradient(90deg, transparent, black)",
                WebkitMaskImage: "linear-gradient(90deg, transparent, black)",
              }}
              aria-hidden
            />
            <div className="relative flex flex-col gap-3">
              <h2 className="disp text-[28px] leading-[1.08] sm:text-[40px] sm:leading-[1.05]">
                Bugun birinchi masalani yeching.
              </h2>
              <p className="muted">
                Ustozingizdan taklif havolasini oling
                {botUrl ? " yoki botga yozing." : "."}
              </p>
            </div>
            {botUrl ? (
              <a href={botUrl} {...TG_LINK} className="btn lg p relative w-full md:w-auto">
                Botni ochish
                <ArrowRight aria-hidden />
              </a>
            ) : (
              <Link href="/login" className="btn lg relative w-full md:w-auto">
                O&apos;qituvchilar uchun kirish
              </Link>
            )}
          </div>
        </section>
      </main>

      {/* ---------------- Footer ---------------- */}
      <footer className="safe-b border-t border-line">
        <div className="mx-auto flex max-w-[1200px] flex-col gap-3 px-4 py-6 text-[13px] sm:h-[72px] sm:flex-row sm:items-center sm:justify-between sm:px-6 sm:py-0">
          <span className="subtle mono">&copy; 2026 Sadikov Kamal</span>
          <span className="flex flex-wrap gap-x-5 gap-y-1">
            <Link href="/login" className="inline-flex min-h-11 items-center text-ink2 hover:text-ink sm:min-h-0">
              O&apos;qituvchilar uchun kirish
            </Link>
            {botUrl && (
              <a
                href={botUrl}
                {...TG_LINK}
                className="inline-flex min-h-11 items-center text-ink2 hover:text-ink sm:min-h-0"
              >
                Telegram
              </a>
            )}
          </span>
        </div>
      </footer>
    </div>
  );
}

function FeatureCard({
  icon,
  tag,
  title,
  text,
  art,
}: {
  icon: ReactNode;
  tag: string;
  title: string;
  text: string;
  art: ReactNode;
}) {
  return (
    <li className="card flex flex-col overflow-hidden">
      <div
        className="dots flex h-[130px] items-center justify-center border-b border-line sm:h-[150px]"
        aria-hidden
      >
        {art}
      </div>
      <div className="flex flex-1 flex-col gap-2.5 p-5">
        <span className="chip a self-start [&_svg]:size-3">
          {icon}
          {tag}
        </span>
        <h3 className="text-lg font-semibold text-ink">{title}</h3>
        <p className="muted text-sm">{text}</p>
      </div>
    </li>
  );
}

/** Hero illustration: a sample problem card on a coordinate grid. */
function HeroVisual() {
  return (
    <figure className="rise d2 relative m-0 min-w-0" aria-label="Platformadagi masala namunasi">
      <div className="pane overflow-hidden p-0">
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
          <span className="cap">Namuna</span>
          <span className="chip">Algebra</span>
          <span className="chip o">Tengsizlik</span>
          <span className="subtle mono ml-auto text-[11px] tracking-[0.1em]" aria-hidden>
            ●●●●○
          </span>
        </div>
        <div className="flex flex-col gap-3 px-5 pt-5 pb-2 sm:px-6 sm:pt-6">
          <p className="text-[15px] text-ink">
            Musbat <span className="math">a, b, c</span> sonlar uchun{" "}
            <span className="math">a + b + c = 3</span>. Isbotlang:
          </p>
          <p className="math py-1.5 text-center text-[24px] text-ink sm:text-[30px]">
            a² + b² + c² + abc ≥ 4
          </p>
        </div>
        <svg
          viewBox="0 0 520 180"
          className="block h-auto w-full"
          aria-hidden
        >
          <g className="stroke-line" fill="none">
            <path d="M0 30h520M0 60h520M0 90h520M0 120h520M0 150h520M52 0v180M104 0v180M156 0v180M208 0v180M260 0v180M312 0v180M364 0v180M416 0v180M468 0v180" />
          </g>
          <path d="M0 150h520M260 0v180" className="stroke-line2" fill="none" />
          <path
            d="M20 40C90 40 140 150 260 150S430 40 500 40"
            className="draw stroke-acc-ink"
            strokeWidth="2.2"
            fill="none"
            style={{ "--len": 620 } as CSSProperties}
          />
          <path
            d="M20 150 L500 150"
            className="stroke-acc"
            strokeDasharray="4 5"
            opacity=".7"
            fill="none"
          />
          <circle cx="260" cy="150" r="5" className="fill-bg stroke-acc-ink" strokeWidth="2" />
          <text x="272" y="140" className="fill-ink2 font-mono" fontSize="11">
            a = b = c = 1 · tenglik
          </text>
        </svg>
        <div className="flex gap-2 border-t border-line px-4 py-3.5" aria-hidden>
          <span className="btn sm flex-1">Ko&apos;rsatma</span>
          <span className="btn sm p flex-1">Yechim yuborish</span>
        </div>
      </div>

      {/* Floating progress chip — desktop only, it overhangs the card. */}
      <div
        className="pane float absolute -bottom-8 -left-7 hidden w-[250px] items-center gap-3 px-3.5 py-3 lg:flex"
        aria-hidden
      >
        <svg width="40" height="40" viewBox="0 0 40 40">
          <circle cx="20" cy="20" r="16" className="stroke-s3" strokeWidth="4" fill="none" />
          <circle
            cx="20"
            cy="20"
            r="16"
            className="stroke-ok"
            strokeWidth="4"
            fill="none"
            strokeDasharray="100"
            strokeDashoffset="30"
            transform="rotate(-90 20 20)"
            strokeLinecap="round"
          />
        </svg>
        <div>
          <p className="text-[13px] font-semibold text-ink">Qadam-baqadam</p>
          <p className="subtle text-xs">Algebra · 1-bosqich</p>
        </div>
      </div>
    </figure>
  );
}

/** "How it works" illustration: the Telegram Mini App test step. */
function PhoneMock() {
  return (
    <div
      className="dots flex justify-center rounded-[14px] border border-line p-6 sm:p-10"
      aria-hidden
    >
      <div className="w-full max-w-[260px] rounded-[28px] border border-line2 bg-bg p-3 shadow-[var(--g-pop)]">
        <div className="overflow-hidden rounded-[18px] border border-line bg-s1">
          <div className="flex justify-between border-b border-line px-3.5 py-3 text-xs">
            <span className="subtle">‹ Orqaga</span>
            <span className="font-semibold text-ink">Sadikov Kamal</span>
            <span className="subtle">⋯</span>
          </div>
          <div className="flex flex-col gap-2.5 p-3.5">
            <span className="bar">
              <i style={{ width: "75%" }} />
            </span>
            <p className="cap">Test · 3 / 4</p>
            <p className="text-[13px] text-ink">
              <span className="math">x &gt; 0</span> uchun{" "}
              <span className="math">x + 1/x</span> ning eng kichik qiymati?
            </p>
            <div className="flex flex-col gap-1.5 text-[13px]">
              <span className="card rounded-lg px-2.5 py-2">A · 1</span>
              <span className="card flex items-center justify-between rounded-lg border-ok bg-ok-soft px-2.5 py-2 text-ok">
                B · 2
                <Check className="size-3.5" />
              </span>
              <span className="card rounded-lg px-2.5 py-2">C · 4</span>
            </div>
          </div>
          <div className="mx-2.5 mb-2.5 flex h-10 items-center justify-center rounded-[10px] bg-acc text-[13px] font-semibold text-primary-foreground">
            Keyingi qadam
          </div>
        </div>
      </div>
    </div>
  );
}
