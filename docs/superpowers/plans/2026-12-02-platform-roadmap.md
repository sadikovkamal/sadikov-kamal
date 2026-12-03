# Platforma yo'l xaritasi: yechimlar, testlar, Telegram kurs platformasi

> Holat: **Phase 1–9 kodi tayyor** (2026-12-03). Qolganlari foydalanuvchi
> akkauntlari kerak bo'lgan qadamlar: Phase 0 (deploy, cutover, backup bucket),
> 4.1.1 (BotFather) va 9.2.3 (pilot). Sana: 2026-12-02 · Tahrir: 3
> Tuzilma: **Phase → Stage → Point**. Har bir Stage oxirida "Tayyor mezoni"
> bor. U bajarilmaguncha keyingi Stage boshlanmaydi.
> Hajm belgilari: **S** (≤ 2 kun), **M** (3–5 kun), **L** (1–2 hafta).

---

## 0. Kontekst va qabul qilingan qarorlar

**Hozirgi holat.** Masalalar banki (Next.js 16 + Drizzle + Neon Postgres +
Cloudflare R2). Bazada 1 foydalanuvchi (`super_admin`) va uning 5094 masalasi,
76 mavzu, 48 manba, 1 metod bor. Hosting Cloudflare Workers'ga ko'chirilmoqda
(`feat/cloudflare-workers` branch).

**Foydalanuvchi bilan kelishilgan qarorlar:**

| # | Qaror |
|---|---|
| 1 | Email takrorlanmaydi. Bitta hisob bir vaqtda **admin ham, o'qituvchi ham** bo'la oladi. |
| 2 | Hozirgi hisob admin + o'qituvchi bo'ladi. Barcha mavjud masalalar va taksonomiya **shu o'qituvchiga** tegishli bo'ladi. |
| 3 | Yangi o'qituvchining masalalar banki **bo'sh** boshlanadi. **Taksonomiya** (mavzu, metod, manba, yosh toifasi) ham har bir o'qituvchida **o'ziniki**. |
| 4 | Bitta masalada **bir nechta yechim** bo'lishi mumkin. |
| 5 | Testlar: **ochiq** (avtomatik tekshiriladi) va **yopiq** (variantli, **bitta** to'g'ri javob). |
| 6 | Rollar va kirish nuqtalari: **admin** faqat veb (kompyuter); **o'qituvchi** veb panel + Telegram Mini App; **o'quvchi** faqat Telegram Mini App. |
| 7 | Admin o'qituvchini **email + Telegram ID** orqali qo'shadi. O'qituvchi o'quvchini **Telegram ID** yoki **taklif havolasi** orqali qo'shadi. Ism-familiyani **o'qituvchi kiritadi**. |
| 8 | Bitta o'quvchi **bir nechta o'qituvchida** o'qiy oladi. U faqat o'qituvchi **biriktirgan kurslarni** ko'radi. |
| 9 | Kurs tuzilmasi: **Bob → Stage → Point → Step**. Step turlari: **matn, masala, test, video (YouTube)**. |
| 10 | Bo'limlar standart holatda ochiq. O'qituvchi kursni **ketma-ket ochilish** rejimiga o'tkaza oladi. |
| 11 | O'quvchi masala yechimini **rasm** qilib yuboradi. O'qituvchi **qo'lda ball** qo'yadi. Maksimal ballni o'qituvchi belgilaydi. |
| 12 | Qayta topshirish, muddat (deadline) va yechimni o'quvchiga ko'rsatish vaqti o'qituvchi tomonidan **sozlanadi**. |
| 13 | Natijalar jurnali faqat platforma ichida ko'rsatiladi (Excel eksport yo'q). Bot **bildirishnoma** yuboradi. |
| 14 | Admin barcha o'qituvchilarning kurs va o'quvchilarini **ko'ra oladi** (faqat o'qish uchun). |
| 15 | Til hozircha faqat o'zbek (lotin). To'lov tizimi hozircha kerak emas. Telegram bot **noldan** yaratiladi. |

**Vazifalar taqsimoti (qaysi ish qayerda bajariladi):**

| Imkoniyat | Admin (veb) | O'qituvchi (veb) | O'qituvchi (Mini App) | O'quvchi (Mini App) |
|---|---|---|---|---|
| O'qituvchilarni boshqarish | ✔ | | | |
| Masala, yechim, test banki | ko'rish | ✔ | | |
| Kurs yaratish va tahrirlash | ko'rish | ✔ | | |
| O'quvchi qo'shish va kursga biriktirish | ko'rish | ✔ | ✔ | |
| Baholash, jurnal | ko'rish | ✔ | ✔ | |
| Kursni o'qish, javob yuborish, baholarini ko'rish | | | | ✔ |

Kurs tuzish mobil telefonda noqulay, shuning uchun u faqat vebda bo'ladi.
O'qituvchining Mini App'i tezkor ishlar uchun: baholash, o'quvchi qo'shish va
jurnalni ko'rish.

