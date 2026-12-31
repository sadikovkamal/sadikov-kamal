# Admin Guide

Operational manual for the humans running Sadikov Kamal. If you're a
developer, read `README.md` first; this doc assumes the app is already
deployed and you're managing day-to-day content.

---

## Kurs sotish (qisqacha)

Platformada bitta admin bor: masalalar, testlar, kurslar va sotuv faqat
uniki. O'quvchilar kursni Telegram ilovada oladi va o'qiydi.

### 1. To'lovni sozlash — **Sozlamalar**

| Usul | Nima kerak | Kurs qachon ochiladi |
|---|---|---|
| Telegram Stars | kurs sozlamasida Stars narxi | darhol |
| Click / Payme | @BotFather → Payments tokeni, serverda `TELEGRAM_PAYMENT_PROVIDER_TOKEN` | darhol |
| Kartaga o'tkazma | Sozlamalar → karta yo'riqnomasi | siz tasdiqlaganda |

**Telegram ID**ingizni ham kiriting va botga `/start` yuboring: yangi
buyurtma va yangi ustoz haqida bot sizga yozadi.

### 2. Kurs narxi — kurs → **Sozlamalar → Sotuv**

- so'm narxi qo'yilsa — kurs do'konda ko'rinadi; `0` — bepul;
- bo'sh — sotuvda yo'q, faqat 100% promokod, taklif havolasi yoki qo'lda
  biriktirish bilan ochiladi.

Shu yerdagi **Kurs havolasi**ni kanalga yoki o'quvchiga yuboring.

### 3. **Promokodlar**

100% — kurs bepul ochiladi, kamrog'i — chegirma. Kodni bitta kursga va necha
marta ishlashiga cheklash mumkin. Bitta kursga berilgan kodning tayyor
havolasi bor: o'quvchi uni ochsa, kod o'zi qo'yiladi.

### 4. **Buyurtmalar**

Kartaga o'tkazma tushganini tekshirib, **Tasdiqlash**ni bosing. **Qaytarish**
kursni yopadi: Stars avtomatik qaytadi, so'mni esa o'zingiz qaytarasiz.

### 5. O'quvchi, ustoz va javoblar

- O'quvchi masalani daftarda yechib, "Yechdim" deb belgilaydi. Masala javobi
  va yechimi unga hech qachon ko'rinmaydi.
- Ustozni o'quvchi havola orqali belgilaydi. Javob va yechimlarni faqat
  ustoz ko'radi, ballni ham u qo'yadi (`docs/teacher-guide.md`).
- O'quvchi havolani o'zining ikkinchi hisobiga yoki sinfdoshiga ham yuborishi
  mumkin. Shuning uchun har yangi ustoz haqida bot sizga yozadi; shubhali
  bo'lsa, kurs → **O'quvchilar** bo'limida ism yonidagi × bilan olib tashlang.

### Parol unutilsa

```bash
DATABASE_URL='<production URL>' NEW_PASSWORD='<kamida 12 belgi>' \
  npx tsx scripts/reset-admin-password.ts
```

---

## Public va Private

Har bir masala va test savoli **Private** holatda qo'shiladi: u faqat kurs va
olimpiadalarda ishlatiladi. **Public** qilinsa, Mini App'dagi "Masalalar"
bo'limida hamma o'quvchiga ko'rinadi.

- Bittasi: ro'yxatdagi yoki savol sahifasidagi tugmacha.
- Ko'pi: **Masalalar** yoki **Testlar**da filtrlang, so'ng "Ro'yxatdagi N
  tasini: **Public qilish**".
- O'quvchi masalaga son bilan javob yozsa, ilova uni o'zi tekshiradi. Boshqa
  hollarda o'quvchi o'zini o'zi belgilaydi.
- Kursda ishlatilgan masalaning javobi public bankda ko'rsatilmaydi.

## Olimpiada va testlar

**Olimpiada va testlar → Yangi olimpiada / Yangi test.**

