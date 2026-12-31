# Loyiha holati — umumiy xulosa (2026-12-22)

> **2026-12-22 — yagona admin va kurs sotuvi.** Quyidagi Phase 1, 6, 7 va 8
> bandlaridagi o'qituvchilar, view-as, rasm yuborish va `/admin/submissions`
> endi yo'q. Hozirgi holat:
>
> - Bitta admin (`users_single_admin_idx`), hamma masala, test va kurs uniki.
> - Kurslar Mini App'da sotiladi: Stars, Click/Payme, kartaga o'tkazma,
>   promokod (`src/lib/sales`). Panel: `/admin/orders`, `/admin/promo-codes`,
>   `/admin/settings`.
> - O'quvchi masalani "Yechdim" deb belgilaydi. Ustozini havola orqali
>   belgilaydi; javobni faqat ustoz ko'radi va ball qo'yadi
>   (`src/lib/courses/mentor.ts`, `/tg/m`).
> - Migratsiya `0039` barcha o'qituvchilar ma'lumotini adminga o'tkazadi,
>   ularning hisobini yopadi va Telegram ID'si borlarini o'z o'quvchilarining
>   ustozi qiladi. **Orqaga qaytmaydi: undan oldin baza zaxirasini oling.**
> - Deploydan keyin `scripts/telegram-setup.ts`ni qayta ishga tushiring.
> - Eski rasmlar R2'da saqlanadi, ilova ularni ko'rsatmaydi.

> **2026-12-22 — kurslarni ZIP bilan import qilish** (migratsiya `0040`,
> faqat qo'shadi, mavjud ma'lumotga tegmaydi):
>
> - Format: [`docs/course-format.md`](course-format.md), namuna:
>   `docs/examples/sample-course/`. Kod: `src/lib/courses/import/`.
> - Panel: `/admin/courses` → **ZIP import**, kurs sahifasida **ZIP yuklab
>   olish**, bekor qilish va davom ettirish `/admin/imports`da.
> - Yangi bosqich: katta kurs (`course_programs`). Panelda "Bob, Stage,
>   Point, Step" endi "Kichik kurs, Mavzu, Bo'lak, Qadam" deb yoziladi;
>   jadval va kod nomlari o'zgarmagan.
> - Qo'shimcha kichik kurs (`course_chapters.optional`): foizga kirmaydi,
>   keyingisini to'smaydi. Qoida bitta joyda:
>   `src/lib/courses/progress-rule.ts`.
> - Mini App: do'kon va "Kurslarim" katta kurslar bo'yicha yig'iladi
>   (`src/app/tg/program-groups.tsx`); kurs sahifasi kichik kurslar
>   kartalaridan iborat, qadamlar faqat ochilganida ko'rinadi; kichik kurs
>   tugaganda tabrik va natija chiqadi (`src/app/tg/s/[id]/chapter-done.tsx`).
> - Tekshiruv: `scripts/course-import-smoke.ts`.