---

## 1. Arxitektura tamoyillari

- **Bitta ilova, bitta Worker.** Mini App shu Next.js ilovasining `/tg/*` route
  guruhi bo'ladi. Alohida backend yo'q. Bot webhook ham shu Worker'da ishlaydi
  (`/api/telegram/webhook`).
- **Ma'lumotlarni ajratish (multi-tenant)** `owner_id` ustuni orqali amalga
  oshadi. O'qituvchiga tegishli har bir so'rov **markaziy helper** orqali
  o'qituvchi bo'yicha filtrlanadi (`scopeToTeacher(userId)`). Admin ko'rish
  rejimida filtr olib tashlanadi, lekin yozish taqiqlanadi.
- **Mini App autentifikatsiyasi state'siz ishlaydi:**
  - Har bir API so'rov `Authorization: tma <initData>` header bilan keladi.
  - Server imzoni bot token asosida HMAC-SHA256 (WebCrypto) bilan tekshiradi.
    `auth_date` 24 soatdan eski bo'lsa, so'rov rad etiladi.
  - Sessiya jadvali kerak emas. Bloklash darhol ishlaydi, chunki
    `disabled_at` har so'rovda tekshiriladi.
  - Cookie ishlatilmaydi: Telegram veb-versiyasida Mini App iframe ichida
    ochiladi va u yerda cookie ishonchsiz.
- **O'quvchi rasmlari yopiq bucket'da** saqlanadi (`*-submissions`, R2
  binding orqali). Ommaviy URL bo'lmaydi.
  - `<img>` teg `Authorization` header yubora olmaydi. Shuning uchun rasm
    `/api/files/<key>?exp=…&sig=…` ko'rinishidagi havola orqali ochiladi.
    Havolani server huquqni tekshirgandan keyin 10 daqiqaga imzolab beradi.
- **Editor qayta ishlatiladi.** Mavjud `ProblemBodyEditor` (Tiptap + MathLive
  + KaTeX) yechimlar, test savollari va kurs matnlari uchun ham ishlaydi.
  Yangi editor yozilmaydi. Rasmlar masaladagi kabi `r2:` havolalari bilan
  saqlanadi.
- **Workers chegaralari:** 128 MB xotira, CPU limiti (`limits.cpu_ms`) va 6 ta
  parallel ulanish. Bildirishnomalar `ctx.waitUntil` orqali yuboriladi. Hajm
  oshsa, Cloudflare Queues'ga o'tiladi. Har bir yangi cron `wrangler.jsonc`
  ichidagi `triggers.crons`ga va `worker.ts` ichidagi `CRON_ROUTES`ga qo'shiladi.

---

## 2. Ma'lumotlar modeli (yakuniy ko'rinish)

```
users                (mavjud, kengaytiriladi)
  + is_admin bool, is_teacher bool, telegram_id bigint unique null,
    disabled_at timestamptz null
  - role enum  → is_admin'ga ko'chiriladi, keyin o'chiriladi
password_tokens      token_hash, user_id, expires_at, used_at  — parol o'rnatish havolasi

problems             created_by — egasi sifatida ishlatiladi (NOT NULL; nomi
                     o'zgarmaydi, shunda deploy paytida eski kod sinmaydi)
topics, methods, sources, age_categories
  + owner_id uuid NOT NULL → users.id
  unique(code) → unique(owner_id, code)

problem_solutions    id, problem_id, body_md, position, created_at, updated_at
solution_images      (images jadvali kabi, problem_id o'rniga solution_id)

test_questions       id, owner_id, code (global "T…"), kind('open'|'closed'),
                     body_md, explanation_md null, created_at, updated_at
test_options         id, question_id, body_md, is_correct, position
                     (partial unique index: har savolda aynan bitta is_correct)
test_open_answers    id, question_id, answer_text, match_mode('text'|'number'),
                     tolerance numeric null
test_question_topics / _methods / _age_categories   (masalalardagi kabi)

students             id, telegram_id bigint unique, tg_username null,
                     bot_blocked_at null, created_at
teacher_students     teacher_id, student_id, full_name, created_at
                     PK(teacher_id, student_id)   — ismni har o'qituvchi o'zi kiritadi

courses              id, owner_id, title, description_md, status('draft'|'published'|'archived'),
                     sequential_unlock bool, solution_visibility
                     ('never'|'after_submit'|'after_graded'|'always'),
                     max_attempts int null (null = cheksiz), created_at, updated_at
course_chapters      id, course_id, title, position            — Bob
course_stages        id, chapter_id, title, position           — Stage
course_points        id, stage_id, title, position             — Point
course_steps         id, point_id, position, type('text'|'problem'|'test'|'video'),
                     body_md null, problem_id null, test_question_id null,
                     video_url null, max_points int null, due_at timestamptz null,
                     hidden_at null
                     CHECK: type'ga mos ustungina to'ldirilgan
course_enrollments   course_id, student_id, enrolled_at   PK(course_id, student_id)
invites              token_hash, teacher_id, course_id null, expires_at,
                     max_uses, used_count   — kursga yoki faqat o'qituvchiga taklif

submissions          id, step_id, student_id, attempt_no, status
                     ('submitted'|'graded'|'returned'), answer_text null,
                     option_id null, auto_correct bool null, score numeric null,
                     comment null, graded_by null, graded_at null, created_at
submission_photos    id, submission_id, storage_key, size_bytes, position
step_progress        step_id, student_id, viewed_at, completed_at
                     PK(step_id, student_id)
```

