# Sadikov Kamal

Math olympiad problem bank and course platform for Uzbekistan. One admin
owns the problems, tests and courses in the web panel and sells the
courses; students buy (or claim by promo code) and study them in a
Telegram Mini App, and name their own teacher (mentor) by link, who sees
the answers and checks their notebook. Lives at `sadikov-kamal.uz`.

## Stack

| Layer | Choice |
|---|---|
| Framework | Next.js 16 (App Router, Turbopack) + TypeScript + React 19 |
| Database | PostgreSQL 17 |
| ORM | Drizzle ORM |
| Auth | Custom session-based (bcrypt + DB-revocable tokens) |
| Storage | Cloudflare R2 (S3-compatible) |
| UI | Tailwind CSS v4 + shadcn/ui (base-nova style) |
| Math rendering | KaTeX (server-rendered) |
| Problem editor | TipTap + MathLive (visual), CodeMirror 6 (source) |
| Students | Telegram bot + Mini App (`/tg`) |
| Hosting | Cloudflare Workers via OpenNext (app), Neon (production DB) |

## Local development

### Prerequisites

- Node.js 22+
- Docker Desktop (for the local Postgres)
- A Cloudflare R2 bucket — see [`docs/r2-setup.md`](docs/r2-setup.md)

### First-time setup

```bash
git clone https://github.com/sadikovkamal/sadikov-kamal
cd sadikov-kamal
npm install
cp .env.example .env.local        # then fill in DATABASE_URL + R2 creds
docker compose up -d              # local Postgres on port 5434
npm run db:migrate                # apply schema
npm run db:seed                   # admin@example.com / ChangeMe123! + reference data
npm run dev
```

Visit `http://localhost:3000/login`. The smoke suite and CI talk to a
second dev server on port 3001 (see "Smoke tests").

### Useful commands