> **2026-12-23 — olimpiadalar, public/private bank, yangi Mini App**
> (migratsiya `0041`, faqat qo'shadi):
>
> - `exams`, `exam_questions`, `exam_attempts`, `exam_answers`,
>   `exam_reminders`: test bankidan yig'ilgan olimpiada yoki test. Vaqt
>   serverda hisoblanadi, to'g'ri javob brauzerga ish yopilgunicha
>   yuborilmaydi. Kod: `src/lib/exams/`, panel: `/admin/exams`.
> - `problems.is_public`, `test_questions.is_public` — sukut bo'yicha
>   `false`: deploydan keyin Mini App'dagi bank bo'sh, admin o'zi ochadi.
>   Public savol e'lon qilingan olimpiada tugagunicha bankda yashirinadi.
>   Kursda ishlatilgan masalaning javobi bankda ko'rsatilmaydi
>   (`src/lib/practice/bank.ts`).
> - Mini App: `/tg` (bosh sahifa), `/tg/o` olimpiadalar, `/tg/a` ish,
>   `/tg/p` va `/tg/t` bank, `/tg/ranking`, `/tg/profile`; kurslar
>   `/tg/courses`ga ko'chdi.
> - Bot buyruqlari va tavsifi: deploydan keyin **Sozlamalar → Telegram bot
>   → Botni yangilash** (yoki `scripts/telegram-setup.ts`).
> - Yangi cron: `/api/cron/exams`, har 30 daqiqada (baza orada uxlashi uchun).
> - Tekshiruv: `scripts/exams-smoke.ts`.

Boshqa kompyuterda ishni davom ettirish uchun. To'liq reja:
[`docs/superpowers/plans/2026-12-02-platform-roadmap.md`](superpowers/plans/2026-12-02-platform-roadmap.md).

## 1. Branchlar

Faqat bitta branch qoldi: `main` — production (Cloudflare Workers). Barcha
`feat/*`, `fix/*` va `claude/*` branchlari `main`ga to'liq qo'shilgan va
o'chirilgan (2026-12-04). Eski, alohida tarixga ega
`claude/awesome-elbakyan-4fa60a` (birinchi, Vercel davridagi versiya)
`main`ga faqat tarix sifatida qo'shilgan (`git merge -s ours`, kod
o'zgarmagan); uning ishi `main`da qayta qilingan (`docs/archive/phases`).

## 2. Nimalar qilindi

Yo'l xaritasidagi barcha kod bandlari bajarilgan va reja faylida `[x]` bilan
belgilangan. Belgilanmaganlari faqat sizning akkauntlaringizni talab qiladi:
Phase 0, 4.1.1 (BotFather) va 9.2.3 (pilot).

- **Phase 0 — Cloudflare.**
  - Ilova OpenNext orqali Workers'ga moslandi, `sharp` olib tashlandi.
  - R2 `aws4fetch` bilan ishlaydi. Har so'rovga alohida DB ulanishi ochiladi, Hyperdrive ixtiyoriy.
  - Cron `worker.ts` ichida.
  - Xavfsizlik: CSP va HSTS, import cheklovlari, login rate-limit.
- **Phase 1 — Rollar va o'qituvchilar.**
  - `users`da `is_admin` va `is_teacher` bayroqlari bor.
  - Har o'qituvchining ma'lumotlari alohida.
  - `/admin/teachers` sahifasida o'qituvchilar ro'yxati (masala, kurs va o'quvchi soni bilan), bloklash, parol havolasi va "Ko'rish" (view-as) rejimi.
- **Phase 2 — Yechimlar.**
  - Masalaga bir nechta yechim qo'shiladi.
  - Ular Word eksportida ham chiqadi.
  - ZIP importda `# Yechim` bo'limlari yechim sifatida saqlanadi.
- **Phase 3 — Testlar.**
  - Yopiq va ochiq testlar, "Sinab ko'rish" rejimi.
  - Qidiruv T-kod bo'yicha ishlaydi.
  - **XLSX import** bor, namuna fayl bilan. Xatoli qator bo'lsa, hech narsa yozilmaydi.
- **Phase 4 — Telegram.**
  - Bot webhook va initData tekshiruvi.
  - Mini App'da Telegram MainButton va safe-area ishlatiladi.
  - O'quvchilar va taklif havolalari, bildirishnomalar.
  - `/help` o'quvchi uchun qisqa yo'riqnoma bilan javob beradi.
- **Phase 5 — Kurs konstruktori.**
  - Bob → Stage → Point → Step tuzilmasi.
  - Tuzilma muharriri — bitta sahifa (`src/app/admin/courses/[id]/_editor`): `store.ts` o'zgarishni darrov ko'rsatadi va navbat bilan `saveDocAction`ga yuboradi; amallar (`DocOp`) `src/lib/courses/doc.ts`da, bazaga yozilishi `doc-ops.ts`da. Matn muharriri — `src/components/rich-editor`. Tekshiruv: `course-doc-smoke`.
  - Kurs sozlamalari, biriktirish, "O'quvchi ko'zi bilan" ko'rish.
  - **Kursdan nusxa olish.**
- **Phase 6 — O'quvchi Mini App'i.**
  - "Kurslarim" va steplar orasida surish (swipe).
  - Test darhol tekshiriladi.
  - Masala 1–5 rasm bilan yuboriladi.
  - "Baholarim" bo'limi.
- **Phase 7 — Baholash.**
  - `/admin/submissions` navbati va baholash ekrani.
  - Mini App'da o'qituvchi baholashi (`/tg/t`).
  - Jurnal va o'quvchi kartochkasi.
  - Har ball o'zgarishi `audit_log`ga yoziladi.
  - `due-reminders` va `teacher-digest` cron'lari.
- **Phase 8 — Admin paneli.**
  - `/admin/platform`: butun platforma bo'yicha sonlar va 30 kunlik grafik. Faqat admin bo'lgan hisob shu yerga tushadi.
  - `/admin/audit`: audit jurnali (o'qituvchi yaratildi/bloklandi, kurs holati yoki arxivlandi, ball qo'yildi/qaytarildi).
  - View-as rejimi o'qish uchun: yozish tugmalari yashiriladi va server ham rad etadi.
- **Phase 9 — Mustahkamlash.**
  - Mini App API rate limit (`rate_limits` jadvali, migratsiya `0028`):
    - har bir Telegram hisobi uchun 120 so'rov/daqiqa;
    - har bir o'quvchi uchun 20 javob/daqiqa;
    - har bir o'quvchi uchun 10 rasm yuborish / 10 daqiqa.
  - `submissions(status, created_at)` indeksi.
  - `scripts/permissions-smoke.ts`: ruxsatlar matritsasi, 124 tekshiruv HTTP orqali.
  - `scripts/load-test.ts`: lokalda 200 ta o'quvchidan 200 ta javob ham muvaffaqiyatli.
  - Haftalik rasm backup workflow'i (`.github/workflows/submissions-backup.yml`).
  - Qo'llanmalar: o'qituvchi uchun `docs/teacher-guide.md`, o'quvchi uchun bot `/help` yo'riqnomasi.
- **Mavzu tuzatishi:** 414 ta masala ota-mavzudan ichki mavzuga ko'chirildi.
  - Skript: `scripts/move-to-leaf-topics.ts`, ro'yxat: `scripts/data/leaf-topic-moves.json`.
  - **Production'da hali ishlatilmagan.**

Tekshiruv skriptlari (`npm run smoke`, `scripts/run-all-smokes.sh`) faqat lokal bazada ishlaydi va R2'ga tegmaydi.

Migratsiyalar: `0018`–`0041` (`0030` — yetishmagan indekslar, `0031` — kursning birinchi e'lon qilingan vaqti, `0032` — bajarilish qoidasi, `0033` — o'quvchi so'rovlari, `0034`–`0036` — import v3, `0037` — manbasiz masala, `0038` — import jarayoni, `0039` — yagona admin va sotuv, `0040` — kurslar importi, `0041` — olimpiadalar va public bank). Ularning hammasi qo'lda yozilgan: drizzle snapshotlari 0003 da to'xtagan. Shu sababli `npm run db:generate` va `npm run db:push` o'chirilgan — ishga tushirsangiz, tushuntirish bilan to'xtaydi.
Yangi migratsiya qo'shsangiz, `meta/_journal.json`dagi `when` qiymati oldingisidan katta bo'lishi shart.

## 3. Nimalar qilish kerak

### 2026-12-05 auditida tuzatilganlar

Reja va topilmalar: [`docs/superpowers/plans/2026-12-05-full-audit.md`](superpowers/plans/2026-12-05-full-audit.md).
Avval "ma'lum kamchilik" bo'lgan quyidagilar endi tuzatilgan:

- Formula editoridagi `flushSync` ogohlantirishi.
- Bir qatorda yozilgan `$$…$$` endi markazda chiqadi.
- Sanalar Toshkent vaqti bilan ko'rsatiladi.
- Mini App tanlangan rolni eslab qoladi.
- Kursga biriktirilganda (va kurs nashr qilinganda) o'quvchiga bot xabar yuboradi.
- To'g'ri test javobi yoki qadam bali o'zgarsa, eski javoblar qayta baholanadi.

Yangi xatti-harakatlar:

- **DB zaxirasi endi yopiq bucket'siz ishlamaydi.** `db-backup.yml` `R2_BACKUP_*` secret'lari bo'lmasa xato bilan to'xtaydi va ommaviy uploads bucket'iga yozmaydi. Pastdagi 1-qadamni bajarmaguningizcha zaxira olinmaydi.
- Ichida masala yoki test bo'lgan mavzu, manba va metodga ichki element qo'shib bo'lmaydi (avval masalalarni ko'chirish kerak). Sikl hosil qiladigan ko'chirish ham rad etiladi.
- Login cheklovi endi (email + IP) bo'yicha: begona odam o'qituvchini bloklab qo'ya olmaydi.
- Admin panel telefonda ochiladigan menyu bilan ishlaydi.

### Ma'lum kamchiliklar (hali tuzatilmagan)

- Eng yaqin ichki mavzuga qo'yilgan 229 ta masala ko'rib chiqilishi kerak. P0000579 matni buzilgan, P0003875 aslida graflar nazariyasi.
- Lokal `next dev` xotira chegarasiga yetganda o'zini qayta ishga tushiradi. HTTP smoke'lar buni qayta urinish bilan o'tkazadi.
- `scripts/seed-olympiad-topics.ts` va `scripts/seed-mathnet-topics.ts` hozirgi sxemaga mos emas (`ownerId` yo'q) — faqat tarix sifatida turibdi.

### Deploy uchun sizning qadamlaringiz (Phase 0)

1. **Shoshilinch.** Eski zaxira nusxalar ommaviy uploads bucket'da turibdi. **Yopiq bucket** yarating va GitHub secret'larini qo'shing: `R2_BACKUP_BUCKET_NAME`, `R2_BACKUP_ACCESS_KEY_ID`, `R2_BACKUP_SECRET_ACCESS_KEY` (`docs/restore.md`). Keyin uploads bucket'dagi `backups/` ichidagi eski fayllarni qo'lda o'chiring. Agar ular tashqaridan ochilgan bo'lsa (`curl -I <R2_PUBLIC_URL>/backups/backup-<sana>.sql.gz` 200 qaytarsa), barcha o'qituvchilarga yangi parol havolasi bering va `SESSION_SECRET`ni almashtiring.
   - Haftalik rasm backup'i uchun yana bitta R2 token kerak: `sadikov-kamal-submissions` bucket'iga o'qish huquqi va backup bucket'iga yozish huquqi bilan. Uni GitHub secret'lari sifatida qo'shing: `R2_SUBMISSIONS_BACKUP_ACCESS_KEY_ID`, `R2_SUBMISSIONS_BACKUP_SECRET_ACCESS_KEY`.
2. Workers **Paid** rejasini yoqing (bundle ~4 MB).
3. `wrangler secret put` bilan qo'shing: `DATABASE_URL`, `R2_*`, `CRON_SECRET`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`, `TELEGRAM_BOT_USERNAME`, `APP_URL`.
4. O'quvchi rasmlari uchun yopiq bucket: `npx wrangler r2 bucket create sadikov-kamal-submissions`. Ommaviy kirish o'chiq qolsin.
5. Workers Builds yoki CI orqali deploy. Ixtiyoriy: Hyperdrive. 
6. BotFather'da bot yarating, Mini App URL'i `https://<domen>/tg`. Keyin `scripts/telegram-setup.ts` bilan webhook o'rnatiladi. Bot allaqachon sozlangan bo'lsa ham, shu deploydan keyin skriptni **qayta** ishga tushiring: endi bot bloklangan/ochilganini (`my_chat_member`) ham qabul qiladi.

### Deploy tartibi (muhim)

- `npm run deploy` avval migratsiyalarni, keyin kodni ishga tushiradi. `0021` `users.role` ustunini o'chiradi. Bu paytda eski kod hali ishlayotgan bo'lsa (Vercel yoki eski Worker), login buziladi.
  - Xavfsiz yo'l: avval `0021`siz deploy qiling, yangi kod ishga tushgach `0021`ni alohida qo'llang.
  - Yoki qisqa uzilishga rozi bo'ling.
- `0022`–`0041` birga va tartib bilan qo'llanishi kerak. Drizzle o'zidan eskiroq migratsiyani indamay o'tkazib yuboradi.
- Deploydan keyin staging URL bilan yuklama testi: `SMOKE_BASE_URL=<staging> SMOKE_TG_BOT_TOKEN=<bot token> LOAD_P95_MS=1500 NODE_OPTIONS=--conditions=react-server npx tsx scripts/load-test.ts`. Test vaqtida Cloudflare dashboard'da Workers CPU va Hyperdrive ulanishlarini kuzating. Eslatma: skript fixture'larni `DATABASE_URL` bazasiga yozadi va keyin o'chiradi, shuning uchun uni faqat staging bazasida ishlating.
- Pilot (9.2.3): 1 o'qituvchi va 10–20 o'quvchi, 2 hafta.
- Deploydan keyin: `DATABASE_URL=<prod> npx tsx scripts/move-to-leaf-topics.ts`. Bu avval faqat ko'rsatadi, hech narsa yozmaydi. Natija to'g'ri bo'lsa, `--apply` bilan qayta ishga tushiring.

## 4. Yangi kompyuterda sozlash

```bash
git clone https://github.com/sadikovkamal/sadikov-kamal.git
cd sadikov-kamal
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