**Step qachon "bajarilgan" hisoblanadi** (ketma-ket ochilish shu qoida bilan
ishlaydi):
- matn yoki video step ochilganda bajarilgan bo'ladi;
- test step'ga javob yuborilganda bajarilgan bo'ladi, javob to'g'ri bo'lishi
  shart emas;
- masala step'ga yechim yuborilganda bajarilgan bo'ladi.

O'quvchi o'qituvchining baholashini kutib qolib ketmasligi uchun bajarilish
ball emas, topshirish bilan belgilanadi.

---

## Phase 0 — Cloudflare migratsiyasini yakunlash (hozirgi branch) · S

### Stage 0.1 — Shoshilinch xavfsizlik
- [ ] **0.1.1** `<R2_PUBLIC_URL>/backups/backup-<sana>.sql.gz` ochiqligini
  `curl -I` bilan tekshirish.
- [ ] **0.1.2** Backup'lar uchun alohida yopiq bucket
  (`sadikov-kamal-backups`) va unga cheklangan token yaratish.
- [ ] **0.1.3** `.github/workflows/db-backup.yml` faylini yangi bucket'ga
  o'tkazish. Eski `backups/*` obyektlarni ko'chirib, ommaviy bucket'dan
  o'chirish.
- **Tayyor mezoni:** ommaviy URL orqali backup'ga murojaat 404 yoki 403
  qaytaradi. Kunlik backup yangi bucket'ga yashil holatda yozilmoqda.

### Stage 0.2 — Deploy va o'tish (cutover)
- [ ] **0.2.1** `feat/cloudflare-workers` → PR → CI yashil → `main`ga merge.
- [ ] **0.2.2** Workers Paid obunasi. Secret'larni (`wrangler secret put`)
  kiritish. Workers Builds'ni GitHub'ga ulash.
- [ ] **0.2.3** Hyperdrive yaratish (Neon direct URL, `--caching-disabled`) va
  uni `wrangler.jsonc`ga yoqish.
- [ ] **0.2.4** `*.workers.dev`da sinov: login, masala yaratish, rasm yuklash,
  Word eksport (rasmli), ZIP import, cron.
- [ ] **0.2.5** `sadikov-kamal.uz` va `www` domenlarini Worker'ga ulash. R2
  CORS'ga yangi domenlarni qo'shish.
- [ ] **0.2.6** Vercel loyihasi, domeni va cron'ini o'chirish.
- **Tayyor mezoni:** prod Workers'da ishlaydi, `/api/health` → `db: up`,
  24 soat davomida 5xx xatolari yo'q. Keyingi 7 kun kuzatuv davom etadi, lekin
  Phase 1 ishini to'xtatmaydi.

---

## Phase 1 — Rollar va o'qituvchi bo'yicha ajratish (multi-tenant asos) · L

### Stage 1.1 — Rollar modeli
- [x] **1.1.1** Migratsiya: `users`ga `is_admin`, `is_teacher`, `telegram_id`
  va `disabled_at` qo'shish. `role` qiymatini `is_admin=true`ga ko'chirish.
  Mavjud hisobga `is_teacher=true` berish.
- [x] **1.1.2** `requireAdmin()` funksiyasini `requireRole('admin')` va
  `requireRole('teacher')` bilan almashtirish. Barcha server action, route
  handler va sahifalarni ko'rib chiqish. `disabled_at` bo'lsa, foydalanuvchi
  tizimdan chiqariladi. `seed.ts` ham yangilanadi.
- [x] **1.1.3** Ikkinchi migratsiya: `role` enum ustunini o'chirish (1.1.2
  deploy qilinib, barqaror ishlagandan keyin).
- [x] **1.1.4** Sidebar: admin bo'limi (O'qituvchilar) va o'qituvchi bo'limi
  (Masalalar, Testlar, Kurslar, O'quvchilar). Bitta hisobda ikkalasi ham
  ko'rinadi.
- **Tayyor mezoni:** `auth-smoke` yangi rollar bilan o'tadi. Admin bo'lmagan
  o'qituvchi `/admin/teachers`ga kira olmaydi. Bloklangan hisob kira olmaydi.

### Stage 1.2 — Ma'lumotlarni egasi bo'yicha ajratish
- [x] **1.2.1** Migratsiya:
  - `problems.created_by` masala egasi sifatida ishlatiladi va `NOT NULL`
    bo'ladi (nomi o'zgarmaydi);
  - taksonomiya jadvallariga `owner_id NOT NULL` qo'shiladi;
  - mavjud barcha qatorlar mavjud hisobga yoziladi.
