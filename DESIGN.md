# DESIGN.md — Sadikov Kamal, "Akademik-iliq"

AI agentlar va dasturchilar uchun dizayn qoidalari. Yangi UI yozishdan oldin shu faylni o'qing.
Batafsil tarix va ilhom manbalari: `docs/design-system/AKADEMIK-ILIQ.md`.
Vizual kanvas manbalari: `design/canvas/` (artboardlar, `build.py`).

## 1. Ko'rinish va kayfiyat
Matematik jurnal + ilq o'quv xonasi. Krem qog'oz fon, chuqur siyoh-ko'k asosiy rang,
SK belgisidan olingan oltin urg'u. Sokin, zich, kitobiy; dekor kam, ierarxiya aniq.
Qorong'i rejim — "tungi siyoh": asosiy rang oltinga almashadi.

## 2. Ranglar va vazifalari
Faqat tokenlardan foydalaning (`src/app/globals.css`), hex yozmang.

| Token (Tailwind) | Light | Dark | Qachon |
|---|---|---|---|
| `bg-background` | `#faf7f0` | `#0e1220` | Sahifa foni |
| `bg-card` | `#ffffff` | `#151a2b` | Kartalar, jadvallar, dialoglar |
| `text-foreground` | `#161b2e` | `#eee9dd` | Asosiy matn |
| `text-muted-foreground` | `#585e70` | `#a3a8b8` | Ikkilamchi matn, meta |
| `primary` | `#1e3a6e` | `#d9ae5b` | Asosiy tugma, faol holat, havola |
| `accent-brand(-soft)` | `#1e3a6e` / `#e3ecf9` | `#8fb0f0` / `#1b2744` | Tanlangan qator, fokus |
| `gold` / `gold-strong` / `gold-soft` | `#b8862b` / `#8a6417` / `#f4e8cb` | `#d9ae5b` / `#e8c886` / `#3a3018` | Eyebrow, "kutmoqda", "Yopiq", ogohlantiruvchi tasdiq |
| `success(-soft)` | `#2e7d5b` / `#e2f1e9` | `#5cb88f` / `#16301f` | To'liq ball, "Faol", to'g'ri javob |
| `warning(-soft)` | `#9a6512` / `#fbefd9` | `#e3b35c` / `#33280f` | Diqqat bannerlari |
| `destructive` / `danger-soft` | `#b3412e` / `#fbeae6` | `#e0705c` | O'chirish, kechikkan, 0 ball |
| `border` / `input` | `#e6dfd0` / `#d9d0bd` | `#262d44` / `#333b57` | Chegaralar |
| `difficulty-1…5` | ko'k shkala | | Masala qiyinligi |

Holat "pill"lari doim `bg-*-soft text-*` juftligi: `rounded-full px-2 py-0.5 text-xs`.

## 3. Tipografiya
- **Display (serif):** `font-display` — Instrument Serif. Sahifa sarlavhasi
  `font-display text-[34px] sm:text-[38px] leading-[1.05] tracking-tight`. Bo'lim sarlavhalari va
  bo'sh holat sarlavhalari (`text-xl`), statistik raqamlar ham serif.
- **Matn:** Geist Sans (`font-sans`), asosan `text-sm`.
- **Mono:** Geist Mono — kodlar (`P0000001`, `T0000001`, `S000001`), vaqt, raqamlar (`tabular-nums`).
- **Eyebrow:** `font-mono text-[11px] tracking-[0.14em] text-gold-strong uppercase` (masalan "Kontent",
  "Taksonomiya", "Boshqaruv"). `PageHeader` ning `eyebrow` propi orqali.
- **Jadval sarlavhasi:** `font-mono text-[10.5px] tracking-[0.1em] uppercase text-muted-foreground`.
- Formulalar: KaTeX (serverda render).

## 4. Komponentlar
- **Tugmalar:** shadcn base-nova `Button`. Havola sifatida:
  `<Button nativeButton={false} render={<Link href=…>…</Link>} />`. Asosiy amal — `default`,
  ikkilamchi — `outline`/`ghost`, o'chirish — `destructive`.
