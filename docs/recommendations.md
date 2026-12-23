# Loyihani yaxshilash bo'yicha tavsiyalar (2026-12-05)

> 2026-12-22 dan boshlab platformada bitta admin bor va o'quvchi rasm
> yubormaydi (`HANDOFF.md`): o'qituvchilar, rasm yuborish va topshiriqlar
> navbatiga oid bandlar eskirgan.

To'liq auditdan keyin tayyorlandi. Audit rejasi va bajarilgan ishlar:
[`superpowers/plans/2026-12-05-full-audit.md`](superpowers/plans/2026-12-05-full-audit.md).

## A. Zudlik bilan (sizning qo'lingizda)

1. **Ommaviy bucket'dagi DB nusxalarini o'chiring.** Avval zaxira nusxalar
   ommaviy rasm bucket'iga (`backups/`) yozilgan. Workflow endi bunga yo'l
   qo'ymaydi, lekin eski fayllar turibdi. Ularni o'chiring, yopiq bucket
   yarating va `R2_BACKUP_*` secret'larini qo'shing — ungacha kunlik backup
   xato bilan to'xtaydi.
2. **Parollar va `SESSION_SECRET`ni yangilang**, agar o'sha bucket ommaviy
   bo'lgan bo'lsa: nusxalarda email, parol xeshlari va Telegram ID'lar bor.
3. **Deploydan keyin** `scripts/telegram-setup.ts`ni qayta ishga tushiring
   (bot bloklangan/ochilganini kuzatish uchun) va `0030`–`0033`
   migratsiyalari qo'llanganini tekshiring.
4. **Mini App'ni haqiqiy Telegram'da sinab ko'ring.** O'zgarishlar brauzerda
   soxta javoblar bilan tekshirildi; kamera, vibratsiya, MainButton va
   surish imo-ishoralari faqat qurilmada ko'rinadi.

## B. Qaror talab qiladigan masalalar

> **2026-12-07: barchasi taklif bo'yicha amalga oshirildi.** Yechim faqat
> qadam yopilganda ochiladi; "bajarildi" — kurs sozlamasi (`completion_rule`,
> yangi kurslarda "to'g'ri javob / baholangan yechim", migratsiya `0032`);
> ID bo'yicha qo'shish o'quvchi tasdiqlaydigan so'rov (`student_requests`,
> migratsiya `0033`); parol havolasi `#token=…`, 24 soat; login chegarasidan
> keyin Turnstile (`TURNSTILE_SITE_KEY` + `TURNSTILE_SECRET_KEY`, ikkalasi
> bo'lmasa avvalgidek rad etadi); javobi bor testda turni o'zgartirish
> taqiqlangan. D-8: topshiriqlar navbati va o'quvchilar ro'yxati sahifalangan.


| Masala | Hozir | Taklif |
|--------|-------|--------|
| Yechimni ko'rsatish | "Yuborgandan keyin" rejimida o'quvchi bo'sh rasm yuborib yechimni ko'radi va qayta yuboradi | Yechim faqat urinishlar tugaganda yoki muddat o'tganda ochilsin (testlardagi kabi) |
| "Bajarildi" belgisi | Noto'g'ri test javobi ham qadamni bajarilgan qiladi va keyingisini ochadi | Faqat to'g'ri javob yoki baholangan yechim hisoblansin (kurs sozlamasi sifatida) |
| O'quvchini ID bo'yicha qo'shish | Roziliksiz; o'qituvchi begona odamning username va ismini ko'radi | ID bo'yicha qo'shish taklif yaratsin, o'quvchi tasdiqlasin |
| Parol havolasi | Token URL so'rovida, 48 soat | Tokenni `#` qismiga ko'chirish, muddatni 24 soatga tushirish |
| Login cheklovi | Bitta email uchun barcha IP'lardan 50 urinish / 15 daqiqa | Chegaradan keyin Cloudflare Turnstile so'rash |
| Savol turini o'zgartirish | Ochiq → yopiq qilinsa, eski javoblar 0 ball oladi | Javobi bor savolda turni o'zgartirishni taqiqlash |

## C. Yangi funksiyalar

### O'quvchi uchun
- **Reyting va yutuqlar.** Kurs ichida ballar jadvali, ketma-ket kunlar
  (streak), nishonlar. Olimpiadaga tayyorlanuvchilar uchun kuchli motivatsiya.
- **Xatolar ustida ishlash.** Noto'g'ri yechilgan testlar alohida ro'yxatda,
  qayta yechish rejimi.
- **Maslahat (hint) tizimi.** Masalaga bosqichma-bosqich ko'rsatmalar; har
  biri ochilganda ball kamayadi.
- **Matnli javob va PDF.** Rasm o'rniga formulali matn yoki bitta PDF yuborish.
- **Mashq rejimi.** Kursdan tashqari, mavzu va qiyinlik bo'yicha tasodifiy
  masalalar to'plami.
- **Shaxsiy eslatmalar.** O'quvchi o'zi tanlagan vaqtda bot orqali kunlik eslatma.

### O'qituvchi uchun
- **Rasm ustiga izoh yozish.** Baholashda o'quvchi rasmi ustida qalam bilan
  belgilash va uni qaytarish.
- **Baholash mezonlari (rubrika).** Masalaga 2–4 mezon; ball mezonlar bo'yicha
  qo'yiladi va o'quvchiga ko'rinadi.
- **Tayyor izohlar.** Tez-tez yoziladigan izohlarni saqlash va bir bosishda qo'yish.
- **Tahlil.** Qaysi savolda ko'p xato qilingan, qaysi o'quvchi orqada qolmoqda,
  o'rtacha tekshirish vaqti. Jurnalni XLSX'ga eksport.
- **Nazorat ishi rejimi.** Vaqt chegarali test: boshlash tugmasi, taymer,
  savollar va variantlar aralashtiriladi, natija keyin ochiladi.
- **Guruhlar.** O'quvchilarni sinf/guruhlarga bo'lish, kursni guruhga biriktirish,
  guruhga xabar yuborish.
- **Masalalar to'plami almashinuvi.** O'qituvchilar o'rtasida masala yoki
  kursni ulashish (nusxa olish huquqi bilan), umumiy kutubxona.

### Kontent
- **Qiyinlik darajasi.** Avval olib tashlangan; javoblar statistikasi asosida
  avtomatik hisoblash mumkin (to'g'ri javoblar ulushi).
- **AI yordamchisi.** Rasm yoki PDF'dan masalani LaTeX bilan tanib olish,
  mavzuni taklif qilish, o'xshash masalalarni topish, yechim qoralamasini yozish.
- **Dublikatlarni aniqlash.** Importda mavjud masalaga o'xshashlarini ko'rsatish.
- **PDF eksport** va variantlar generatori (bir xil mavzudan A/B variantlar).
- **Masala tarixi.** Kim, qachon, nimani o'zgartirgan; oldingi versiyaga qaytish.

### Platforma
- **Ota-onalar uchun haftalik hisobot** bot orqali.
- **Ko'p tillilik** (o'zbek/rus/ingliz) — matnlar bitta lug'at fayliga yig'ilsa.
- **To'q rejim** admin panelda (CSS tayyor, faqat almashtirgich yo'q).
- **Ommaviy katalog.** Tanlangan masalalar ro'yxati qidiruv tizimlari uchun
  ochiq sahifa sifatida — yangi o'qituvchilarni jalb qiladi.