- [x] **1.2.2** Taksonomiyada `unique(code)` → `unique(owner_id, code)`. Kod
  generatorlari (`next*Code`) egasi bo'yicha raqamlaydi. Masala kodi (`P…`)
  global bo'lib qoladi.
- [x] **1.2.3** Markaziy `scopeToTeacher` helper yozish. `lib/problems/*` va
  `lib/taxonomy/*`dagi barcha query va mutation'larni shu helper orqali
  o'tkazish.
- [x] **1.2.4** URL'dagi kodlar (`/admin/topics/[code]`) endi egasi
  kontekstida qidiriladi. Begona o'qituvchining kodiga murojaat 404 qaytaradi.
- [x] **1.2.5** Import (ZIP, XLSX), Word eksport va dashboard statistikasi faqat
  o'qituvchining o'z ma'lumotlari bilan ishlaydi.
- [x] **1.2.6** Smoke test: ikki o'qituvchi bir-birining masala, mavzu va
  rasmlarini o'qiy olmaydi va o'zgartira olmaydi.
- **Tayyor mezoni:** ajratish testi yashil. Mavjud 5094 masala va taksonomiya
  o'zgarishsiz ko'rinadi.

### Stage 1.3 — Admin: o'qituvchilarni boshqarish
- [x] **1.3.1** `/admin/teachers` ro'yxati: ism, email, Telegram ID,
  masalalar, kurslar va o'quvchilar soni.
- [x] **1.3.2** O'qituvchi qo'shish (ism, email, Telegram ID):
  - tizim `password_tokens` jadvaliga 48 soatlik bir martalik havola yaratadi;
  - admin havolani nusxalab o'qituvchiga yuboradi;
  - Phase 4'dan keyin havolani bot o'zi yuboradi;
  - parol hech qachon ochiq ko'rinishda yuborilmaydi.
- [x] **1.3.3** "Parolni tiklash" ham xuddi shu havola mexanizmi bilan
  ishlaydi.
- [x] **1.3.4** O'qituvchini tahrirlash, bloklash (`disabled_at` qo'yiladi va
  sessiyalari o'chiriladi) va qayta faollashtirish. O'chirish yo'q:
  ma'lumotlar saqlanadi.
- [x] **1.3.5** Admin ko'rish rejimi: istalgan o'qituvchining ma'lumotlarini
  faqat o'qish uchun ochish. Yozish amallari server tomonda bloklanadi.
- **Tayyor mezoni:** admin yangi o'qituvchi qo'shadi, o'qituvchi havola orqali
  parol o'rnatadi, kiradi va bo'sh bankni ko'radi.

---

## Phase 2 — Masala yechimlari · M

### Stage 2.1 — Ma'lumotlar va server
- [x] **2.1.1** Migratsiya: `problem_solutions` va `solution_images`.
- [x] **2.1.2** Mutation'lar: yechim qo'shish, tahrirlash, o'chirish va tartibini
  o'zgartirish. Rasmlar masala bilan bir xil prefiksda
  (`problems/<problem_id>/…`) saqlanadi. Shu bilan joriy kalit va prefiks
  validatsiyasi o'zgarishsiz ishlayveradi.
- [x] **2.1.3** Masala o'chirilganda yechimlar va ularning rasmlari ham
  tozalanadi (`cleanupOrphans`).

### Stage 2.2 — Interfeys
- [x] **2.2.1** Masala sahifasida "Yechimlar" bo'limi: yechimlar kartochkalar
  ko'rinishida, "Yechim qo'shish" tugmasi bilan.
- [x] **2.2.2** Yechim tahrirlash oynasi shartdagi `ProblemBodyEditor`ni
  qayta ishlatadi: formulalar paneli, MathLive, "Manba" rejimi va rasm.
- [x] **2.2.3** Ro'yxatda yechimi bor masalalar belgilanadi. "Yechimi bor/yo'q"
  filtri qo'shiladi.
- [x] **2.2.4** Word eksport sozlamasiga "Yechimlarni qo'shish" opsiyasi
  qo'shiladi: masala ostida yoki hujjat oxirida.
- [x] **2.2.5** (Ixtiyoriy) ZIP import formatida `## Yechim` bo'limi.
  `docs/format-spec.md` yangilanadi. _(`# Yechim` sarlavhasi bilan.)_
- **Tayyor mezoni:** 3 yechimli masala yaratiladi, tartibi o'zgartiriladi, Word
  eksportda formulalar va rasmlar to'g'ri chiqadi.