1. **Savollar**: test bankidan tanlang yoki mavzu va daraja bo'yicha tasodifiy
   qo'shing. Har savolga ball qo'ying.
2. **Sozlamalar**: boshlanish va tugash (Toshkent vaqti), davomiyligi, xato
   uchun jarima, o'tish chegarasi, urinishlar soni, savollarni aralashtirish,
   javoblar qachon ochilishi, kim ko'rishi (hamma yoki havola orqali).
3. **E'lon qilish**. Olimpiada uchun ikkala vaqt ham shart.

Birinchi o'quvchi boshlagach, savollar tarkibi o'zgarmaydi. Vaqt tugasa, ish
o'zi topshiriladi. "Eslatish"ni bosgan o'quvchiga bot boshlanishdan oldin
yozadi, olimpiada tugagach natijasini yuboradi.

Yangi savollarni olimpiadagacha Private qoldiring.

### Telegram botni yangilash

**Sozlamalar → Telegram bot → Botni yangilash** bot buyruqlari, tavsifi va
"Ochish" tugmasini yangilaydi. Yangi versiya chiqqanda bir marta bosing.

## Kurs yozish — bitta sahifada

**Kurslar → kurs → Tuzilma.** Butun kurs bitta hujjat: sarlavhalar — kichik kurs, mavzu va bo'lak, ular orasida qadamlar (matn, video, masala, test). «Saqlash» tugmasi yo'q, o'zgarish o'zi saqlanadi — holati o'ng yuqorida ko'rinadi. Internet uzilsa, o'zgarishlar navbatda kutadi va aloqa qaytganda yuboriladi; **«Aloqa yo'q» turganda sahifani yopmang**.

- **Enter** — davom etish: kichik kurs nomi → mavzu → bo'lak → matn.
- **`/`** — matn ichida blok qo'shish: video, bankdan masala/test, yangi test, yangi masala, bo'lak, mavzu, kichik kurs, formula, rasm. Yozib qidirsa bo'ladi: `/video`.
- **+** (chap chetda) — shu blokdan keyin qo'shish.
- **⋮⋮** — suring: ko'chirish (boshqa bo'lak yoki mavzuga ham); bosing: menyu (yuqoriga, pastga, yashirish, o'chirish, bo'lakda — barcha topshiriqlarga muddat). Telefonda surish yo'q, menyudan foydalaning.
- Matn: `# `, `- `, `1. `, `> `, `**qalin**`, `$x^2$` yozilganda darrov shaklga kiradi; belgilangan matn ustida asboblar chiqadi. Bo'sh qatorga YouTube havolasi qo'yilsa — video bo'ladi. Jadval va kod bloklari Markdown ko'rinishida tahrirlanadi.
- **Ball** va **muddat** masala/test kartasining tepasida. Test shu yerning o'zida tahrirlanadi va bankda ham o'zgaradi; masala bankda tahrirlanadi (kodini bosing).
- O'quvchi javob bergan qadam o'chirilmaydi, faqat yashiriladi.

## Kurslarni ZIP bilan import qilish

Fayl formati: [`course-format.md`](course-format.md). Uni kurs yozadigan
Claude'ga bering, tayyor namuna `docs/examples/sample-course.zip`da.

1. Kurs `ref` bilan ishlatadigan masalalarni avval `/admin/problems/new` →
   **ZIP import** orqali bankka kiriting. Mavzular (`T1.1` kabi) ham oldindan
   `/admin/topics`da bo'lsin.
2. **Kurslar → ZIP import** → faylni tanlang → **Tekshirish**. Bu bosqichda
   hech narsa yozilmaydi.
3. Xato bo'lsa, fayl nomi va qator raqami ko'rinadi. Bankda topilmagan
   `ref`larni **Nusxa olish** bilan olib, ZIP'ni yozgan joyga yuboring.
4. **Importni boshlash**. Internet uzilib qolsa, shu oynada yoki
   `/admin/imports`da **Davom ettirish**ni bosing.
5. Yangi kurs **qoralama** holatida va narxsiz qo'shiladi. Narxini qo'yib,
   o'zingiz nashr etasiz.