## D. Texnik yaxshilashlar

1. **Rasm kichraytirish.** Baholash ekrani 5 ta ~1.5 MB rasmni to'liq yuklaydi.
   Workers IMAGES binding sozlangan — kichik nusxa (thumbnail) berish kerak.
2. **Hyperdrive'ni majburiy qilish** va so'rov oxirida ulanishni yopish:
   hozir har so'rov yangi TCP+TLS ulanish ochadi.
3. **Importni takrorlashdan himoya.** ZIP importi yarmida uzilsa, qayta
   urinish dublikat yaratadi. Import kaliti bo'yicha idempotentlik kerak.
4. **Daraxt komponentlarini birlashtirish.** 4 ta jadval-daraxt va 4 ta
   tanlagich deyarli bir xil (~1500 qator takror).
5. **Avtomatik testlar.** Smoke'lar yaxshi, lekin UI uchun Playwright E2E
   yo'q. Asosiy 5–6 oqimni (masala yaratish, kurs tuzish, javob yuborish,
   baholash) CI'ga qo'shish.
6. **Kuzatuv.** Xatolar uchun Sentry (yoki Workers Logs + ogohlantirish),
   cron ishlamay qolsa xabar.
7. **CSP nonce.** `'unsafe-inline'` skriptlardan voz kechish.
8. **Sahifalash.** O'quvchilar ro'yxati va topshiriqlar navbati (200 dan
   keyin ko'rinmaydi).
9. **Drizzle snapshotlarini tiklash** — `db:generate` yana ishlashi uchun.
10. **CI:** GitHub Actions'ni SHA bo'yicha mahkamlash, AWS CLI imzosini tekshirish.

## Tavsiya etilgan tartib

1. A bo'limi (xavfsizlik) — shu hafta.
2. B bo'limidagi qarorlar — pilotdan oldin.
3. Rasm kichraytirish, Hyperdrive, sahifalash — pilot paytida.
4. Nazorat ishi rejimi, tahlil, rasm ustiga izoh — pilot fikrlariga qarab.
5. AI yordamchisi va reyting — keyingi katta bosqich.
