# Examples

Reference bundles for the bulk importers (format v3,
`docs/format-spec.md`). Their references (`S000005`, `T000001`,
`A000011`, …) match `npm run db:seed`; on a real database replace them
with your own codes or slugs.

## Layout

- `sample-batch/` — problems bundle, unzipped (version controlled, so
  changes show up in diffs).
- `sample-batch.zip` — the same, packaged for `/admin/problems/new`.
- `sample-tests/` — `tests.xlsx` + `images/` for the tests importer.
- `sample-tests.zip` — the same, packaged for `/admin/tests` →
  **XLSX import**.

- `sample-course/` — course bundle ([`docs/course-format.md`](../course-format.md)),
  unzipped: 1 program, 1 course, 1 chapter, 3 topics, 7 steps, 4 new tests.
- `sample-course.zip` — the same, for `/admin/courses` → **ZIP import**.
  It names topic `T1.1` (a leaf topic with that slug) and problem
  `M3900-q2-b02-07`; without them the preview shows exactly those errors.

## Regenerating

```bash
npx tsx scripts/build-sample-zip.ts
```

It zips `sample-batch/` as it is on disk (forward-slash paths) and
regenerates `sample-tests/`, `sample-tests.zip` and `sample-course.zip`. Windows'
`Compress-Archive` writes backslash paths the importer can't read — use
the script, Python or 7-zip.

## What's inside

`sample-batch.zip`:

| Problem | What it covers |
|---|---|
| 1 | v2 style: codes only, no `external_id` — still imports unchanged |
| `SAMPLE-v3-01` | `external_id`, `level`, `# Javob`, `# Yechim` + `# Yechim 2`, PNG image |
| `SAMPLE-v3-02` | SVG image (sanitized on import), `# Asl matn` + `original_lang: ru` |
| `SAMPLE-v3-03` | `# Javob`, PNG image |

`sample-tests.zip` (`tests.xlsx`):

| Row | What it covers |
|---|---|
| `SAMPLE-T-01` | closed question, `manba`, `daraja`, `mavzular`, `yosh` |
| `SAMPLE-T-02` | `rasm` (PNG under the question), an SVG inside an option, `asl_matn` + `asl_til` |
| `SAMPLE-T-03` | open question, number mode |

The PNGs are 67-byte 1×1 placeholders; the SVG is a small drawing.

## Manual test

1. `/admin/problems/new` → upload `sample-batch.zip` → **Tekshirish**:
   4 rows, all **yangi**.
2. Import. Open the problems: the answer, the collapsible *Asl matn*
   and the SVG show on the problem page.
3. Upload the same ZIP again: rows with `external_id` now say
   **yangilanadi**, the first one **yangi** (it has no id, so it would
   be a copy — this is the duplicate case `external_id` exists for).
4. `/admin/tests` → **XLSX import** → `sample-tests.zip`, same checks.
5. `/admin/imports`: both runs, their CSV reports and **Bekor qilish**.

To exercise an edge case, copy `sample-batch/` to a sibling folder,
change it, and zip it the same way.