- **Karta:** `rounded-2xl bg-card ring-1 ring-foreground/10` (+ `shadow-sm` kerak bo'lsa).
- **Jadval:** karta ichida, `divide-y`, qator `hover:bg-muted/30`, foydalanuvchi ustunida `Avatar`
  (`@/components/initials-avatar`).
- **Bo'sh holat:** `rounded-2xl border border-dashed` + serif sarlavha + bitta izoh qatori + (ixtiyoriy) amal.
- **Tasdiqlash:** hech qachon `window.confirm` emas — `useConfirm()` (`@/components/confirm-dialog`),
  `tone: "danger" | "warning"`.
- **Tablar:** `inline-flex rounded-xl bg-muted p-1`, faol tab `bg-card shadow-sm font-medium`.
- **Qo'shish kartasi:** grid oxirida `border-dashed` karta, `+` belgili kvadrat bilan.
- **Muharrir:** `ProblemBodyEditor` (TipTap) — `variant="card" | "document" | "inline"`, `/` buyruqlar menyusi.
- **Master-detail:** keng ekranda ro'yxat + o'ng panel (`?sel=CODE`), tanlangan qator
  `bg-accent-brand-soft/60` va chap `inset` chiziq; kichik ekranda alohida sahifa.

## 5. Joylashuv
- Admin: chap sidebar + kontent, sahifa `space-y-5`; sarlavha `PageHeader`, keyin filtrlar, keyin kontent.
- Filtrlar bitta qatorda, `h-8` inputlar, "Filtrlash" `outline` tugma.
- Kartalar grid: `grid-cols-1 sm:2 md:3 lg:4 xl:5`, oraliq `gap-3`.
- Tanlov tugmalari gridi konteynerga moslashadi: `grid-cols-[repeat(auto-fill,minmax(132px,1fr))]`.
- Sticky pastki panel (saqlash) uzun formalarda.

## 6. Chuqurlik
Soyalar kam: `ring-1 ring-foreground/10` asosiy chegara, `shadow-sm` kartalar uchun.
`lift` utilitasi — hover'da biroz ko'tarilish. Dialoglar shadcn standart overlay bilan.
Radius: asos `0.75rem`; kartalar `rounded-2xl`, inputlar/tugmalar `rounded-lg`.

## 7. Qilish / qilmaslik
- ✅ Tokenlar, `PageHeader`, `useConfirm`, `Avatar`, holat pill'lari.
- ✅ O'zbek tilida, qisqa va aniq matn ("Saqlash", "Bekor qilish", "O'chirish").
- ✅ Kodlar va vaqt — mono; sarlavhalar — serif.
- ❌ Xom hex ranglar, `window.confirm`, `bg-muted/40` jadval sarlavhasidan boshqa tusli fonlar.
- ❌ Bir sahifada bir nechta asosiy (`default`) tugma.
- ❌ Brend nusxalari — uslub o'zimizniki.

## 8. Moslashuvchanlik
- Mobil: sidebar o'rniga yuqori header (`h-14`), sticky elementlar `top-14 md:top-0`.
- Jadvallar `overflow-x-auto`; ro'yxatlar kichik ekranda kartaga aylanadi.
- Telegram Mini App (`src/app/tg/*`): `colorScheme` bo'yicha `.dark`, MainButton rangi `--primary`.
- `prefers-reduced-motion` da animatsiyalar o'chadi (`animate-rise`, `animate-fade`, `animate-draw` …).

## 9. Agent uchun ko'rsatma
"Akademik-iliq" uslubida yoz: krem fon, siyoh-ko'k primary, oltin urg'u. Sahifani `PageHeader`
(eyebrow + serif sarlavha) bilan boshla; ma'lumotni `rounded-2xl ring-1 ring-foreground/10 bg-card`
kartada ber; holatlarni `*-soft` pill bilan ko'rsat; kodlar mono; bo'sh holat dashed karta;
xavfli amal `useConfirm`. Yangi rang yoki shrift qo'shma — mavjud tokenlardan foydalan.
Next.js 16 o'zgacha: kod yozishdan oldin `node_modules/next/dist/docs/` ni o'qi (AGENTS.md).