---

## Phase 3 — Test savollari (ochiq va yopiq) · M

### Stage 3.1 — Ma'lumotlar va avtomatik tekshirish
- [x] **3.1.1** Migratsiya: `test_questions`, `test_options`,
  `test_open_answers` va taksonomiya bog'lovchi jadvallari. "Aynan bitta
  to'g'ri variant" qoidasi bazada partial unique index bilan kafolatlanadi.
- [x] **3.1.2** `checkAnswer(question, answer)` sof funksiyasi:
  - yopiq test: tanlangan variant `is_correct` bo'lsa to'g'ri;
  - ochiq, `text` rejimi: bosh va oxiridagi bo'shliqlar olib tashlanadi,
    ichki bo'shliqlar birlashtiriladi, katta-kichik harf farqlanmaydi;
  - ochiq, `number` rejimi: `1/2 = 0.5 = 0,5`, `tolerance` hisobga olinadi;
  - bir nechta qabul qilinadigan javob ruxsat etiladi.
- [x] **3.1.3** `checkAnswer` uchun unit-smoke: 30+ chegaraviy holat (vergul va
  nuqta, kasr, manfiy son, bo'sh javob, faqat bo'shliqdan iborat javob).
- [x] **3.1.4** Validatsiya: yopiq testda 2–8 variant va aynan bitta to'g'ri
  javob bo'ladi. Ochiq testda kamida bitta javob bo'ladi.

