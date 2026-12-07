# O'qituvchi uchun qo'llanma

Bu qo'llanma platformada kurs yaratish, o'quvchilarni qo'shish va
yechimlarni baholashni bosqichma-bosqich tushuntiradi. Veb-panel kompyuterda
ochiladi. O'quvchilar esa hamma narsani Telegram'dagi bot ilovasi (Mini App)
orqali qiladi.

---

## 1. Kirish

1. Admin sizni **O'qituvchilar** ro'yxatiga qo'shadi va parol o'rnatish
   havolasini yuboradi. Agar akkauntingizda Telegram ID bo'lsa, havolani bot
   ham yuboradi. Havola 24 soat amal qiladi va faqat bir marta ishlaydi.
2. Havolani ochib, parol o'rnating. Keyin `/login` sahifasida email va parol
   bilan kiring.
3. Telefondan baholash uchun botni oching, **Ilovani ochish** tugmasini
   bosing va **O'qituvchi** rolini tanlang. Buning uchun admin akkauntingizga
   Telegram ID'ingizni yozgan bo'lishi kerak.

> 15 daqiqa ichida 5 marta noto'g'ri parol kiritilsa, kirish vaqtincha
> bloklanadi. Parolni unutsangiz, admin **Parolni tiklash** havolasini
> yuboradi.

## 2. Masala va testlar banki

Kurs bankdagi masala va testlardan yig'iladi, shuning uchun avval bank
to'ldiriladi.

- **Masalalar** (`/admin/problems`): masalalarni bittalab yarating yoki ZIP
  orqali ommaviy import qiling (format: `docs/format-spec.md`). Masala
  shartidan keyin `# Yechim` bo'limlarini yozsangiz, ular masalaning
  yechimlari sifatida saqlanadi.
- **Testlar** (`/admin/tests`): yopiq (A–H variantlar, bitta to'g'ri javob)
  va ochiq (matn yoki son javob) testlar.
  - **Sinab ko'rish** paneli javobni o'quvchi javobi kabi tekshiradi.
  - Ko'p testni birdan qo'shish uchun **XLSX import** tugmasini bosing va
    namuna faylni yuklab oling. Biror qatorda xato bo'lsa, hech narsa
    qo'shilmaydi: xatolar qator raqami bilan ko'rsatiladi.
- **Mavzular, Manbalar, Yosh toifasi**: sizning taksonomiyangiz. Faqat eng
  pastki (barg) mavzuga masala biriktiriladi. Shu sababli ichida masala
  yoki test bor mavzuga ichki mavzu qo'shib bo'lmaydi: avval masalalarni
  boshqa mavzuga ko'chiring.
- Test saqlanganidan keyin to'g'ri javobni o'zgartirsangiz, o'quvchilarning
  avvalgi javoblari yangi kalit bo'yicha avtomatik qayta baholanadi.

Panel telefonda ham ishlaydi: menyu yuqoridagi menyu tugmasi bilan
ochiladi.

## 3. Kurs yaratish

1. **Kurslar → Yangi kurs**, kursga nom bering.
2. **Tuzilma** bo'limida kurs ierarxiyasini quring: **Bob → Stage → Point →
   Steplar**. Elementlarni nomini o'zgartirish, o'chirish va yuqoriga/pastga
   surish mumkin.
3. Pointga step qo'shing:
   - **matn** (formula va rasm bilan);
   - **YouTube video** (havola);
   - **Bankdan qo'shish**: bir yoki bir nechta masala yoki testni tanlang.
4. Har bir masala yoki test stepi uchun **Maksimal ball** va kerak bo'lsa
   **Muddat (Toshkent vaqti)** qo'ying. Muddatni butun pointga birdan ham
   qo'yish mumkin. Stepni o'chirmasdan **yashirish** mumkin.
5. **Sozlamalar** bo'limida:
   - **Ketma-ket ochilish**: keyingi step faqat oldingisi bajarilganda
     ochiladi;
   - **Urinishlar soni** (bo'sh = cheksiz);
   - **Masala yechimini o'quvchiga ko'rsatish**: hech qachon, yechim
     yuborilgandan keyin, baholangandan keyin yoki doim.
6. **O'quvchi ko'zi bilan** bo'limida kursni o'quvchi ko'rganidek tekshiring.
7. Tayyor bo'lgach, **Nashr etish** tugmasini bosing. Qoralama kursni
   o'quvchilar ko'rmaydi.
   - **Arxivlash** kursni yopadi, lekin natijalar saqlanib qoladi.
   - **Nusxa olish** shu kursning tuzilmasi va sozlamalari bilan yangi
     qoralama yaratadi. O'quvchilar, muddatlar va yashirilgan steplar
     nusxalanmaydi.

## 4. O'quvchilarni qo'shish

O'quvchilar ikki yo'l bilan guruhingizga qo'shiladi (**O'quvchilar**
sahifasi):

