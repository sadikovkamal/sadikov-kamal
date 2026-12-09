# Bulk Import Formats — v3

This document is the **source of truth** for the import formats. The zod
schemas and parsers in the importer code mirror it; if you change one,
change the other.

| What | File | Page | Limit |
|---|---|---|---|
| Problems | `.zip` (`problems.md` or `problems/*.md` + `images/`) | `/admin/problems/new` | 500 problems, 25 MB zipped / 32 MB unpacked |
| Tests | `.xlsx`, or `.zip` with `tests.xlsx` + `images/` | `/admin/tests` → **XLSX import** | 500 rows, `.xlsx` ≤ 2 MB, `.zip` ≤ 3.5 MB |
| Topics, sources, age categories | `.xlsx` | each taxonomy page → **XLSX import** | 500 rows, 2 MB |

**v2 compatibility.** Every v2 file imports exactly as before: v3 only
adds optional fields, sections and columns. The two visible differences:
a top-level `# Javob` or `# Asl matn` heading (which v2 kept as body
text) now starts its own section, and a v2 file may now carry up to 10
images per problem instead of 1. Taxonomy references still accept the
`S######` / `A######` / `T######` codes; a slug is tried only when no
code matches.

---

## 1. Problems bundle (ZIP)

```
my-batch.zip
├── problems.md            (or problems/p001.md, p002.md, …)
└── images/
    ├── fig1.png
    └── fig2.svg
```

A bundle MUST contain exactly one of:

- a single `problems.md` at the root, problems separated by a `---`
  line that opens the next frontmatter;
- a `problems/` directory with one `.md` file per problem (sorted by
  file name).

### Problem document

```markdown
---
external_id: M3781-b1-01       # optional, ≤ 64 chars, unique per teacher
level: 3                       # optional, 0–5
source: M3781                  # code (S000001) or slug
age_categories: [A000011, abit]
topics: [T000042, N1.5]
original_lang: ru              # optional, language of "# Asl matn"
---

# Shart

Statement. Markdown + KaTeX math: $f(x) = x^2$, $$\sum_{i=1}^{n} i$$.

![Chizma](images/fig1.png)

# Javob

$x = 3$

# Yechim

First worked solution.

# Yechim 2

Second worked solution.

# Asl matn

Найдите все $x$, такие что …
```

### Frontmatter

| Field | Type | Required | Notes |
|---|---|---|---|
| `external_id` | text, 1–64 chars, no control characters | no | Id in the outside bank. If the teacher already has a problem with this id, that problem is **updated** (its `P#######` code is kept). Two problems in one file with the same id are an error. |
| `level` | integer 0–5 | no | Difficulty. Filter on `/admin/problems`. |
| `source` | code or slug | yes | Must be a leaf (a source without children). |
| `age_categories` | list of codes or slugs | yes (≥ 1) | |
| `topics` | list of codes or slugs | yes (≥ 1) | Leaves only. |
| `original_lang` | `ru`, `en`, `uz-Cyrl`, … | no | Only together with a `# Asl matn` section. |

References are looked up among the teacher's own rows: **code first,
then slug** (case-insensitive). Unknown values are errors; the importer
never creates taxonomy rows — import those first (section 3).

### Sections

In this order; only `# Shart` is required:

| Heading | Stored as | Notes |
|---|---|---|
| `# Shart` | problem body | Text above it is ignored. |
| `# Javob` | short answer, kept apart from the solutions | At most once, before the first `# Yechim`. |
| `# Yechim`, `# Yechim 2`, … | one solution each, in order | Same as v2: any heading starting with `# Yechim` opens a solution. |
| `# Asl matn` | original-language text (+ `original_lang`) | At most once, anywhere after `# Shart`. Shown as a collapsible block. |

Headings inside fenced code blocks don't count. Every section follows
the same math rule (each formula must render in KaTeX) and image rules.

The answer is shown to students under the course's solution-visibility
setting, like the worked solutions.

### Images

- Referenced as `![alt](images/name.ext)`; the file must be in `images/`
  (no subfolders). File names: letters, digits, `-`, `_`, `.`.
- **At most 10 distinct images per problem**, counted across all
  sections.