### Stage 3.2 — Interfeys
- [x] **3.2.1** `/admin/tests` banki: ro'yxat, filtrlar (tur, mavzu, yosh) va
  qidiruv (masalalar ro'yxati naqshida).
- [x] **3.2.2** Test yaratish va tahrirlash: savol matni editorda yoziladi.
  Yopiq test uchun variantlar ham editorda (formula bilan), to'g'risi radio
  tugma bilan belgilanadi. Ochiq test uchun qabul qilinadigan javoblar
  ro'yxati va rejimi kiritiladi.
- [x] **3.2.3** Ixtiyoriy izoh (`explanation_md`). U o'quvchiga kurs sozlamasi
  bo'yicha ko'rsatiladi.
- [x] **3.2.4** "Sinab ko'rish" rejimi: o'qituvchi javob kiritib, avtomatik
  tekshirish natijasini ko'radi.
- [x] **3.2.5** (Ixtiyoriy) Testlarni XLSX orqali ommaviy import qilish.
- **Tayyor mezoni:** ikkala turdagi testlar yaratiladi, sinab ko'rish rejimi
  `checkAnswer` bilan bir xil natija beradi.

---

## Phase 4 — Telegram asos (bot + Mini App + o'quvchilar) · L

### Stage 4.1 — Bot va xavfsiz autentifikatsiya
- [ ] **4.1.1** Botni sozlash (bu bosqichni foydalanuvchi bajaradi):
  - BotFather'da bot yaratiladi;
  - "Main Mini App" yoqiladi va URL sifatida `https://sadikov-kamal.uz/tg`
    beriladi;
  - token `TELEGRAM_BOT_TOKEN` secret'iga yoziladi.
- [x] **4.1.2** Webhook route `/api/telegram/webhook`. Unga
  `X-Telegram-Bot-Api-Secret-Token` tekshiruvi qo'yiladi (`TELEGRAM_WEBHOOK_SECRET`).
  `/start` va `/help` buyruqlari "Ilovani ochish" tugmasi bilan javob beradi.
  `setWebhook` uchun skript yoziladi.
- [x] **4.1.3** `verifyInitData(header)`: HMAC-SHA256 tekshiruvi va
  `auth_date` ≤ 24 soat. Unit-smoke: haqiqiy, soxta, eskirgan va o'zgartirilgan
  imzolar.
- [x] **4.1.4** `requireTelegramUser(role)` helper. U har so'rovda initData'ni
  tekshiradi, `telegram_id` bo'yicha o'qituvchi yoki o'quvchini topadi va
  `disabled_at`ni tekshiradi.
- [x] **4.1.5** Bitta Telegram hisob ham o'qituvchi, ham o'quvchi bo'lsa, Mini
  App rol tanlash ekranini ko'rsatadi. Server tanlangan rolni har so'rovda
  qayta tekshiradi.
- [x] **4.1.6** `/tg/*` uchun alohida header'lar:
  - `X-Frame-Options` olib tashlanadi;
  - CSP `frame-ancestors` Telegram veb-mijozlariga ruxsat beradi;
  - `script-src`ga `https://telegram.org` qo'shiladi.

  Qolgan barcha sahifalarda hozirgi `DENY` saqlanadi.
- **Tayyor mezoni:** soxta initData 401 qaytaradi. Haqiqiy initData bilan
  o'qituvchi va o'quvchi o'z ekraniga kiradi. Telegram Web'da ham Mini App
  ochiladi.

### Stage 4.2 — Mini App qobig'i
- [x] **4.2.1** `/tg` layout: Telegram mavzu ranglari
  (`themeParams` → CSS o'zgaruvchilar), BackButton, MainButton, safe-area.
- [x] **4.2.2** Mobil uchun yengil bundle: Tiptap, MathLive va CodeMirror bu
  yerga yuklanmaydi. Matematika KaTeX bilan faqat ko'rsatiladi.
- [x] **4.2.3** Xato, yuklanish va "internet yo'q" holatlari.
- **Tayyor mezoni:** Mini App iOS, Android, Telegram Desktop va Telegram Web'da
  ochiladi, ochilish vaqti < 2 s (4G).

### Stage 4.3 — O'quvchilarni qo'shish va bildirishnomalar
- [x] **4.3.1** Migratsiya: `students`, `teacher_students`, `invites`
  (`course_id` hozircha null bo'ladi, FK Stage 5.1.1 da qo'shiladi).
- [x] **4.3.2** O'qituvchi paneli `/admin/students` (vebda va Mini App'da):
  - Telegram ID va ism-familiya bilan qo'shish, tahrirlash;
  - o'quvchini guruhdan chiqarish: kursga biriktirishlar olib tashlanadi,
    topshiriqlar tarixi saqlanadi.
- [x] **4.3.3** Taklif havolasi `https://t.me/<bot>?startapp=<token>`:
  - muddati va foydalanish soni cheklanadi;
  - o'quvchi havolani bosganda u yaratiladi va o'qituvchiga (Phase 5'dan
    keyin kursga ham) biriktiriladi;
  - ism Telegram'dan vaqtincha olinadi, o'qituvchi uni o'zgartiradi.
- [x] **4.3.4** Bildirishnoma moduli `notify(chatId, text)` `waitUntil` orqali
  yuboradi. Telegram javoblari quyidagicha qayta ishlanadi:
  - 429 bo'lsa, `retry_after` vaqtidan keyin qayta yuboriladi;
  - 403 bo'lsa (bot bloklangan), `bot_blocked_at` belgisi qo'yiladi.
- [x] **4.3.5** O'quvchi botni hali ochmagan bo'lsa, unga xabar yetib bormaydi.
  O'qituvchiga bu holat ogohlantirish bilan ko'rsatiladi va taklif havolasini
  yuborish tavsiya qilinadi.
- [x] **4.3.6** Stage 1.3.2 dagi parol havolasi endi o'qituvchiga bot orqali
  yuboriladi.
- **Tayyor mezoni:** o'qituvchi ID bo'yicha ham, havola orqali ham o'quvchi
  qo'sha oladi. Bot salomlashuv xabarini yuboradi.

---

## Phase 5 — Kurs konstruktori (o'qituvchi, veb) · L

### Stage 5.1 — Kurs va tuzilma
- [x] **5.1.1** Migratsiya: `courses`, `course_chapters`, `course_stages`,
  `course_points`, `course_steps` (CHECK constraint bilan),
  `course_enrollments`. Shu yerda `invites.course_id` uchun FK qo'shiladi.
- [x] **5.1.2** `/admin/courses`: kurslar ro'yxati, yaratish va arxivlash.
  Holat: qoralama, nashr etilgan yoki arxiv. Kursni nusxalash ixtiyoriy.
- [x] **5.1.3** Kurs tahrirlovchisi: chapda daraxt (Bob → Stage → Point → Step),
  o'ngda tanlangan element. Elementlarni qo'shish, nomini o'zgartirish,
  o'chirish va drag-and-drop bilan tartiblash (`position` bitta tranzaksiyada
  qayta raqamlanadi).
- [x] **5.1.4** O'chirish himoyasi: topshiriqlari bor step o'chirilmaydi,
  faqat yashiriladi (`hidden_at`).

### Stage 5.2 — Step turlari
- [x] **5.2.1** **Matn** step: `ProblemBodyEditor` (formula va rasm bilan).
- [x] **5.2.2** Matn ostidagi **"+"** tugmasi bankdan tanlash oynasini ochadi:
  - masala va testlar orasidan qidiruv, mavzu va yosh bo'yicha filtr;
  - bir nechtasini birdan tanlash mumkin;
  - har bir tanlangan element alohida masala yoki test step'iga aylanadi.
- [x] **5.2.3** **Masala** step: bankdagi masalaga havola beriladi, nusxa
  olinmaydi. `max_points` va `due_at` kiritiladi.
- [x] **5.2.4** **Test** step: test savoliga havola, `max_points`
  (standart 1).
- [x] **5.2.5** **Video** step: YouTube URL validatsiyasi va ko'rinishi
  (embed). CSP'ga `frame-src https://www.youtube-nocookie.com` qo'shiladi.