Tuzatilgan ZIP'ni qayta import qilish xavfsiz: o'quvchilarning natijalari,
narx, holat va sozlamalar saqlanadi. Panelda qo'lda o'zgartirilgan nom va
matnlar esa fayldagisi bilan almashadi. Panelda tuzatgan bo'lsangiz, avval
kurs sahifasidan **ZIP yuklab olish** bilan oling va keyingi o'zgarishni
o'sha faylda qiling.

Xato import: `/admin/imports` → **Bekor qilish**. O'quvchi tekkan narsalar
qoladi, sababi ro'yxatda ko'rinadi.

**Qo'shimcha kichik kurs** (kurs → kichik kurs → belgi): kurs foiziga
kirmaydi va keyingi kichik kurslarni to'smaydi.

O'quvchi Mini App'da nimani ko'radi:

- Do'kon va "Kurslarim"da kurslar katta kurslar bo'yicha yig'iladi, ichida
  sizdagi tartibda turadi.
- Kurs taklifida natija va "Avval o'tiladi" yoziladi. Bu tavsiya: kursni
  olishni to'smaydi. Hali nashr qilinmagan kurslar u yerda ko'rinmaydi.
- Kurs sahifasida har kichik kurs alohida kartada: natijasi va bajarilgan
  ulushi bilan. Kichik kurs tugagach, tabrik va natijasi chiqadi.

## Logging in

- Production: `https://<your-domain>/login`
- Local dev: `http://localhost:3000/login`

Initial credentials: whatever you set as `SEED_ADMIN_EMAIL` /
`SEED_ADMIN_PASSWORD` when running `npm run db:seed` against the
production DB. Store them in a password manager — there is no email
recovery flow; change the password on **Sozlamalar**, or reset it with
`scripts/reset-admin-password.ts`.

### Rate limit

After 5 failed attempts within 15 minutes, login is blocked for that
IP address AND for that email until the window expires. To unlock
immediately, an operator with DB access can run:

```sql
DELETE FROM login_attempts WHERE identifier = 'ip:<your-ip>';
DELETE FROM login_attempts WHERE identifier = 'email:<your-email>';
```

The `cleanup-login-attempts` cron also clears the table once a day.

---

## Adding problems

### One at a time

1. Navigate to `/admin/problems/new`.
2. Fill in the metadata: source, year, problem number, classes (5–11),
   topics.
3. Write the problem in Markdown in the left editor:
   - Inline math: `$f(x) = x^2$`
   - Display math: `$$\int_0^1 x \, dx = \tfrac12$$`
   - GFM tables, task lists, and code blocks all work.
4. Drag images into the editor — they upload to R2 and the markdown
   reference (`![filename](public-url)`) is inserted at the cursor.
5. Switch to the **Yechim** tab to add a solution (optional).
6. Click **Yaratish**. You're redirected to `/admin/problems/{id}`.

### In bulk (recommended for olympiad PDFs and outside banks)

1. Get the source: PDF, scanned book pages, web-page text, or an export
   from another bank.
2. Make sure the sources, topics and age categories it needs exist —
   import them from XLSX on `/admin/sources`, `/admin/topics`,
   `/admin/age-categories` (**XLSX import**; give each row a `slug` such
   as `M3781` or `N1.5` so problems can refer to it by that name).
3. Open Claude or ChatGPT in a fresh chat, paste the prompt from
   `docs/ai-import-prompt.md`, then the source material.
4. Save the returned `problems.md` in a folder with an `images/`
   subfolder (PNG, JPEG, GIF or SVG; up to 10 per problem):

   ```
   imo-2024/
   ├── problems.md
   └── images/
       ├── imo-2024-p1-fig1.png
       └── imo-2024-p3-fig1.svg
   ```

