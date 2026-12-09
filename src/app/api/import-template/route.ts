import JSZip from "jszip";
import { requireRole } from "@/lib/auth";

// Route uses cookies() via requireRole("teacher") and must never be statically
// prerendered. Force the Node.js runtime because JSZip uses Buffer.
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Returns a minimal v3 import bundle as a ZIP (docs/format-spec.md).
 * Teacher-only, like the upload page.
 *
 * References used in the sample (S000005, A000011, T000001, …) are
 * placeholders: replace them with real codes or slugs from
 * `/admin/sources`, `/admin/age-categories`, `/admin/topics`.
 */
export async function GET() {
  await requireRole("teacher");

  const zip = new JSZip();

  zip.file(
    "problems.md",
    `---
external_id: NAMUNA-01
level: 2
source: S000005
age_categories: [A000011]
topics: [T000003]
---

# Shart

Barcha musbat butun sonlar $n$ ni topingki, $n^2 + 1$ soni $n + 1$ ga
bo'linsin.

# Javob

$n = 1$

# Yechim

$n^2 + 1 = (n + 1)(n - 1) + 2$, demak $n + 1 \\mid 2$.

---
external_id: NAMUNA-02
source: S000005
age_categories: [A000010, A000011]
topics: [T000002]
original_lang: ru
---

# Shart

$ABC$ uchburchakka ichki chizilgan aylana $BC$ tomonga $D$ nuqtada
tegadi.

![Uchburchak chizmasi](images/namuna-2.png)

Isbotlangki, $AD$ kesma $\\angle BAC$ burchakni teng ikkiga bo'ladi,
agar va faqat agar $AB = AC$ bo'lsa.

# Asl matn

Вписанная окружность треугольника $ABC$ касается стороны $BC$ в точке $D$.
`
  );

  zip.file(
    "images/README.txt",
    `Barcha rasm fayllarini shu papkaga joylang (ichki papkasiz).

Formatlar: PNG, JPG, GIF (har biri 4 MB gacha) va SVG (1 MB gacha;
yuklashda xavfsiz holga keltiriladi: skript, havola va tashqi
resurslar olib tashlanadi).
Har bir masalada eng ko'pi bilan 10 ta rasm bo'lishi mumkin
(# Shart, # Javob, # Yechim va # Asl matn bo'limlari birgalikda).

Markdown ichidan rasmga murojaat:
  ![Tavsif](images/fayl-nomi.png)

Fayl nomida bo'sh joy, kirilcha yoki maxsus belgi bo'lmasligi kerak.
`
  );

  const buffer = await zip.generateAsync({ type: "nodebuffer" });
  return new Response(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": 'attachment; filename="sadikov-kamal-import-template.zip"',
      "Cache-Control": "private, max-age=300",
    },
  });
}