- [x] **5.2.6** Bankdagi masala tahrirlansa, kursda ham yangi holati
  ko'rinadi. Kursda ishlatilayotgan masala yoki testni o'chirib bo'lmaydi.
  Ro'yxatda "N ta kursda ishlatilgan" belgisi ko'rsatiladi.

### Stage 5.3 — Kurs sozlamalari va biriktirish
- [x] **5.3.1** Sozlamalar: ketma-ket ochilish, yechim ko'rinishi
  (`never | after_submit | after_graded | always`) va qayta topshirishlar
  soni (`max_attempts`).
- [x] **5.3.2** Muddatlar har bir step'ning `due_at` maydonida saqlanadi.
  Qulaylik uchun "Point'dagi barcha steplarga muddat qo'yish" amali bor.
- [x] **5.3.3** O'quvchilarni kursga biriktirish va chiqarish. Kurs uchun
  taklif havolasi yaratish.
- [x] **5.3.4** "O'quvchi ko'zi bilan" oldindan ko'rish rejimi.
- **Tayyor mezoni:** 2 bob, 3 stage va 10 stepli kurs to'liq tuziladi,
  nashr etiladi va o'quvchiga biriktiriladi.

---

## Phase 6 — O'quvchi Mini App'i · L

### Stage 6.1 — Navigatsiya va o'qish
- [x] **6.1.1** "Kurslarim": faqat biriktirilgan va nashr etilgan kurslar
  (bir nechta o'qituvchidan bo'lishi mumkin) va har birining progress foizi.
- [x] **6.1.2** Kurs daraxti: Bob → Stage → Point. Ketma-ket rejimda yopiq
  qismlar qulf belgisi bilan ko'rsatiladi. Ochilish qoidasi 2-bo'limdagi
  "bajarilgan" ta'rifiga asoslanadi va serverda ham tekshiriladi.
- [x] **6.1.3** Step ko'rish: steplar orasida surish bilan o'tish. Matn
  (KaTeX) va video ko'rsatiladi. Ochilganda `step_progress` yoziladi.

### Stage 6.2 — Testga javob berish
- [x] **6.2.1** Yopiq test variantlari (formula bilan) va ochiq test uchun
  javob maydoni (raqamli klaviatura rejimi).
- [x] **6.2.2** Server `checkAnswer` orqali tekshiradi va ball darhol
  qo'yiladi. Urinishlar soni `max_attempts` bilan, javob berish `due_at`
  bilan cheklanadi.
- [x] **6.2.3** To'g'ri javob va izoh kurs sozlamasiga ko'ra ko'rsatiladi.

### Stage 6.3 — Masala yechimini yuborish
- [x] **6.3.1** Kamera yoki galereyadan 1–5 rasm tanlash.
- [x] **6.3.2** Rasm brauzerda siqiladi: uzun tomoni ≤ 1600 px, JPEG,
  ≤ 1.5 MB.
- [x] **6.3.3** Rasmlar Worker orqali yopiq bucket'ga yuklanadi (R2 binding).
  Fayl turi baytlardan tekshiriladi (`image-mime.ts`). Bitta topshiriqqa
  ≤ 5 rasm qabul qilinadi.
- [x] **6.3.4** Holatlar: yuborildi → baholandi yoki qaytarildi. Qaytarilgan
  topshiriq uchun qo'shimcha urinish beriladi. Muddat o'tgach yuborish
  yopiladi.
- [x] **6.3.5** "Baholarim": har bir step bo'yicha ball, o'qituvchi izohi va
  ruxsat bo'lsa masala yechimlari.
- **Tayyor mezoni:** o'quvchi testni topshiradi va natijani darhol ko'radi.
  Masalaga rasm yuboradi va baholanganda bildirishnoma oladi.

---

## Phase 7 — Baholash va natijalar (o'qituvchi: veb + Mini App) · M