- PNG, JPEG, GIF: at most 4 MB each (the editor's cap). The format is
  read from the bytes, not the extension.
- **SVG**: at most 1 MB. It is sanitized before it is stored: scripts,
  `on*` event attributes, `<foreignObject>`, animation elements, links,
  external resources (`href`/`url()` to anything but `#id`, except inline
  PNG/JPEG/GIF data URIs in `<image>`), `@import`, comments and the
  DOCTYPE are removed. A file with `<!ENTITY>`, a DOCTYPE internal
  subset, non-UTF-8 text, broken markup or a root other than `<svg>` is
  refused. SVG is only ever shown through `<img>` and served as a
  download (`Content-Disposition: attachment`). The Word export prints
  `[rasm yuklanmadi]` in place of an SVG.
- On an update (`external_id`), images the old version used and the new
  one doesn't are deleted from storage.

### Update (upsert) semantics

When `external_id` matches one of the teacher's problems, the import
replaces its body, answer, original text, source, level, topics, age
categories, solutions and images. The `P#######` code, methods and
course links stay. The preview marks such rows **yangilanadi**, new
ones **yangi**.

---

## 2. Tests (XLSX or ZIP)

One question per row; the first row holds the headers (any order,
case-insensitive). Required: `turi`, `savol`, `javob`.

| Column | Required | Notes |
|---|---|---|
| `turi` | yes | `yopiq` (closed) or `ochiq` (open) |
| `savol` | yes | Markdown + math |
| `a` … `h` | closed | 2–8 options; empty ones skipped |
| `javob` | yes | closed: the correct letter; open: accepted answers separated by `;` |
| `rejim` | no | open only: `matn` (default) or `son` |
| `xatolik` | no | open + `son`: allowed difference |
| `izoh` | no | Explanation shown after answering |
| `mavzular` | no | Topic codes or slugs, comma separated (leaves) |
| `yosh` | no | Age-category codes or slugs |
| `external_id` | no | As for problems: a known id updates that test (code and option ids kept, stored answers re-graded) |
| `daraja` | no | 0–5 |
| `manba` | no | Source code or slug (leaf) |
| `rasm` | no | Image file names from `images/`, `;` separated — shown under the question. ZIP only. |
| `asl_matn` | no | Original-language text |
| `asl_til` | no | Its language (`ru`, `en`, …); needs `asl_matn` |

`![](images/x.png)` inside `savol`, the options, `izoh` or `asl_matn`
works too (ZIP only). At most 10 images per row, same image rules as
problems. On an update, empty `manba` / `asl_matn` / `rasm` cells clear
those fields.

**ZIP layout:**

```
tests.zip
├── tests.xlsx
└── images/
    └── q1.png
```

The ZIP goes through a 4 MB server action, hence the 3.5 MB cap; split
bigger banks into several files.

---

## 3. Taxonomy (XLSX)

One sheet per file; one row per topic / source / age category.

| Column | Topics | Sources | Age categories | Notes |
|---|---|---|---|---|
| `name` | yes | yes | yes | Unique among siblings |
| `description` | no | no | no | |
| `slug` | no | no | no | `A-Z a-z 0-9 . _ -`, ≤ 64, unique per teacher (case-insensitive) |
| `parent_id` | no | no | — | `0`/empty = root, or the parent's code (`T000001` / `S000001`) |
| `parent_slug` | no | no | — | A slug of a row in the same file **or** an existing row |

- Give either `parent_id` or `parent_slug`, not both.
- Rows may come in any order: parents are written first. A cycle
  (`A → B → A`) or a row pointing at itself is an error.
- A `slug` the teacher already has **updates** that row's name and
  description. Its parent is not changed (a different parent is an
  error — move it in the tree instead).
- Leaf rule: a node that already holds problems or tests can't get
  children. Sibling names must be unique (in the file and against the
  database).

Templates: `/api/topics-import-template`,
`/api/sources-import-template`, `/api/age-categories-import-template`.

---

## 4. Import modes, report, undo

Every importer first **checks** the file (no writes) and shows each row:
**yangi**, **yangilanadi** or the errors.

- **Hammasi yoki hech narsa** (default): any error → nothing is written.
- **Xatolarni o'tkazib yuborish**: the good rows are written, the rest
  are reported as skipped. File-level errors (bad ZIP, limits) still stop
  everything.

Each run is recorded on `/admin/imports` (kind, file, who, when, counts)
with a **CSV report** (`qator, external_id, kod, holat, xato`; `holat`
is `yaratildi` / `yangilandi` / `o'tkazildi`; for taxonomy the
`external_id` column holds the slug).

**Bekor qilish** (undo) deletes only the rows that run **created**:

- rows nothing uses go at once;
- problems / tests used in a course step that no student has opened or
  answered are listed and go only after confirmation (the steps are
  removed with them);
- rows with student activity, and taxonomy nodes that hold problems,
  tests or other children, are never deleted;
- rows the run **updated are not reverted** — the dialog says how many.

---

## 5. Validation summary

A problem or row fails when: the frontmatter / a column has the wrong
shape; a code or slug is unknown or not a leaf; `external_id` repeats
in the file; the body is empty; a formula doesn't render; a section is
out of order or repeated; an image is missing, unusable (format, unsafe
SVG) or over its size; there are more than 10 images; `original_lang` /
`asl_til` is given without the original text. The whole file fails when
it can't be opened, exceeds its size, unpacked size or row limit, or (ZIP
problems) has both `problems.md` and `problems/`.

---

## Versioning

- **v3** (this document): `external_id` upsert, `level`/`daraja`, slugs,
  `# Javob`, `# Asl matn`, up to 10 images incl. SVG, tests ZIP, taxonomy
  XLSX for all three kinds, partial import, import history with undo.
- **v2**: codes only, one image per problem, no upsert — still accepted
  unchanged.
- v1 (slug identifiers with auto-created taxonomy, `manifest.yaml`,
  `year` / `problem_number` / `answer` frontmatter) is not supported.

## See also

- `docs/examples/sample-batch/` — reference problems bundle (v3).
- `docs/ai-import-prompt.md` — prompt that turns a PDF / web page into
  a v3 `problems.md`.
