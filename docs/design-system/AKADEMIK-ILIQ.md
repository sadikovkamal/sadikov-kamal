# Sadikov Kamal — "Akademik-iliq" dizayn tizimi (2026)

Joriy dizayn tizimi. Ushbu papkadagi eski `README.md` (Provia) tarixiy hujjat sifatida qoldirilgan.
Vizual kanvas (konsepsiya, barcha sahifalar va holatlar): Claude Design artifakti "Sadikov Kamal — redesign".
Agentlar uchun qisqa qoidalar: ildizdagi [`DESIGN.md`](../../DESIGN.md).

## Ilhom manbalari
- **Brilliant** — interaktiv, "bir qadam = bir g'oya", progress halqalari, ilq mikro-animatsiyalar.
- **Art of Problem Solving** — olimpiada ruhi, serif sarlavhalar, kitobiy jiddiylik.
- **Khan Academy (Wonder Blocks)** — semantik rang tokenlari, ochiq/qorong'i rejim, a11y kontrast.
- **Mathigon** — geometrik illyustratsiyalar, chizilib chiqadigan chiziqlar.
- **Coursera / Linear** — zich, tinch admin interfeysi, aniq ierarxiya.

## Tokenlar (`src/app/globals.css`)
| Token | Light | Dark |
|---|---|---|
| background | `#faf7f0` (krem qog'oz) | `#0e1220` (tungi siyoh) |
| card | `#ffffff` | `#151a2b` |
| foreground | `#161b2e` | `#eee9dd` |
| primary | `#1e3a6e` (siyoh-ko'k) | `#d9ae5b` (oltin) |
| gold | `#b8862b` | `#d9ae5b` |
| accent-brand | `#1e3a6e` | `#8fb0f0` |
| success / warning / destructive | `#2e7d5b` / `#9a6512` / `#b3412e` | `#5cb88f` / `#e3b35c` / `#e0705c` |
| border / input | `#e6dfd0` / `#d9d0bd` | `#262d44` / `#333b57` |

Radius: `0.75rem` asos; kartalar `rounded-2xl`, tugmalar `10px`.

## Tipografiya
- Sarlavhalar: `font-display` (serif), sahifa sarlavhasi `text-[34px] sm:text-[38px] leading-[1.05]`.
- Matn: Geist Sans; raqamlar/kodlar: Geist Mono. Statistik raqamlar — serif.

## Utilitalar
`paper-grid`, `surface-card`, `lift`, `animate-rise` (`--i` bilan stagger), `animate-fade`,
`animate-draw` (`--len`), `animate-float`, `animate-shake`, `animate-pop`, `animate-fill`, `skeleton`.
`prefers-reduced-motion` da barcha animatsiyalar o'chadi.

## Komponentlar
- Brend: `src/components/brand/logo.tsx` (√sk belgisi), favikonlar `src/app/icon.png`, `apple-icon.png`.
- Mavzu: `src/components/theme/*` — `ThemeScript` (FOUC'siz), `ThemeToggle` (light/dark/system).
- Auth: `src/components/auth/*` — `AuthShell`, `PasswordInput`, `FormError`, `Spinner`.
- Holatlar: `src/components/status-view.tsx` (404 ∄, xato ÷0, ruxsat yo'q ⊘), admin `loading.tsx` skeleton.
- Mini App: `src/app/tg/tg-ui.tsx` (ProgressRing, ProgressBar, Chip, KindIcon, Avatar),
  `tg-load.tsx` (Load/Skeleton/Message). Mini App Telegram `colorScheme` bo'yicha `.dark` ni yoqadi,
  MainButton ranglari `--primary` dan olinadi, haptik javoblar `haptic()` orqali.