5. Zip the folder. **Use Python or 7-zip on Windows** — Windows'
   `Compress-Archive` produces backslash-separated paths that the
   importer can't read. Reference command:

   ```bash
   python -c "
   import zipfile, os
   with zipfile.ZipFile('imo-2024.zip', 'w', zipfile.ZIP_DEFLATED) as zf:
       for root, _, files in os.walk('imo-2024'):
           for f in files:
               full = os.path.join(root, f)
               arc = os.path.relpath(full, 'imo-2024').replace(os.sep, '/')
               zf.write(full, arc)
   "
   ```

6. Go to `/admin/problems/new` → **ZIP import** → upload → **Tekshirish**.
7. Review the per-problem report: each row is **yangi** (new),
   **yangilanadi** (an existing problem with the same `external_id` is
   rewritten, its code kept) or shows its errors.
8. If some rows have errors, either fix the source and re-upload, or
   choose **Xatolarni o'tkazib yuborish** to import the good ones now.
9. **Importni boshlash** → confirm. The result dialog links the CSV
   report and the import history.

Tests go the same way from `/admin/tests` → **XLSX import** (an `.xlsx`,
or a `.zip` with `tests.xlsx` + `images/` when questions have pictures).

### Rules of thumb

- Hard caps: 500 problems / rows per file; the size limits are in
  `docs/format-spec.md`.
- **Always Tekshirish before importing.** Nothing is written during the
  check.
- **Duplicates are not skipped.** A problem or test without
  `external_id` is always created anew, so re-uploading the same file
  creates copies. Give every item a stable `external_id` (its id in the
  outside bank): re-importing then **updates** the existing rows instead
  of duplicating them. The same `external_id` twice in one file is an
  error.
- Made a mistake? `/admin/imports` lists every run; **Bekor qilish**
  deletes the rows that run created (rows used in courses are listed and
  need confirmation; rows students worked on are kept). Rows the run
  updated are not reverted.

### Format spec quick reference

See `docs/format-spec.md` for the full version (v3; v2 files still
work). The problem frontmatter:

```yaml
external_id: M3781-b1-01       # optional, unique → upsert
level: 3                       # optional, 0–5
source: M3781                  # code (S000001) or slug, leaf only
age_categories: [A000011]      # codes or slugs, at least one
topics: [T000042, N1.5]        # codes or slugs, leaves, at least one
original_lang: ru              # optional, with "# Asl matn"
```

Sections: `# Shart` (required), then optional `# Javob`, `# Yechim`,
`# Yechim 2`…, `# Asl matn`.

---

## Masalalarni chop etish

Talabalarga tarqatma material tayyorlash uchun bir nechta masalani Word
hujjati (`.docx`) sifatida yuklab olish mumkin.

### Tanlash

1. `/admin/problems` ga o'ting.
2. Kerakli filtrlarni qo'ying — manba, yosh, mavzu, metod, qidiruv. Filtr
   o'zgarganda **tanlanganlar saqlanib qoladi**, shuning uchun:
   - bitta mavzudan 10 ta belgilab,
   - filtrni boshqa mavzuga o'tkazib,
   - yana 5 ta belgilash mumkin — modal'da hammasi (15 tasi) ko'rinadi.
3. Tanlash sahifa qayta yuklansa ham (`Ctrl+R`) saqlanadi (lokalStorage).
   Ikki tab ochiq bo'lsa, tablar mustaqil ishlaydi.
4. Tanlanganlar soni `BULK_OP_LIMIT` (hozircha 500) dan oshmasligi kerak —
   aks holda barcha bulk amallar tugmalari nofaol bo'ladi.

### Chop etish modali

Yuqori panelda "**Chop etish**" tugmasi bosilsa, ikki panelli modal
ochiladi:

- **Chap panel — sozlamalar**:
  - **Hujjat**: sarlavha, shrift o'lchami (10–14pt), qator oralig'i
    (1.0 / 1.15 / 1.5), sahifa chegarasi (tor / oddiy / keng), raqamlash
    uslubi (`1.` / `1)` / `Masala 1.`).
  - **Har masala ma'lumoti**: har bir masala ostida qo'shimcha qatorda
    qaysi metadatani ko'rsatish — kod, manba, mavzular, yosh toifalari,
    metodlar. Default'da hammasi o'chiq — faqat masala matni.
  - **Tanlanganlar (N ta)**: ro'yxat. Har qator yonida `↑ ↓` tugmalari
    bilan tartibni o'zgartirish, `×` bilan tanlovdan chiqarish.