- **Taklif havolasi** (tavsiya etiladi): amal qilish muddati va necha marta
  ishlatilishini belgilang, havolani guruhga yuboring. Havolani bosgan
  o'quvchi bot ilovasini ochadi va avtomatik qo'shiladi. Kurs sahifasidagi
  **Kursga taklif havolalari** esa o'quvchini darhol shu kursga ham
  biriktiradi.
- **O'quvchi qo'shish**: o'quvchining Telegram ID raqami va siz ko'radigan
  ism-familiya.

Keyin kursning **O'quvchilar** bo'limida o'quvchilarni kursga
**Biriktiring**. Kurs nashr etilgan bo'lsa, biriktirilgan o'quvchiga bot
**kurs ochilgani haqida xabar** yuboradi. Qoralama kursda xabar kurs nashr
etilganda ketadi.

"Botni ochmagan" yoki "Botni bloklagan" belgisi bo'lgan o'quvchilarga bot
xabari yetib bormaydi. Ularga taklif havolasini yuboring: bot ilovasini
ochgach, xabarlar kela boshlaydi.

## 5. Baholash

- O'quvchi masala yechimini (1–5 ta rasm) yuborganda sizga bot orqali
  **"Yangi yechim"** xabari keladi. **Topshiriqlar** sahifasidagi **Yangi
  yechimlar haqida kuniga bitta yig'ma xabar** belgisini yoqsangiz, har bir
  yechim uchun alohida emas, kuniga bitta xabar keladi.
- **Topshiriqlar** sahifasida sukut bo'yicha **Baholanmaganlar** ko'rinadi.
  Ularni kurs, masala va o'quvchi bo'yicha filtrlash mumkin.
- Yechimni ochsangiz, o'quvchining rasmlari, masala sharti, yechimlar va
  urinishlar tarixi ko'rinadi. Muddat tugagach o'quvchi yechim yubora
  olmaydi. Agar muddat keyinroq oldinroq sanaga o'zgartirilgan bo'lsa, yangi
  muddatdan keyin kelgan yechim **kechikkan** deb belgilanadi.
  - **Baholash**: ball (0 dan maksimal ballgacha) va ixtiyoriy izoh.
    O'quvchiga natija haqida xabar boradi.
  - **Qaytarish**: yechim o'quvchiga qayta yuborish uchun qaytariladi.
    Qaytarilgan yechim urinishlar chegarasiga qaramay qayta yuborishga
    imkon beradi. Yechimni muddat tugaganidan keyin qaytarsangiz ham,
    o'quvchi uni bir marta qayta yubora oladi.
  - **Keyingisi** tugmasi navbatdagi baholanmagan yechimga o'tkazadi.
- Telefondan: bot ilovasini **O'qituvchi** rolida oching. U yerda ham xuddi
  shu navbat, rasmlar va baholash formasi bor.
- Testlar avtomatik tekshiriladi, ularni baholash shart emas. Qadamning
  maksimal balini o'zgartirsangiz, test ballari yangi qiymatga moslanadi,
  masala ballari esa yangi maksimumdan oshmaydigan qilib qisqartiriladi.
- **Jurnal** (kurs ichida): har bir o'quvchi va har bir masala bo'yicha
  ballar, jami ball va progress. Qizil ● belgisi kechikishni bildiradi:
  muddat o'tgan, lekin hech narsa topshirilmagan yoki yechim muddatdan keyin
  kelgan. O'quvchi nomini bossangiz, uning kartasi
  ochiladi.

Har bir ball o'zgarishi audit jurnaliga yoziladi (kim, qachon, qaysi
balldan qaysiga). Uni admin ko'radi.

## 6. O'quvchi nimani ko'radi

O'quvchi botda **Ilovani ochish** tugmasini bosadi. Ilovada:

- **Kurslarim** bo'limida kurslar ro'yxati va progress bor;
- steplar orasida tugmalar yoki chapga/o'ngga surish bilan o'tiladi;
- test javobi darhol tekshiriladi;
- masala yechimi rasm qilib yuboriladi;
- **Baholarim** bo'limida ballar, izohlar va ruxsat berilgan bo'lsa,
  yechimlar ko'rinadi;
- muddatdan bir kun oldin eslatma keladi.

## 7. Ko'p uchraydigan savollar

- **O'quvchi kursni ko'rmayapti.** Kurs **Nashr etilgan**mi va o'quvchi
  kursga biriktirilganmi, tekshiring.
- **"Juda ko'p so'rov" xatosi.** Ilova bir daqiqada juda ko'p so'rov
  yuborilganda vaqtincha to'xtatadi. Bir oz kutib, qayta urinish kifoya.
- **Yechim rasmi yuklanmayapti.** Bir yechimda ko'pi bilan 5 ta rasm
  yuborish mumkin, har biri 2 MB gacha, faqat JPEG, PNG yoki GIF.
- **Stepni o'chirib bo'lmayapti.** O'quvchilar javob bergan step o'chirilmaydi
  (natijalar yo'qolmasligi uchun). Uni **yashiring**.