### Stage 7.1 — Topshiriqlar navbati
- [x] **7.1.1** `/admin/submissions` (vebda va Mini App'da): baholanmaganlar
  navbati, kurs, step va o'quvchi bo'yicha filtrlar.
- [x] **7.1.2** Baholash ekrani:
  - rasmlarni kattalashtirish va burish;
  - masala sharti va yechimlari yonma-yon ko'rinadi;
  - ball (0..max) va izoh kiritiladi;
  - tugmalar: "Baholash", "Qaytarish (qayta yuborsin)", "Keyingisi".
- [x] **7.1.3** Rasmlar 1-bo'limda tasvirlangan imzolangan `/api/files/...`
  havolalari orqali ko'rsatiladi. Havola faqat shu kurs o'qituvchisiga va
  rasm egasi bo'lgan o'quvchiga beriladi.
- [x] **7.1.4** Bahoni keyin o'zgartirish mumkin. Har bir o'zgarish audit
  jurnaliga yoziladi (Phase 8).

### Stage 7.2 — Jurnal va bildirishnomalar
- [x] **7.2.1** Kurs jurnali: o'quvchilar × steplar matritsasi, jami ball,
  progress va kechikkanlar.
- [x] **7.2.2** O'quvchi kartochkasi: shu o'qituvchining barcha kurslaridagi
  natijalari.
- [x] **7.2.3** Bildirishnomalar:
  - o'qituvchiga "yangi yechim keldi" xabari, kuniga bitta yig'ma xabar
    opsiyasi bilan;
  - o'quvchiga "bahoyingiz qo'yildi" va "muddat ertaga tugaydi" xabarlari.
    Muddat eslatmasi yangi cron orqali yuboriladi (`wrangler.jsonc` +
    `worker.ts`).
- **Tayyor mezoni:** o'qituvchi telefondan 10 ta yechimni baholaydi. Jurnal
  darhol yangilanadi va o'quvchilar xabar oladi.

---

## Phase 8 — Admin paneli (kuzatuv) · S

### Stage 8.1
- [x] **8.1.1** Admin dashboard: o'qituvchilar, kurslar, o'quvchilar,
  topshiriqlar soni va 30 kunlik faollik grafigi.
- [x] **8.1.2** Istalgan o'qituvchining kurs, jurnal va o'quvchilarini faqat
  o'qish rejimida ko'rish (Stage 1.3.5 asosida).
- [x] **8.1.3** Audit jurnali (`audit_log` jadvali). Quyidagi hodisalar
  yoziladi: o'qituvchi yaratildi yoki bloklandi, kurs arxivlandi, ball
  o'zgartirildi.
- **Tayyor mezoni:** admin har qanday o'qituvchining ma'lumotini ko'radi, lekin
  o'zgartira olmaydi.

---

## Phase 9 — Mustahkamlash va ishga tushirish · M

### Stage 9.1 — Xavfsizlik va unumdorlik
- [x] **9.1.1** Rate limit: Mini App API, rasm yuklash va javob yuborish
  uchun (har bir o'quvchiga).
- [x] **9.1.2** Ruxsatlar matritsasi uchun avtomatik test: har bir endpoint ×
  har bir rol (admin, o'qituvchi A, o'qituvchi B, o'quvchi, mehmon).
- [x] **9.1.3** Indekslar: `course_steps(point_id, position)`,
  `submissions(step_id, student_id)`, `submissions(status, created_at)`
  va barcha `owner_id` ustunlari.
- [x] **9.1.4** Yuklama testi: 200 o'quvchi bir vaqtda testga javob beradi.
  Workers CPU va Hyperdrive ulanishlari kuzatiladi. _(Lokal: 200/200 javob muvaffaqiyatli, `scripts/load-test.ts`. Workers CPU va Hyperdrive kuzatuvi prod deploydan keyin, staging URL bilan.)_
- [x] **9.1.5** Submissions bucket'i uchun haftalik nusxa: GitHub Action
  `rclone` orqali backup bucket'iga ko'chiradi. _(Workflow tayyor. Backup bucket va R2 token secret'larini foydalanuvchi qo'shadi, qarang: `docs/restore.md`.)_

### Stage 9.2 — Ishga tushirish
- [x] **9.2.1** O'qituvchi uchun qo'llanma: kurs yaratish, o'quvchi qo'shish,
  baholash.
- [x] **9.2.2** O'quvchi uchun qisqa yo'riqnoma (botda `/help`).
- [ ] **9.2.3** Pilot: 1 o'qituvchi va 10–20 o'quvchi, 2 hafta. Fikr-mulohaza
  to'planib, tuzatishlar kiritiladi.
- **Tayyor mezoni:** pilot davomida jiddiy xato yo'q, keyin hamma uchun
  ochiladi.

---

## Bog'liqliklar va tartib

```
Phase 0 ─► Phase 1 ─┬─► Phase 2 (yechimlar) ─┐
                    ├─► Phase 3 (testlar)  ──┼─► Phase 5 ─► Phase 6 ─► Phase 7 ─► Phase 8 ─► Phase 9
                    └─► Phase 4 (Telegram) ──┘
```

- Phase 2, 3 va 4 bir-biriga bog'liq emas, ularni parallel bajarish mumkin.
- Phase 5 uchun masala, test va o'quvchilar tayyor bo'lishi shart.
- Har bir Phase alohida branch va PR'da bajariladi. Migratsiyalar orqaga mos
  bo'lishi kerak: avval yangi ustun qo'shiladi, eskisi faqat keyingi deploy'da
  o'chiriladi.

## Ochiq qolgan masalalar (keyinroq hal qilinadi)

- Bildirishnomalar hajmi oshsa, Cloudflare Queues'ga o'tish.
- Ko'p tillilik (rus tili) va to'lov tizimi: hozircha kerak emas.
- Masalani boshqa o'qituvchiga ulashish: hozircha har kimniki o'zida.