| Command | Purpose |
|---|---|
| `npm run dev` | Start dev server (Turbopack) on port 3000 |
| `npm run dev:webpack` | Same with webpack (use with the PGlite local DB) |
| `npm run build` / `npm start` | Plain Next.js production build / server |
| `npm run lint` | ESLint |
| `npx tsc --noEmit` | Typecheck the app |
| `npx tsc -p tsconfig.scripts.json --noEmit` | Typecheck `scripts/` |
| `npm run db:migrate` | Apply pending migrations |
| `npm run db:seed` | Seed dev admin + reference data (idempotent on email) |
| `npm run db:seed:prod` | Create the production admin (refuses weak defaults) |
| `npx tsx scripts/reset-admin-password.ts` | New password for the admin (`NEW_PASSWORD`, `DATABASE_URL`) |
| `npm run db:studio` | Browse the DB in a web UI (https://local.drizzle.studio) |
| `npm run db:local` | PGlite server on 127.0.0.1:5434 (no Docker) |
| `npm run smoke` | Run the smoke suite (see below) |
| `npm run preview` | OpenNext build + run locally in workerd |
| `npm run deploy` | Build → migrate → deploy to Cloudflare Workers |

`npm run db:generate` and `npm run db:push` are disabled on purpose:
migrations from `0018` on are hand-written SQL (add the file and a
`meta/_journal.json` entry by hand — see `docs/HANDOFF.md`).

### Smoke tests

`scripts/<area>-smoke.ts` scripts exercise each area end-to-end against a
local database. `scripts/run-all-smokes.sh` is the list of record: 44
scripts, 42 of which run by default (`r2-smoke.ts` and `import-smoke.ts`
need a live bucket and `SMOKE_LIVE_R2=1`).

```bash
# terminal 1: dev server the HTTP smokes hit
DATABASE_URL=postgres://...@127.0.0.1:5434/... npx next dev -p 3001
# terminal 2
DATABASE_URL=postgres://...@127.0.0.1:5434/... npm run smoke
```

The runner refuses any `DATABASE_URL` that is not on `127.0.0.1`, blanks
the `R2_*` variables, and reads `SMOKE_BASE_URL` (default
`http://localhost:3001`). Scripts that import `"server-only"` modules run
with `--conditions=react-server`; the ones using `react-dom/server` must
run without it.

## Deployment

Cloudflare Workers (Workers Paid plan) via `@opennextjs/cloudflare`.
Pushes to `main` deploy through Cloudflare Workers Builds; migrations run
after a successful build. Full guide: [`docs/deployment.md`](docs/deployment.md).
To redeploy without code changes, use **Retry build** in the Worker's
Deployments tab, or push any commit to `main`.

> Don't run the OpenNext build on a machine whose `.env.local` holds
> production secrets — they get inlined into the bundle. Build in CI.

Runtime secrets (`npx wrangler secret put <NAME>`):

```
DATABASE_URL                  # Neon connection string (or bind Hyperdrive)
SESSION_SECRET                # session token HMAC key
CRON_SECRET                   # bearer token for /api/cron/* routes
R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET_NAME, R2_PUBLIC_URL
TELEGRAM_BOT_TOKEN            # from @BotFather
TELEGRAM_WEBHOOK_SECRET       # webhook secret_token
TELEGRAM_BOT_USERNAME         # without @, for course / mentor / invite links
TELEGRAM_PAYMENT_PROVIDER_TOKEN  # optional: Click / Payme token from @BotFather
APP_URL                       # public origin, e.g. https://sadikov-kamal.uz
```

`SEED_ADMIN_*` are only used by `npm run db:seed:prod`, run once locally.

Cron jobs (Cloudflare Cron Triggers in `wrangler.jsonc`, dispatched by `worker.ts`):

| Path | Schedule | Purpose |
|---|---|---|
| `/api/cron/cleanup-sessions` | `0 3 * * *` | Drop expired session rows |
| `/api/cron/cleanup-login-attempts` | `0 5 * * *` | Drop login_attempts older than 24h |
| `/api/cron/due-reminders` | `0 * * * *` | Remind students about deadlines |
| `/api/cron/mentor-digest` | `0 14 * * *` | Daily digest for mentors (19:00 Tashkent) |
| `/api/cron/exams` | `*/10 * * * *` | Close expired exam attempts, send reminders and results |

> Images uploaded in the editor go to `problems/draft/` (new problem) or
> `problems/{id}/` (edit). Deleting a problem or a solution removes
> its images from R2 unless another body still references them; images
> from drafts that were never saved are not swept.

Daily DB backup runs from a GitHub Actions workflow
(`.github/workflows/db-backup.yml`) at 02:00 UTC and uploads a
gzipped `pg_dump` to `backups/` in a **private** bucket
(`R2_BACKUP_BUCKET_NAME`). The job fails until the `R2_BACKUP_*` GitHub
secrets exist, and refuses the public uploads bucket. See
`docs/admin-guide.md` and `docs/restore.md`.

## Documentation

| Doc | What |
|---|---|
| [`docs/format-spec.md`](docs/format-spec.md) | Bulk-import bundle format (v2) — source of truth for the importer |
| [`docs/ai-import-prompt.md`](docs/ai-import-prompt.md) | LLM prompt that converts PDFs/web pages into the import format |
| [`docs/admin-guide.md`](docs/admin-guide.md) | Day-to-day operations: selling courses, adding problems, taxonomy, restore backups |
| [`docs/teacher-guide.md`](docs/teacher-guide.md) | Ustoz (mentor) uchun qo'llanma: o'quvchini tekshirish |
| [`docs/deployment.md`](docs/deployment.md) | Cloudflare Workers + Neon + R2 deployment |
| [`docs/r2-setup.md`](docs/r2-setup.md) | Cloudflare R2 bucket setup — bucket, public URL, API token |
| [`docs/examples/`](docs/examples/) | Reference bundles used by the importer smoke tests |

## Plan / phase docs

Sadikov Kamal was built in 10 phases, each with its own design doc under
`docs/archive/phases/` (`phase-00-project-skeleton.md` through
`phase-10-polish-and-production.md`). They describe the intent and
acceptance criteria for each layer; the actual implementation diverges
in places (notes in each phase's commit message).

## License

Private.