- **O'ng panel — preview**: A4 o'lchamli oq sahifa, Times New Roman,
  taxminiy Word ko'rinishi. Matematik formulalar KaTeX bilan
  ko'rsatiladi. Eslatma: Word'da sahifa chegaralari biroz farq qilishi
  mumkin — preview taxminiy.

Pastdagi "**Yuklab olish .docx**" tugmasi bosilsa, server faylni tayyorlab
yuklab olishni boshlaydi. Fayl nomi: `masalalar-YYYY-MM-DD.docx`.

### Word'da nima ko'rinadi

- Matematik formulalar **native Office Math** (OMath) sifatida chiqadi —
  Word'da formula sifatida tahrirlanishi mumkin, plain text emas.
- Masala rasmlari masala matnidan keyin alohida qatorda joylashadi.
- Sahifalar tabiiy ravishda to'ladi — masala sig'maydigan bo'lsa
  avtomatik keyingi sahifaga o'tadi.

### Cheklovlar (v1)

- Hozircha faqat masala matni chop etiladi — yechim/javob bo'limi yo'q.
- PDF emas, faqat `.docx`. Agar PDF kerak bo'lsa, Word'da "Save As PDF"
  qiling.
- Shablon (template) saqlash imkoniyati yo'q — har safar parametrlarni
  qayta sozlash kerak.

---

## Managing taxonomy

### Topics (`/admin/topics`)

Hierarchical. The bulk importer never creates topics: add them by hand
or with **XLSX import** (`name`, `description`, `slug`, `parent_id` or
`parent_slug`; an existing slug updates that topic). The optional slug
is editable in **Tahrirlash** and can be used in import files in place
of the `T######` code.

Deleting a topic with associated problems is blocked (FK restrict);
the UI surfaces "O'chirib bo'lmadi: bu mavzuga bog'liq masalalar
bor". Reassign or delete the problems first.

### Sources (`/admin/sources`)

Flat list. The kind enum (`olympiad`, `book`, `course`, `other`) is
mostly for filtering on a future public site; pick a sane value but
don't agonize. The `country` field is also a hint — set "UZ" for
Uzbek olympiads.

Same FK-restrict behavior as topics.

---

## Backups

Daily at 02:00 UTC, the GitHub Actions workflow at
`.github/workflows/db-backup.yml`:

1. Compares a hash of the data (`scripts/db-fingerprint.sql`) with the last
   backup's; on a scheduled run with no changes it stops here, which saves
   Neon's transfer quota. Otherwise it runs
   `pg_dump --no-owner --no-privileges` against `PROD_DATABASE_URL`.
2. Gzips the dump.
3. Uploads to `backups/backup-YYYY-MM-DD.sql.gz` in the private backup
   bucket (`R2_BACKUP_BUCKET_NAME`).
4. Keeps the newest 30 backups and deletes the rest (by count, not age,
   so a long pause in backups never wipes them all).

Required GitHub secrets in **Settings → Secrets and variables →
Actions**:

| Secret | Value |
|---|---|
| `PROD_DATABASE_URL` | The Neon connection string |
| `R2_ACCOUNT_ID` | Same as the Worker secret |
| `R2_BACKUP_BUCKET_NAME` | A private bucket (no public URL), e.g. `sadikov-kamal-backups` |
| `R2_BACKUP_ACCESS_KEY_ID` | R2 token with Object Read & Write on that bucket |
| `R2_BACKUP_SECRET_ACCESS_KEY` | Its secret |
| `R2_BUCKET_NAME` | The uploads bucket — only used to check the backup bucket is a different one |

To trigger a manual run: Actions tab → "Daily DB Backup" → **Run
workflow**.

