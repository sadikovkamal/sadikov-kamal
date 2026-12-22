# To'liq audit va tuzatish rejasi (2026-12-05)

Audit 5 yo'nalishda o'tkazildi: xavfsizlik, backend (to'g'rilik va tezlik),
admin UI/UX, Telegram Mini App, o'lik kod va konfiguratsiya. Bazaviy holat:
`tsc` va `eslint` xatosiz, 31/31 smoke o'tadi.

## Eng muhim topilmalar

| # | Daraja | Topilma |
|---|--------|---------|
| 1 | Kritik | `db-backup.yml` maxfiy bucket sozlanmagan bo'lsa, to'liq DB nusxasini **ommaviy** rasm bucket'iga yozadi |
| 2 | Yuqori | To'g'ri test javobi yoki step bali o'zgarsa, eski javoblar qayta baholanmaydi |
| 3 | Yuqori | Admin panel telefonda ishlatib bo'lmaydi (yon panel doim ochiq, 220px) |
| 4 | Yuqori | Mini App: aloqa uzilsa tanlangan rasmlar va yozilgan javob yo'qoladi; 24 soatdan keyin "Unauthorized" |
| 5 | Yuqori | 4 ta taksonomiya dialogida o'chirish tasdiqlashsiz |
| 6 | O'rta | Rasm tozalash boshqa o'qituvchining test rasmini o'chirib yuborishi mumkin |
| 7 | O'rta | Har kim istalgan o'qituvchini login'dan bloklab qo'ya oladi (email bo'yicha limit) |
| 8 | O'rta | Mavzu/manba/metodda sikl hosil qilish mumkin — sahifa qulaydi |
| 9 | O'rta | Muddatdan keyin qaytarilgan yechimni qayta yuborib bo'lmaydi |
| 10 | O'rta | Sanalar UTC bo'yicha (Toshkent emas) |

## Bosqichlar

### 1-bosqich — Backend: kurslar, testlar, o'quvchilar, Telegram
- Test to'g'ri javobi o'zgarganda eski javoblarni qayta baholash (+ audit yozuvi).
- `max_points` o'zgarganda saqlangan ballarni yangilash.
- Muddatdan keyin qaytarilgan yechimni qayta yuborishga ruxsat.
- Kursga biriktirilganda (va kurs e'lon qilinganda) o'quvchiga bot xabari.
- Bot xabarlariga Mini App'ning kerakli sahifasini ochadigan tugma.
- `my_chat_member` orqali bot bloklangan/ochilganini kuzatish.
- Tezlik: "Baholarim" N+1, step ochishdagi ketma-ket so'rovlar, `copyCourse`,
  test XLSX importi (qatoriga ~15 so'rov), kunlik digest, o'quvchi kartochkasi.
- Poyga holatlari: `addNode` pozitsiyasi, taklif havolasini parallel ishlatish.
- Mayda: o'qituvchi ro'yxatida chiqarilgan o'quvchilar sanalmasin, test
  o'chirishda avval egalik tekshirilsin, yuborilmagan eslatma yo'qolmasin.

### 2-bosqich — Backend: masalalar, taksonomiya, import, chop etish, xavfsizlik
- Backup workflow: ommaviy bucket'ga qaytish yo'li olib tashlanadi.
- Rasm tozalash test matnlarini ham hisobga oladi; bitta o'tishda ishlaydi.
- Login limiti: email+IP bo'yicha, faqat email bo'yicha yuqori chegara.
- Taksonomiyada sikl va "faqat ichki mavzu" qoidasini serverda tekshirish.
- Audit jurnaliga: parolni tiklash, o'qituvchini tahrirlash, ko'rish rejimi.
- Kirish hajmlari: matn uzunligi, import ZIP yuklab olish chegarasi, XLSX
  zip-bomba himoyasi, DOCX uchun umumiy rasm hajmi chegarasi.
- Import qilingan yechim rasmlari Word'da chiqishi.
- Yangi migratsiya `0030`: yetishmayotgan indekslar.
- Sahifalash barqarorligi (tie-breaker), parallel so'rovlar, 10 mln.dan keyingi kod.
- TS sxemani SQL bilan moslash (CHECK va qisman indekslar).

### 3-bosqich — Admin UI: qobiq va umumiy komponentlar
- Mobil: yuqori panel + ochiladigan menyu; desktopda yon panel yopishqoq.
- Umumiy `ConfirmDialog` — barcha o'chirishlar va `window.confirm` o'rniga.
- Muvaffaqiyat xabarlari (toast), xatolar uchun `role="alert"`.
- Sanalar Toshkent vaqti bilan (bitta `formatDate`).
- Dialoglar: balandlik chegarasi, Enter bilan saqlash, chop etish dialogi mobilda.
- Rasm ko'ruvchi: fokus boshqaruvi. `error.tsx`: `retry`.
- Inglizcha matnlarni o'zbekchalashtirish, kontrast, sensorli ekranda
  ko'rinmaydigan tugmalar, daraxt qatorlari semantikasi.
- Saqlanmagan o'zgarishlar haqida ogohlantirish.

### 4-bosqich — Admin UI: muharrir va masalalar ro'yxati
- Popover kengligi (Radix o'zgaruvchisi Base UI'da ishlamaydi).
- Qidiruv maydoni "Tozalash"dan keyin eskirib qolishi; oxirgi sahifadan
  keyingi bo'sh holat; filtrda har bosishda tarixga yozilishi.
- Formula muharriri: `flushSync` ogohlantirishi, manba rejimida har tugmada
  qayta hisoblash, bir qatorli `$$…$$` markazda.
- Rasm yuklash xatolari ko'rinsin, hujjatga yozilmasin.
- Ro'yxat: kartalarni memoizatsiya qilish, sahifa raqami ikki marta ketmasin.

### 5-bosqich — Telegram Mini App
- Aloqa uzilganda ma'lumot saqlansin; `online` bo'lganda o'zi tiklansin.
- 401/403/404/429 uchun to'g'ri xabar va tugmalar.
- Tanlangan rolni eslab qolish.
- Rasmlar: oldindan ko'rish, bittalab xato, jarayon ko'rsatkichi, timeout.
- Qoralama bor paytda surish/yopishdan himoya, vibratsiya (haptic).
- Mavzu: to'q rejim, ranglar xaritasi. Muddat: qolgan vaqt, "Muddat tugagan".
- Kurs sahifasi: "Davom etish" tugmasi, progress, qadam holati.
- Keng jadval/formula gorizontal aylansin; tegish maydonlari ≥44px.

### 6-bosqich — O'lik kod, bog'liqliklar, hujjatlar
- Ishlatilmaydigan eksportlar va konstantalar, eskirgan skriptlar.
- `*-codes.ts` takrorlarini bitta yordamchiga yig'ish.
- `shadcn`, `tw-animate-css` → devDependencies; Node versiyasini moslash.
- "Provia" qoldiqlari, Vercel davridagi izohlar.
- README va HANDOFF'ni haqiqatga moslash.

### 7-bosqich — Tekshiruv
`tsc`, `eslint`, production build, to'liq smoke to'plami, brauzerda
desktop/mobil skrinshotlar.

## Ataylab keyinga qoldirilganlar (qaror sizdan)
Bular mahsulot qarori yoki katta o'zgarish talab qiladi — tavsiyalar
ro'yxatiga kiritiladi: o'quvchini ID bo'yicha qo'shishda rozilik, yechimni
ko'rsatish qoidasi, "bajarildi" belgisining ma'nosi, parol havolasidagi token,
Hyperdrive'ni majburiy qilish, importni takrorlashdan himoya, rasm
kichraytirish (thumbnail), daraxt komponentlarini birlashtirish.

## Qayta tekshiruv (2026-12-09)
Har bir band kod bo'yicha qayta tekshirildi; topilgan kamchiliklar tuzatildi:
- "Passed" kursda muddati o'tgan qadam keyingilarni endi to'smaydi (avval
  noto'g'ri javobdan keyin muddat o'tsa, kurs butunlay qulflanib qolardi).
- Qayta baholash ikki tomonlama: javob noto'g'ri bo'lib qolsa (to'g'ri javob
  yo'q, urinish qolgan) qadam qayta ochiladi. "passed" → "attempt" almashtirilganda
  javob berilgan qadamlar bajarilgan hisoblanadi.
- Test matnlariga uzunlik chegaralari; Mini App'dan o'quvchi qo'shishga rate limit;
  o'quvchilar ro'yxatida tie-breaker; `invites_course_id_idx` TS sxemada.
- Mavzu/manba/metodga bola qo'shish va masala biriktirish poygasi qulf bilan yopildi.
- Qolgan `window.confirm`lar dizayndagi dialogga almashtirildi (havolalar ham).
- ZIP import xatolari o'zbekcha; DOCX fayl nomidagi sana Toshkent vaqti bilan.
- Mini App: tanlangan rasmlar (IndexedDB) va yozilgan javob (localStorage)
  ilova yopilsa ham saqlanadi.
Tekshiruv: `tsc`, `eslint`, OpenNext build, toza bazada 0000–0033 migratsiyalar,
31/31 smoke (yangi [9] bo'lim bilan), brauzerda tasdiqlash dialogi.
Haqiqiy Telegram qurilmasida sinash va prod migratsiyalari hali qo'lda qoladi.

## Ikkinchi qayta tekshiruv (2026-12-22)
Bandlar hozirgi kod bilan yana solishtirildi. Tuzatildi:
- Muddati o'tgan qadam: qadam sahifasidagi "Keyingi" endi kurs daraxti bilan bir
  xil ochiladi, "Davom etish" esa javob qabul qilmaydigan qadamga qaytarmaydi.
- Import bekor qilinayotganda yo'ldagi bo'lak endi hech narsa yozmaydi.
- Import hisoboti fayl nomidagi sana Toshkent vaqti bilan.
- ZIP import frontmatter xatolari to'liq o'zbekcha ("majburiy maydon" va h.k.).
- Markdown rejimida rasm yuklanayotganda yozilgan matn yo'qolmaydi.
- Mini App: qoralama saqlanishi haqidagi matn to'g'rilandi; yuborilgan
  rasmlar qoralamasi sahifadan chiqib ketilganda ham tozalanadi.
- Parallel qadam qo'shishda pozitsiya poygasi `addNode` kabi qulf bilan yopildi.
