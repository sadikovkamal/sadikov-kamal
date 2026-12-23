# Kurs ZIP formati

`/admin/courses` → **ZIP import** shu formatni o'qiydi, kurs sahifasidagi
**ZIP yuklab olish** shu formatda yozadi. Tayyor namuna:
[`docs/examples/sample-course/`](examples/sample-course) (ZIP holida —
`docs/examples/sample-course.zip`).

Kod: `src/lib/courses/import/` — `format.ts` (ID, cheklov va maydonlar),
`parse-chapter.ts` (o'qish), `serialize.ts` (yozish). Format o'zgarsa, shu
fayl ham o'zgaradi.

## 1. ZIP tuzilishi

```
kurs-K1.2.zip
├── katta-kurslar.yaml     (ixtiyoriy)
├── K1.2/
│   ├── kurs.md
│   ├── K1.2.1.md          (har kichik kurs alohida fayl)
│   └── K1.2.2.md
└── images/                (ixtiyoriy)
```

- Bitta ZIP'da bir necha kurs papkasi bo'lishi mumkin.
- ZIP kursning bir qismi bo'lishi ham mumkin. `kurs.md` bo'lmasa, kurs
  bazada bo'lishi shart. ZIP'da yo'q kichik kurs va kurslarga tegilmaydi.
- `images/` ichida papka bo'lmaydi.
- O'rni noto'g'ri `.md` yoki `.yaml` fayl — butun arxiv xatosi. Boshqa
  begona fayllar e'tiborga olinmaydi va ko'rikda aytiladi.
- Matnlar UTF-8'da yoziladi.

| Cheklov | Qiymat |
|---|---|
| ZIP hajmi | 25 MB, ochilganda 32 MB |
| Bitta ZIP'da kichik kurs | 200 |
| Bitta kichik kursda qadam | 80 |
| Bitta faylda rasm | 20 |
| Sarlavha (`title`, mavzu, bo'lak) | 200 belgi |
| `outcome`, `grade`, katta kursning `requires` matni | 1000 belgi |
| Kurs tavsifi | 20 000 belgi |

## 2. ID'lar

| Nima | ID | Qayerdan olinadi |
|---|---|---|
| Katta kurs | `K1` | `katta-kurslar.yaml` |
| Kurs | `K1.2` | papka nomi va `id` (bir xil) |
| Kichik kurs | `K1.2.1` | fayl nomi va `id` (bir xil); `K1.2/` papkasida turadi |
| Mavzu | `K1.2.1-1` | `## 1.` dagi raqam |
| Bo'lak | `K1.2.1-1.1` | mavzu ichidagi tartibi |
| Qadam | `K1.2.1-t1` | blokdagi `t1` |

- **ID bir marta beriladi va o'zgarmaydi.** O'quvchining natijasi shu ID
  orqali saqlanadi. Tartib `order` bilan o'zgartiriladi, ID bilan emas.
- O'chirilgan qadamning ID'sini boshqa qadamga bermang.
- Mavzular **fayldagi tartibda** turadi. Raqam — ID, tartib emas: mavzuni
  ko'chirsangiz, raqamini o'zgartirmang.
- `K0` — katta kursga kirmaydigan kurslar uchun. Panelda qo'lda yaratilgan,
  katta kursi yo'q kurs eksportda `K0.1`, `K0.2`, … oladi.

## 3. YAML qismlari

Hamma qiymat **matn sifatida o'qiladi**, keyin turiga o'tkaziladi: `K1.10`,
`no`, `007` qo'shtirnoqsiz ham o'zgarmaydi. Ichida `: ` yoki ` #` bor
qiymatni qo'shtirnoqqa oling: `title: "Test: 1-qism"`. Jadvalda yo'q maydon
xato hisoblanadi (yozuv xatosini ushlash uchun).

Sarlavha faylning birinchi qatoridagi `---` bilan ochiladi va yolg'iz `---`
bilan yopiladi. `---js` kabi boshqa tillar qabul qilinmaydi.

### `katta-kurslar.yaml`

| Maydon | Majburiy | Izoh |
|---|---|---|
| `id` | ha | `K1` |
| `order` | ha | 1 dan boshlanadi |
| `title` | ha | |
| `grade` | yo'q | `2-sinf` |
| `requires` | yo'q | erkin matn: o'quvchi nimani bilishi kerak |
| `outcome` | yo'q | natija |

```yaml
- id: K1
  order: 1
  title: Quvnoq boshlanish
  grade: 2-sinf
  requires: 20 ichida qo'shadi va ayiradi, qisqa gapni o'zi o'qiydi
  outcome: 100 ichida erkin hisoblaydi, rasmli va mantiqiy masalani o'zi yechadi
```

### `K1.2/kurs.md`

| Maydon | Majburiy | Izoh |
|---|---|---|
| `id` | ha | `K1.2` |
| `program` | yo'q | katta kurs ID'si; ZIP'da yoki bazada bo'lishi shart |
| `order` | ha | katta kurs ichidagi tartibi |
| `title` | ha | |
| `outcome` | yo'q | natija |
| `requires` | yo'q | avval o'tiladigan kurslar ro'yxati: `[K1.1]` |

`requires`dagi kurs hali import qilinmagan bo'lsa, bu ogohlantirish, xato
emas. Sarlavhadan keyingi matn — kurs tavsifi (Markdown, KaTeX, rasm).

### `K1.2/K1.2.1.md`

| Maydon | Majburiy | Izoh |
|---|---|---|
| `id` | ha | `K1.2.1` |
| `order` | ha | kurs ichidagi tartibi |
| `title` | ha | |
| `outcome` | yo'q | tugatgan o'quvchiga ko'rsatiladi |
| `optional` | yo'q | `true` — qo'shimcha kichik kurs, standart `false` |
| `topics` | yo'q | yangi testlarning mavzulari: kod yoki slug, `[T1.1]` |
| `level` | yo'q | yangi testlarning darajasi, 0–5 |

`topics`da faqat **ichki** (bargdagi) mavzu bo'ladi. Yangi test bor, lekin
`topics` yo'q bo'lsa, ogohlantirish chiqadi va testlar mavzusiz yoziladi.

Qo'shimcha kichik kurs kurs foiziga kirmaydi va ketma-ket rejimda
keyingilarni to'smaydi. Uning o'z ichidagi qadamlar baribir ketma-ket
ochiladi.

## 4. Kichik kurs matni

- `## <raqam>. <nom>` — mavzu, `### <nom>` — bo'lak.
- `::: <tur> <qadam-id> [kalit=qiymat …]` blokni ochadi, yolg'iz `:::`
  qatori yopadi. Belgilar **qator boshida** turadi. Blok ichidagi `#`
  sarlavhalar oddiy matn.
- `:: <tur> <qadam-id> kalit=qiymat …` — bir qatorli qadam.
- Bloklardan tashqarida boshqa matn bo'lsa — xato.
- Qadam ID'si: harf, raqam va `-`, ko'pi bilan 20 belgi, shu kichik kurs
  ichida takrorlanmaydi.
- Qiymat ichida bo'sh joy bo'lmaydi.

| Qadam | Yozilishi |
|---|---|
| Matn | `::: matn d1` |
| Yangi test | `::: test t1 [ball=1] [rejim=matn\|son] [xatolik=0.01] [daraja=1]` |
| Bankdagi test | `:: test t5 ref=<external_id yoki T-kod> [ball=1]` |
| Bankdagi masala | `:: masala m1 ref=<external_id yoki P-kod> [ball=5]` |
| Video | `:: video v1 url=<YouTube havolasi>` |

`ball` yozilmasa: test — 1, masala — 5. `daraja` yozilmasa, kichik kursning
`level`i olinadi.

`ref` faqat **bankda allaqachon bor** masala va testga ishora qiladi. Yangi
masalani avval masalalar ZIP importidan o'tkazing. Shu ZIP'dagi yangi testga
`ref` berib bo'lmaydi. Bir xil yozuv ham kod, ham `external_id` bo'lsa, kod
ustun turadi.

### Yangi test

Yopiq test: savol, keyin har qatorda bitta variant. `[x]` — to'g'risi.

```
::: test t1
$7$ ning o'n jufti qaysi son?

[ ] $2$
[x] $3$
[ ] $4$

Izoh: $7 + 3 = 10$.
:::
```

Ochiq test: `Javob:`, bir nechta javob `;` bilan ajratiladi.

```
::: test t2 rejim=son xatolik=0.01
$\frac{1}{3}$ ni o'nli kasrda yozing.

Javob: 0.33; 1/3
Izoh: $1 : 3 = 0{,}333\ldots$
:::
```

- Tartib: savol → variantlar yoki `Javob:` → ixtiyoriy `Izoh:`. `Izoh:` blok
  oxirigacha davom etadi, ichida bir necha xatboshi bo'lishi mumkin.
- Variantlar va `Javob:` birga kelsa — xato.
- `rejim` va `xatolik` faqat `Javob:`li testga yoziladi, `xatolik` faqat
  `rejim=son` bilan.
- Variant bir necha qatorga cho'zilishi mumkin: keyingi belgigacha hammasi
  shu variantniki.
- Qolgan qoidalar panelda test qo'shish bilan bir xil.
- Test bankka `external_id` = `K1.2.1-t1` bilan yoziladi.

### Belgiga o'xshagan matn

Matn qatori o'zi belgi bilan boshlansa, oldiga `\` qo'yiladi, o'qishda u
olib tashlanadi:

| Qayerda | Qanday qatorlar |
|---|---|
| `matn` bloki va `Izoh:` ichida | `\:::` |
| Savol va variantlarda | `\:::`, `\[ ]`, `\[x]`, `\Javob:`, `\Izoh:` |
| `Javob:` ichidagi nuqtali vergul | `\;` |

## 5. Rasmlar

`![tavsif](images/x.png)`. PNG, JPEG, GIF yoki SVG, qoidalari masala
importidagi bilan bir xil ([`format-spec.md`](format-spec.md)). Hajmi katta
yoki formati boshqa rasm — xato, ishlatilmagan rasm yozilmaydi.

R2'da rasm nomi uning mazmunidan olinadi. Shuning uchun qayta importda
o'zgarmagan rasm qayta yuklanmaydi, eksportda esa rasm nomi boshqacha
chiqadi (`images/3kTq….png`).

## 6. Import nima qiladi

**Ko'rik** hech narsa yozmaydi. Har fayl uchun holat (yangi, yangilanadi,
o'zgarishsiz, xato), mavzu va qadamlar soni, yashiriladigan va
o'chiriladigan qadamlar soni ko'rinadi. Xatolar fayl nomi va qator raqami
bilan chiqadi, topilmagan `ref`lar bitta ro'yxatda, nusxa olish mumkin.

**Yozish**: avval katta kurslar va `kurs.md`lar, keyin har so'rovda bitta
kichik kurs, bitta tranzaksiyada. To'xtab qolsa, `/admin/imports`dan davom
ettiriladi (ZIP taxminan bir kun saqlanadi).

- *Hammasi yoki hech narsa*: bitta faylda xato bo'lsa ham import
  boshlanmaydi.
- *Xatolarni o'tkazib yuborish*: xato fayllar hisobotga yoziladi, qolganlari
  import bo'ladi.

**Yangi kurs** qoralama, narxsiz va ketma-ket rejimda yaratiladi.
O'quvchilarga xabar ketmaydi.

**Qayta import**:

- Hamma narsa ID bo'yicha topiladi va joyida yangilanadi. Boshqa bo'lak yoki
  mavzuga ko'chgan qadamda o'quvchi natijasi saqlanadi.
- ZIP'dagi kichik kurs to'liq moslanadi. Fayldan olib tashlangan qadamni
  o'quvchi ochgan yoki bajargan bo'lsa, u yashiriladi, aks holda o'chiriladi.
  Faylga qaytgan qadam yana ochiladi.
- Qadamning turi yoki `ref`i o'zgarsa va o'quvchi unga tekkan bo'lsa, eskisi
  yashiriladi, yangisi yaratiladi.
- `ball` yoki to'g'ri javob o'zgarsa, topshirilgan javoblar qayta baholanadi.
- O'quvchi javob bergan testni yopiqdan ochiqqa (yoki aksincha) o'tkazib va
  o'quvchi tanlagan variantni olib tashlab bo'lmaydi: bu xato. Bunday holda
  qadamga **yangi ID** bering.
- Fayldagi nom va matnlar paneldagi tahrirlarni almashtiradi. Kursning
  narxi, holati va sozlamalari, test yosh toifalari o'zgarmaydi.
- Panelda qo'lda qo'shilgan qadamlar saqlanadi va bo'lak oxirida turadi.
- Panelda yashirilgan qadam faylda bo'lsa, import uni yana ochadi.
- Olib tashlangan yangi testning o'zi bankda qoladi.

**Bekor qilish** (`/admin/imports`) import yaratgan narsalarnigina o'chiradi.
Qoladi: o'quvchi tekkan yoki ichida qo'lda qo'shilgan qadami bor kichik
kurslar; ichi bo'shamagan, o'quvchisi, buyurtmasi yoki promokodi bor kurslar;
kursi bor katta kurslar; biror qadam ishlatayotgan testlar. Sababi ro'yxatda
ko'rinadi.

## 7. Eksport

Eksport qilingan ZIP'ni qayta import qilish hech narsani o'zgartirmaydi.

- ID'si yo'q kurs, kichik kurs, mavzu, bo'lak va qadamlarga ID beriladi va
  bazaga yoziladi. Yangi qadamlar `d1` (matn), `t1` (test), `m1` (masala),
  `v1` (video) qatorini davom ettiradi.
- Kurs importi yaratgan testlar to'liq yoziladi, qolganlari `ref` bilan.
  Panelda format aytolmaydigan qilib o'zgartirilgan test ham (masalan,
  mavzulari kichik kursnikidan farq qilsa) `ref` bilan yoziladi.
- `topics` va `level` bazada alohida saqlanmaydi, eksportda testlardan
  olinadi: yangi testi yo'q kichik kursda ular chiqmaydi.
- Yashirilgan qadamlar va faqat ulardan iborat bo'lak yoki mavzular
  yozilmaydi.
- Narx, holat, sozlamalar va muddatlar ZIP'ga kirmaydi.