> ⚠️ The workflow fails until the three `R2_BACKUP_*` secrets exist, and
> refuses to run if the backup bucket is the public uploads bucket. Dumps
> written there by older versions must be deleted by hand — see
> `docs/restore.md` → "Backup security".

### Restoring from a backup

```bash
# 1. Download the dump from R2 (any S3-compatible CLI):
aws s3 cp \
  "s3://$R2_BACKUP_BUCKET_NAME/backups/backup-2026-05-04.sql.gz" \
  ./backup.sql.gz \
  --endpoint-url "https://$R2_ACCOUNT_ID.r2.cloudflarestorage.com"

# 2. Decompress
gunzip backup.sql.gz

# 3. Restore into a fresh DB (do NOT restore over a populated DB)
psql "$RESTORE_TARGET_URL" < backup.sql
```

Test the restore process at least once after setting it up — a backup
you've never restored from might not work.

---

## Cron jobs

Cloudflare Cron Triggers (`triggers.crons` in `wrangler.jsonc`) run five
jobs; `worker.ts` maps each schedule to its route and calls it with
`Authorization: Bearer $CRON_SECRET` (a Worker secret):

| Cron | Schedule | Effect |
|---|---|---|
| `/api/cron/cleanup-sessions` | `0 3 * * *` | Removes `sessions` rows where `expires_at < now()` |
| `/api/cron/cleanup-login-attempts` | `0 5 * * *` | Removes `login_attempts` rows older than 24h |
| `/api/cron/due-reminders` | `0 * * * *` | Reminds students about deadlines within 24h |
| `/api/cron/mentor-digest` | `0 14 * * *` | Tells mentors how many solved problems wait (19:00 Tashkent) |
| `/api/cron/exams` | `*/30 * * * *` | Closes exams whose time ran out, sends reminders and results |

> R2 has no auto-cleanup cron. Single-problem editor uploads under
> `problems/draft/` are referenced by saved problems' markdown bodies
> (we don't re-key images on save), so any cron that swept the prefix
> would cause data loss. Orphan images from abandoned drafts accumulate
> at ~$0.015/GB on R2 — negligible at MVP scale.

Manual run for testing:

```bash
curl -H "Authorization: Bearer $CRON_SECRET" \
  https://<your-domain>/api/cron/cleanup-sessions
```

Without the bearer token: 401. Without `CRON_SECRET` configured at
all on the server: 503. Past runs and failures: Worker → Settings →
Triggers → Cron Triggers; logs in Worker → **Logs** or `npx wrangler tail`.

---

## Common issues

**"Image not loading after publish"** — R2 propagation can take a few
seconds. If the URL persists in returning 404, check the public URL
in the markdown matches an actual object in the bucket
(`/admin/test/upload` is a quick way to verify R2 itself is healthy).

**"Bulk import created duplicates"** — the importer does not detect
duplicates by content. Undo the run on `/admin/imports`, add an
`external_id` to every problem / test, and import again: from then on
the same `external_id` updates the existing row instead of creating a
copy.

**"Login locked out"** — wait 15 minutes, or clear `login_attempts`
via the SQL snippet above.

**"Server action body exceeded 4 MB"** — single image uploads go through
a server action capped at 4 MB (`next.config.ts`'s
`experimental.serverActions.bodySizeLimit`). Shrink the image. Bulk-import
ZIPs don't hit this: the browser uploads them straight to R2.

**"Sentry quota exceeded"** — if you wired up Sentry, the free tier
caps at 5K events/month. Add `beforeSend` filters in
`sentry.server.config.ts` to drop expected errors (zod validation
errors in actions are a common culprit).

---

## Going further

When the time comes:

- **Public read access** — add a `/problems` route without
  `requireAdmin()` so visitors can browse the catalog with solutions
  hidden until clicked.
- **Custom R2 domain** — `assets.yourdomain.com` removes the rate
  limit on `pub-*.r2.dev`. Plan migration of existing markdown URLs
  before doing this — see `phase-10-polish-and-production.md`.
