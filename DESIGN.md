# DESIGN.md — Grafit (Sadikov Kamal, Variant B)

Olimpiada matematikasi platformasi uchun vizual til. Fon — grafit, aksent — bitta
indigo. Bezak yo'q: yagona "rasm" — formula, koordinata to'ri va kod. Ish paneli
tez, zich va klaviatura bilan boshqariladi.

> Prompt: "Grafit uslubida: grafit fon, bitta indigo CTA, 1px chiziqlar, mono
> kodlar, KaTeX formula, gradient va emoji yo'q."

## Mavzular (theme)

- Qorong'i (`html.dark`) — asosiy. Kunduzgi — tokenlar almashadi, tuzilish bir xil.
- Almashtirish: `src/components/theme.tsx` (`ThemeToggle`, `toggleTheme`), `⇧⌘L`.
- Telegram Mini App — Telegram `colorScheme` bo'yicha.

## Tokenlar (Tailwind ranglari, `src/app/globals.css`)

| Token | Dark | Light | Rol |
|---|---|---|---|
| `bg` | #0B0C10 | #F6F7F9 | sahifa |
| `s1` | #111319 | #FFFFFF | karta, sidebar |
| `s2` | #161922 | #F2F3F6 | hover, ikkilamchi tugma |
| `s3` | #1E222C | #E8EAEF | chip, trek, tanlangan qator |
| `line` | #252A35 | #E3E6EC | 1px chiziq |
| `line2` | #343A48 | #D0D4DC | input chegarasi |
| `ink` / `ink2` / `ink3` | #ECEEF3 / #A6ADBD / #7F879A | #0E1016 / #4B5264 / #646C80 | matn |
| `acc` | #5E63EA | #4E53DE | asosiy tugma (ekranda bitta) |
| `acc-ink` | #AEB2FF | #3D42C6 | havola, fokus, kodlar |
| `acc-soft` | 15% | 9% | tanlangan fon |
| `ok` `warn` `err` `info` (+ `-soft`) | | | holat — doim nuqta + so'z |

Ishlatish: `bg-s1 text-ink2 border-line`, CSS'da `var(--g-acc)`.
Hex hech qachon to'g'ridan-to'g'ri yozilmaydi. shadcn nomlari (`bg-primary`,
`text-muted-foreground`, `border-border`) ham Grafit'ga ulangan.

## Tipografiya

- Inter — interfeys (`font-sans`), 14/21.
- Inter Tight 600 — sarlavha (`.disp`): Display 56, H1 32/36 (telefonda 26), −0.03em.
- JetBrains Mono — kodlar va yorliqlar (`.mono`, `.cap` = 11px UPPER +0.08em).
- STIX Two — formula (`.math`), KaTeX.
- O'qish ustuni (shart/yechim): `.read` — 16/27, max 68ch.

## Primitivlar (`globals.css` → `@layer components`)

`.btn` (`.p` primary, `.g` ghost, `.d` danger-soft, `.dd` danger-solid, `.sm` 30px,
`.lg` 44px, `.ic` kvadrat) · `.chip` (`.a .ok .w .e .i .o`) + `.dot` · `.kbd` ·
`.card` (12px) · `.pane` (14px, suzuvchi soya) · `.inp` / `.lbl` · `.tbl` (44px qator) ·
`.seg` (segment tablar) · `.switch[role=switch][aria-checked]` · `.av` · `.bar>i` ·
`.skel` · `.lift` · `.row-h` · `.rise .d1–.d4` · `.popin` · `.spin` · `.gridpaper` `.dots`.

React: `src/components/ui/*` (Button, Input, Dialog…) Grafit'ga moslangan;
`src/components/grafit.tsx` — `StatusChip`, `Code`, `Difficulty`, `Metric`,
`EmptyState`, `Notice`, `Panel`, `TableScroll`; `PageHeader` — `src/app/admin/_components/page-header.tsx`.

## Shakl va joylashuv

- Oraliq: 4 · 8 · 12 · 16 · 24 · 32 · 48 · 64.
- Radius: 6 chip · 8 tugma/input · 12 karta · 14 dialog · doira faqat avatar/nuqta/switch.
- Chuqurlik: 0 sahifa · 1 karta · 2 hover · 3 dialog/menyu. Soya faqat suzuvchida.
- Kontent max 1440 (o'qish sahifalari 1200), gutter 16/24/32.

## Moslashuv (responsiv)

| Kenglik | Panel |
|---|---|
| ≥1280 | Sidebar 240 ochiq (`[` bilan 60 ga yig'iladi) |
| 1024–1279 | Sidebar 60 — faqat ikonlar |
| 641–1023 | Yuqori panel + chap drawer |
| ≤640 | Pastki tab-bar, 1 ustun, jadval → kartalar, dialog → pastki varaq, 44px teginish |

## Harakat

Easing `cubic-bezier(.16,1,.3,1)`. instant 120ms · pop 180ms (menyu, ⌘K) ·
sheet 240ms (dialog, drawer) · rise 320ms (+40ms stagger) · fill 600ms ·
skeleton 1.4s. `prefers-reduced-motion` — harakat o'chadi.

## Qoidalar

Qiling: ekranda bitta indigo tugma · kodlar (P/T/S) doim mono · holat = nuqta + so'z ·
formula KaTeX bilan · har ro'yxatda bo'sh/yuklanish/xato holati · har amalga klaviatura yorlig'i.

Qilmang: gradient fon, neon, glow · pill tugma, 16px+ radius kartada · sof #000/#FFF matn ·
emoji ikonka o'rnida · ikki asosiy tugma yonma-yon · soya kartada.
