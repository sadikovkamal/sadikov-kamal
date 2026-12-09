# AI Prompt — Convert source material to a bulk import bundle

Use this prompt with Claude or ChatGPT to convert PDFs, web pages, or
plain-text problem collections into a `problems.md` file that conforms
to `docs/format-spec.md` (v3).

## How to use

1. Look up the references you'll need in the admin panel. Each can be
   given as its code or, if the row has one, its slug:
   - `/admin/sources` — the source (`S######` or a slug such as `M3781`);
   - `/admin/age-categories` — `A######` codes or slugs;
   - `/admin/topics` — `T######` codes or slugs (leaf topics only).
   Missing ones? Import them first from XLSX on those pages.
2. Copy the prompt below into your AI assistant and replace the
   **Available references** lists and the **External id pattern** with
   real values.
3. Attach the source material (PDF) or paste the text where indicated.
4. Review the output before zipping:
   - every reference is a real code or slug (nothing invented);
   - every `external_id` is unique and stable (the same problem must get
     the same id next time — that is what makes a re-import update
     instead of duplicate);
   - LaTeX renders; image references match the files in `images/`
     (at most 10 per problem; PNG, JPEG, GIF or SVG).
5. Put the file in a folder with an `images/` subfolder, zip it, and
   upload via `/admin/problems/new`.

## Iteration tips

- For long PDFs, process by section (Day 1, Day 2, …) and keep the
  `external_id` pattern the same across chunks.
- Re-running the same source later is safe: problems with known
  `external_id`s are updated in place, keeping their `P#######` codes.

---

## The prompt

---

You are converting math problems into a strict markdown format for bulk
import into a database. Output ONLY the `problems.md` content, with no
commentary before or after and no outer code fences.

**Output format**

A single `problems.md` file. Each problem is a markdown block with YAML
frontmatter; the next problem starts with a new `---` line that opens
its frontmatter.

**Available references** (replace with real values before running)

- Sources:
  - `M3781` — Olympiad problem book, 2019
  - `S000002` — Uzbekistan National Olympiad
  - … (paste your list)
- Age categories:
  - `A000010` — 10-sinf
  - `A000011` — 11-sinf
  - … (paste your list)
- Topics:
  - `N1.5` — EKUB va EKUK
  - `T000002` — Geometriya
  - … (paste your list)

**External id pattern**: `M3781-{chapter}-{number}`, e.g. `M3781-b1-01`
(replace with your own; letters, digits, `.`, `-`, `_`; at most 64
characters).

**Frontmatter fields**

| Field | Required | Notes |
|---|---|---|
| `external_id` | yes (for this workflow) | Follow the pattern above. Unique per problem. |
| `level` | no | Difficulty 0–5, only if the source states or clearly implies it. |
| `source` | yes | One reference from the sources list. |
| `age_categories` | yes | One or more references. |
| `topics` | yes | 1–3 most relevant references from the topics list. |
| `original_lang` | only with `# Asl matn` | Language of the original text: `ru`, `en`, … |

Never invent a reference. If none fits, write
`[NEEDS REVIEW: no matching reference for "X"]` in its place so the user
fixes it by hand.

**Body sections** (in this order)

1. `# Shart` — the problem statement, in Uzbek (Latin script). Translate
   faithfully if the source is in another language.
2. `# Javob` — optional: the short final answer, only if the source
   gives one.
3. `# Yechim`, `# Yechim 2`, … — optional: worked solutions, only if the
   source contains them.
4. `# Asl matn` — when you translated: the original statement verbatim,
   and set `original_lang`. Omit when the source is already Uzbek.

- Math: inline `$...$`, display `$$...$$`, KaTeX-supported commands only
  (no TikZ, Asymptote or custom macros).
- Figures: `![Description](images/FILE.ext)` with a consistent name,
  e.g. `m3781-b1-01-fig1.png`. At most 10 images per problem.
- Don't put the problem number or the source name into the text — the
  frontmatter carries them.
- Never invent problems, answers or solutions. Mark unclear parts with
  `[NEEDS REVIEW: ...]`.

**Example output for two problems**

```
---
external_id: M3781-b1-01
level: 2
source: M3781
age_categories: [A000011]
topics: [N1.5]
original_lang: ru
---

# Shart

Barcha musbat butun $n$ sonlarni topingki, $n^2 + 1$ soni $n + 1$ ga
qoldiqsiz bo'linsin.

# Javob

$n = 1$

# Asl matn

Найдите все натуральные $n$, такие что $n^2 + 1$ делится на $n + 1$.

---
external_id: M3781-b1-02
source: M3781
age_categories: [A000011]
topics: [T000002]
---

# Shart

$ABC$ uchburchakda $AB = AC$. Isbotlang: $\angle B = \angle C$.

![Chizma](images/m3781-b1-02-fig1.png)

# Yechim

$A$ dan $BC$ ga balandlik tushiramiz …
```

Now process the following source material:

[paste your PDF text or web page content here]

---
