# Loyiha holati — umumiy xulosa (2026-12-03)

Boshqa kompyuterda ishni davom ettirish uchun. To'liq reja:
[`docs/superpowers/plans/2026-12-02-platform-roadmap.md`](superpowers/plans/2026-12-02-platform-roadmap.md).

## 1. Branchlar

| Branch | Holati |
|---|---|
| `main` | Production (hozir Vercel'da). Tegilmagan. |
| `feat/cloudflare-workers` | Phase 0: Cloudflare Workers'ga ko'chirish. Tayyor. |
| `feat/phase-1-multitenant` | **Asosiy ish branchi.** Phase 0 + 1–6 + QA tuzatishlari + mavzu tuzatishi. Shundan davom eting. |
| `feat/phase-7-grading` | Phase 7 **chala**: 2 ta WIP commit, typecheck va lint o'tadi, lekin hali sinalmagan. |
| `fix/qa-phases-5-6` | Phase 5–6 brauzer QA'si, yarmida to'xtatilgan (2 tuzatish, ikkalasi asosiy branchga qo'shilgan). |

Boshqa `feat/phase-*` va `fix/qa-phases-1-4` branchlari allaqachon asosiy branchga
qo'shilgan, ular faqat tarix uchun.

## 2. Nimalar qilindi

- **Phase 0 — Cloudflare.**
  - Ilova OpenNext orqali Workers'ga moslandi, `sharp` olib tashlandi.
  - R2 `aws4fetch` bilan ishlaydi. Har so'rovga alohida DB ulanishi ochiladi, Hyperdrive ixtiyoriy.
  - Cron `worker.ts` ichida.
  - Xavfsizlik: CSP va HSTS, import cheklovlari, login rate-limit.
  - O'lik kod tozalandi.
- **Phase 1 — Rollar va o'qituvchilar.**
  - `users`da `is_admin` va `is_teacher` bayroqlari bor, bitta hisob ikkala rolni olishi mumkin.
  - Har o'qituvchining masalalari va taksonomiyasi alohida.
  - `/admin/teachers` sahifasi: o'qituvchi yaratish, bloklash, parol havolasi, "Ko'rish" (view-as) rejimi.
- **Phase 2 — Yechimlar.**
  - Masalaga bir nechta yechim qo'shiladi, editor formulalar bilan ishlaydi.
  - Ro'yxatda "Yechimi bor/yo'q" filtri bor.
  - Word eksportida yechimlar masala ostida yoki hujjat oxirida chiqadi.
- **Phase 3 — Testlar.**
  - `/admin/tests` bo'limi. Yopiq testda 2–8 variant va aynan bitta to'g'ri javob bo'ladi.
  - Ochiq test matn yoki son bo'yicha avtomatik tekshiriladi.
  - "Sinab ko'rish" rejimi bor.
- **Phase 4 — Telegram.**
  - Bot webhook va initData tekshiruvi.
  - Mini App qobig'i, rol tanlash ekrani bilan.
  - `/admin/students`: o'quvchi qo'shish, taklif havolalari, bildirishnomalar.
- **Phase 5 — Kurs konstruktori.**
  - `/admin/courses`: Bob → Stage → Point → Step tuzilmasi.
  - Step turlari: matn, masala, test va YouTube video. "+" bilan bankdan tanlanadi.
  - Kurs sozlamalari, o'quvchilarni biriktirish va "O'quvchi ko'zi bilan" ko'rish.
- **Phase 6 — O'quvchi Mini App'i.**
  - "Kurslarim" progress bilan, ketma-ket rejimdagi qulflar.
  - Test darhol tekshiriladi.
  - Masala yechimi 1–5 rasm bilan yuboriladi. Rasmlar yopiq R2 bucket'ga tushadi va `SUBMISSIONS` binding orqali olinadi.
  - "Baholarim" bo'limi.
- **QA (Phase 1–4, brauzerda):** 4 xato tuzatildi.
  - View-as xabari.
  - Dev'da DB ulanishlari ko'payib ketishi.
  - Chop etish preview'idagi raqamlar.
  - Nusxa olish tugmalari.

  Tekshiruv skriptlari faqat lokal bazada ishlaydi va hech qachon R2'ga tegmaydi.
- **Mavzu tuzatishi:** 414 ta masala ota-mavzudan ichki mavzuga ko'chirildi.
  - Skript: `scripts/move-to-leaf-topics.ts`, ro'yxat: `scripts/data/leaf-topic-moves.json`.
  - **Production'da hali ishlatilmagan.**

Migratsiyalar: `0018`–`0026` asosiy branchda, `0027` Phase 7 WIP'da.
Ularning hammasi qo'lda yozilgan: drizzle snapshotlari 0003 da to'xtagan, shuning uchun `db:generate` ishlatmang.

## 3. Nimalar qilish kerak

### Davom ettiriladigan kod ishlari

1. **Phase 7 — baholashni tugatish.** `feat/phase-7-grading` branchida kodning katta qismi yozilgan:
   - `0027_grading` migratsiyasi: `audit_log` va bildirishnoma yozuvlari;
   - `/admin/submissions` navbati va baholash ekrani;
   - Mini App'da o'qituvchi uchun baholash (`/tg/t`);
   - kurs jurnali (`/admin/courses/[id]/gradebook`) va o'quvchi kartochkasi (`/admin/students/[id]`);
   - `due-reminders` va `teacher-digest` cron'lari (`worker.ts`, `wrangler.jsonc`).

   Qolgani:
   - `scripts/grading-smoke.ts` ni yozish;
   - tekshiruv skriptlarini ishga tushirish va brauzerda sinash;
   - WIP commitlarni tartibga keltirib, asosiy branchga qo'shish.
2. **Brauzer QA'sini davom ettirish.**
   - Allaqachon tekshirilgan: kurs yaratish, steplar, o'quvchilarni biriktirish, nashr etish.
   - Qolgan: Mini App'dagi test va rasm yuborish ekranlari, o'qituvchi Mini App'i, rol tanlash.
3. **Phase 8 — admin paneli.** Statistika, istalgan o'qituvchini faqat o'qish rejimida ko'rish va audit jurnali UI'i. `audit_log` jadvali Phase 7'da yaratilgan.
4. **Phase 9 — mustahkamlash va pilot ishga tushirish.**

### Ma'lum kamchiliklar (hali tuzatilmagan)

- Formula editori dev'da `flushSync` ogohlantirishi beradi.
- Bir qatorda yozilgan `$$…$$` markazga chiqmaydi.
- Test qidiruvi T-kod bo'yicha ishlamaydi.
- O'qituvchilar ro'yxatida "O'quvchilar" ustuni doim "—".
- Sanalar UTC bo'yicha ko'rsatilishi mumkin.
- Mini App'da steplar orasida surish (swipe) yo'q, tanlangan rol eslab qolinmaydi.
- Course copy yo'q, kursga biriktirilganda o'quvchiga xabar ketmaydi.
- To'g'ri test varianti o'zgartirilsa, eski javoblar qayta baholanmaydi.
- Eng yaqin ichki mavzuga qo'yilgan 229 ta masala ko'rib chiqilishi kerak. P0000579 matni buzilgan, P0003875 aslida graflar nazariyasi.

### Deploy uchun sizning qadamlaringiz (Phase 0)

1. Zaxira nusxalar ommaviy uploads bucket'da turibdi. Ular uchun **yopiq bucket** yarating va GitHub secret'larini qo'shing: `R2_BACKUP_BUCKET_NAME`, `R2_BACKUP_ACCESS_KEY_ID`, `R2_BACKUP_SECRET_ACCESS_KEY` (`docs/restore.md`).
2. Workers **Paid** rejasini yoqing (bundle ~4 MB).
3. `wrangler secret put` bilan qo'shing: `DATABASE_URL`, `R2_*`, `CRON_SECRET`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`, `TELEGRAM_BOT_USERNAME`, `APP_URL`.
4. O'quvchi rasmlari uchun yopiq bucket: `npx wrangler r2 bucket create sadikov-kamal-submissions`. Ommaviy kirish o'chiq qolsin.
5. Workers Builds yoki CI orqali deploy. Ixtiyoriy: Hyperdrive. Keyin domenni Cloudflare'ga o'tkazish va Vercel'ni o'chirish.
6. BotFather'da bot yarating, Mini App URL'i `https://<domen>/tg`. Keyin `scripts/telegram-setup.ts` bilan webhook o'rnatiladi.

### Deploy tartibi (muhim)

- `npm run deploy` avval migratsiyalarni, keyin kodni ishga tushiradi. `0021` `users.role` ustunini o'chiradi. Bu paytda eski kod hali ishlayotgan bo'lsa (Vercel yoki eski Worker), login buziladi.
  - Xavfsiz yo'l: avval `0021`siz deploy qiling, yangi kod ishga tushgach `0021`ni alohida qo'llang.
  - Yoki qisqa uzilishga rozi bo'ling.
- `0022`–`0026` birga va tartib bilan qo'llanishi kerak. Drizzle o'zidan eskiroq migratsiyani indamay o'tkazib yuboradi.
- Deploydan keyin: `DATABASE_URL=<prod> npx tsx scripts/move-to-leaf-topics.ts`. Bu avval faqat ko'rsatadi, hech narsa yozmaydi. Natija to'g'ri bo'lsa, `--apply` bilan qayta ishga tushiring.

## 4. Yangi kompyuterda sozlash

```bash
git clone https://github.com/sadikovkamal/sadikov-kamal.git
cd sadikov-kamal
git checkout feat/phase-1-multitenant
npm ci            # npm 10 bilan
```

- `.env.local` git'da yo'q: **production** `DATABASE_URL` va R2 kalitlari unda turadi. Uni eski kompyuterdan xavfsiz yo'l bilan o'tkazing, hech qachon commit qilmang.
- **Ehtiyot bo'ling:** `.env.local` bor papkada `next dev` yoki `tsx` skriptlari production bazasiga ulanadi. Lokal ishda `DATABASE_URL`ni har doim lokal bazaga qo'ying (`dotenv` mavjud qiymatni ustiga yozmaydi).

### Lokal baza (PGlite, production nusxasi)

```bash
npm run db:local                       # 1-terminal: 127.0.0.1:5434
# 2-terminal:
mkdir -p /tmp/mig17 && git archive 02feb2a src/db/migrations | tar -x -C /tmp/mig17
DEV_URL=postgres://postgres:postgres@127.0.0.1:5434/postgres node scripts/local-db/migrate-to.mjs /tmp/mig17/src/db/migrations
PROD_URL="<production DATABASE_URL>" DEV_URL=postgres://postgres:postgres@127.0.0.1:5434/postgres node scripts/local-db/copy-prod.mjs   # prod'dan faqat O'QIYDI
DATABASE_URL=postgres://postgres:postgres@127.0.0.1:5434/postgres npx tsx scripts/run-migrate.ts
node scripts/local-db/test-accounts.mjs   # test parollari → .pglite-test-accounts.txt (gitignored)
DATABASE_URL=postgres://postgres:postgres@127.0.0.1:5434/postgres npx tsx scripts/move-to-leaf-topics.ts --apply
```

- PGlite serverini **majburan o'chirmang** (`kill -9`, `Stop-Process -Force`): baza buziladi. Terminalda Ctrl+C bilan to'xtating.
- PGlite ko'pi bilan 10 ta ulanishga ruxsat beradi.
- Dev server: `DATABASE_URL=postgres://postgres:postgres@127.0.0.1:5434/postgres npm run dev:webpack`.
- Tekshiruvlar: `DATABASE_URL=postgres://postgres:postgres@127.0.0.1:5434/postgres SMOKE_BASE_URL=http://localhost:3000 npm run smoke`. `r2-smoke` va `import-smoke` `SMOKE_LIVE_R2=1` bo'lmasa o'tkazib yuboriladi.
- OpenNext build Windows'da symlink xatosi beradi. WSL yoki CI'da build qiling, `.env.local` bo'lmagan nusxada.

### Claude bilan ishlash

Claude'ning xotirasi (`~/.claude/...`) eski kompyuterda qoladi. Yangi sessiyada Claude'ga shu
faylni va roadmap faylini o'qishni ayting.
