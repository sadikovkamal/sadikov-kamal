# Deployment

End-to-end guide for shipping this app to Cloudflare Workers + Neon + Cloudflare R2.

## Stack

| Layer | Service | Plan | Notes |
|---|---|---|---|
| App hosting | **Cloudflare Workers** (via `@opennextjs/cloudflare`) | **Workers Paid** ($5/mo) — required | Workers Builds deploys from `main` |
| Database | **Neon Postgres** | Free → Launch | Frankfurt region; optional Hyperdrive in front |
| Object storage | **Cloudflare R2** | Free tier | Images + daily backups |
| DNS + Domain | **Cloudflare** | Free | Registrar + DNS in one place |
| Error tracking | **Sentry** (optional) | Free 5k events/mo | |
| Uptime | **UptimeRobot** (optional) | Free | Pings `/api/health` |

Workers **Free does not work**: the compressed bundle is ~4.0 MB (Free
limit 3 MB) and bcrypt login needs more than the Free 10 ms CPU per request.

### How it fits together

- `wrangler.jsonc` — Worker `sadikov-kamal`, entry `worker.ts`,
  `nodejs_compat`, `ASSETS` + `IMAGES` bindings, Cron Triggers,
  observability (Workers Logs) on, optional Hyperdrive block (commented).
- `open-next.config.ts` — OpenNext config (static-assets incremental cache;
  the app has no ISR).
- `worker.ts` — wraps the generated `.open-next/worker.js` and adds a
  `scheduled` handler that calls `/api/cron/*` with
  `Authorization: Bearer $CRON_SECRET`.

## One-time account setup

1. **GitHub** — repo must be pushable; Workers Builds deploys from here.
2. **Neon** — https://neon.tech (sign in with GitHub).
3. **Cloudflare** — https://dash.cloudflare.com (Workers + R2 + DNS +
   Registrar all live here). Subscribe to **Workers Paid**.

## Step-by-step

### 1. Database — Neon

1. Neon Console → **New Project**: `sadikov-kamal-prod`, region **Frankfurt** (closest to UZ).
2. Copy two connection strings:
   - **pooled** (`…-pooler…`) → `DATABASE_URL` (runtime fallback, migrations, seed).
   - **direct** (no `-pooler`) → for Hyperdrive (step 1a).
3. (Optional, recommended) Upgrade to **Launch** ($19/mo) once you cross
   ~0.4 GB so PITR backups + no auto-suspend kick in.

Workers can't share sockets across requests, so `src/db/index.ts` opens one
postgres.js client per request. It uses the `HYPERDRIVE` binding's
connection string when bound, otherwise `DATABASE_URL`.

#### 1a. Hyperdrive (recommended)

```bash
npx wrangler hyperdrive create sadikov-kamal-db \
  --connection-string="<Neon DIRECT (non-pooler) URL>" --caching-disabled
```

Uncomment the `hyperdrive` block in `wrangler.jsonc` and paste the returned
`id`. Caching stays disabled so admin edits are visible immediately.

### 2. Object storage — Cloudflare R2

Follow [`docs/r2-setup.md`](r2-setup.md): bucket, public URL, scoped API
token, CORS + lifecycle. Read its **backup security** note before enabling
the daily backup.

### 3. Domain — Cloudflare Registrar

1. Cloudflare → **Domain Registrar** → register `your-domain.com`.
2. DNS is auto-configured in the same dashboard — nothing to do yet.
3. (Skip if registering a `.uz` via uznic.uz — point its nameservers at
   Cloudflare anyway, for the free CDN + DNS.)

### 4. Generate secrets

Run locally:

```bash
openssl rand -hex 32   # SESSION_SECRET
openssl rand -hex 32   # CRON_SECRET
```

### 5. Worker — Workers Builds (CI)

> ⚠️ **Never run the OpenNext build on a machine whose `.env` / `.env.local`
> holds production secrets.** OpenNext inlines those values into the bundle
> as fallbacks. Build in CI (Workers Builds). On Windows the build also needs
> symlink permission — use WSL or enable Developer Mode.

1. Workers & Pages → **Create** → **Import a repository** → select the
   GitHub repo, production branch `main`.
2. **Build settings**:
   - Build command: `npx opennextjs-cloudflare build`
   - Deploy command: `npx tsx scripts/run-migrate.ts && npx opennextjs-cloudflare deploy`
3. **Build variables** (Settings → Build → Variables and secrets):

   | Key | Why |
   |---|---|
   | `DATABASE_URL` | Neon **direct** (non-pooler) URL — migrations run in the deploy step (`run-migrate` fails hard without it; the pooler drops the long migration transaction) |
   | `R2_PUBLIC_URL` | `next.config.ts` reads it at build for `next/image` `remotePatterns` and CSP `img-src` |
   | `NODE_VERSION` | `22` |
   | `CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE` | Any dummy URL, e.g. `postgresql://local:local@localhost:5432/local` — `opennextjs-cloudflare deploy` refuses to start without it once Hyperdrive is bound |

4. **Runtime secrets** — Worker → Settings → **Variables and Secrets**, or:

   ```bash
   npx wrangler secret put DATABASE_URL
   ```

   | Key | Value source |
   |---|---|
   | `DATABASE_URL` | Neon pooled URL (step 1) |
   | `SESSION_SECRET` | step 4 |
   | `CRON_SECRET` | step 4 — required in production (Cron Triggers use it) |
   | `R2_ACCOUNT_ID` | step 2 |
   | `R2_ACCESS_KEY_ID` | step 2 |
   | `R2_SECRET_ACCESS_KEY` | step 2 |
   | `R2_BUCKET_NAME` | `sadikov-kamal-uploads` |
   | `R2_PUBLIC_URL` | `https://pub-<hash>.r2.dev` |

5. Trigger a build. Migrations run after a successful build, before the
   new Worker goes live; if they fail, the previous Worker keeps serving.

Manual alternative (from CI or a clean machine): `npm run deploy`
(build → `tsx scripts/run-migrate.ts` → `opennextjs-cloudflare deploy`).
Local Workers runtime check: `npm run preview` (builds, then serves via
local workerd).

### 6. First admin user

Run locally (one time only):

```bash
SEED_ADMIN_EMAIL='you@example.com' \
SEED_ADMIN_PASSWORD='use-a-strong-random-password' \
SEED_ADMIN_NAME='Your Name' \
DATABASE_URL='<neon-pooled-url>' \
npm run db:seed:prod
```

The script refuses to run if any user already exists, so re-runs are safe.

### 7. Verify on `*.workers.dev`

- `https://sadikov-kamal.<subdomain>.workers.dev/api/health` → `{"status":"ok","db":"up",...}`
- `/login` → admin login works
- `/admin` → create one test problem with an image → confirm:
  - Markdown renders
  - Image appears (served from R2)
  - Refresh works

### 8. Custom domain

Workers → **sadikov-kamal** → Settings → **Domains & Routes** → **Add** →
Custom domain → `sadikov-kamal.uz`, then `www.sadikov-kamal.uz`. (Or add
`routes` with `"custom_domain": true` in `wrangler.jsonc`.) DNS records and
SSL are created automatically.

The app sends HSTS itself (`next.config.ts`) — Vercel used to add it
implicitly.

#### Cutover from Vercel

1. Deploy to `*.workers.dev` and set all secrets (steps 5–6).
2. Smoke test `/api/health` and login (step 7).
3. Attach the custom domain (above).
4. Remove the domain from the Vercel project, then delete the Vercel
   project (this also stops its cron jobs).

### 9. Manually trigger first backup (sanity check)

Backups are produced by the GitHub Actions workflow
`.github/workflows/db-backup.yml` (daily `pg_dump` → R2). Trigger it once:

Actions tab → **Daily DB Backup** → **Run workflow**.

The job uploads `backups/backup-YYYY-MM-DD.sql.gz`. Confirm it is **not**
public: `curl -I <R2_PUBLIC_URL>/backups/backup-<date>.sql.gz` must not
return 200 — see [`docs/restore.md`](restore.md).

### 10. Monitoring

- **Workers Logs** — dashboard → Worker → **Logs** (enabled via
  `observability` in `wrangler.jsonc`). Live tail: `npx wrangler tail`.
- **Cron runs** — Worker → Settings → Triggers → Cron Triggers → past events.
- **UptimeRobot** (optional) → new monitor → URL = `https://your-domain.com/api/health`
  → check every 5 minutes. Email alert on failure.

## Ongoing operations

### Deploying changes

Push to `main` → Workers Builds builds → migrations run → Worker deploys.
No manual step required.

### Adding a new migration

```bash
# Make schema changes in src/db/schema/*.ts
npm run db:generate    # creates a new SQL migration in src/db/migrations/
npm run db:migrate     # apply to local dev DB
# Commit and push. The next deploy applies it on prod.
```

### Backups

- **Automatic**: daily 02:00 UTC, GitHub Actions writes a gzipped
  `pg_dump` to `<bucket>/backups/` (newest 30 kept).
- **Pulling backups locally**: see `docs/restore.md`.

### Rotating CRON_SECRET / SESSION_SECRET

1. Generate new value: `openssl rand -hex 32`.
2. `npx wrangler secret put CRON_SECRET` (or the dashboard). Saving a
   secret deploys a new Worker version — no rebuild needed.
3. Rotating `SESSION_SECRET` invalidates all live sessions — users must
   log in again. That's intentional after a suspected leak.

## Telegram bot

Optional until the bot exists: without its secrets the webhook and
`/api/tg/*` answer 503 (closed), the rest of the site is unaffected.

1. In Telegram, open **@BotFather** → `/newbot` → pick a name and
   username; copy the token.
2. BotFather → `/mybots` → your bot → **Bot Settings → Configure Mini App
   → Enable Mini App** (Main Mini App) with URL `https://<domain>/tg`.
3. Set the Worker secrets and the public origin:

   ```bash
   npx wrangler secret put TELEGRAM_BOT_TOKEN       # token from step 1
   npx wrangler secret put TELEGRAM_WEBHOOK_SECRET  # openssl rand -hex 32
   npx wrangler secret put TELEGRAM_BOT_USERNAME    # without @; course and mentor links
   npx wrangler secret put APP_URL                  # https://<domain>
   ```

4. Register the webhook and the chat menu button once (and again after
   changing the domain or the webhook secret), from a trusted machine:

   ```bash
   TELEGRAM_BOT_TOKEN=... TELEGRAM_WEBHOOK_SECRET=... APP_URL=https://<domain> \
     npx tsx scripts/telegram-setup.ts
   ```

   Run it again after deploying migration `0039`: payments need the
   `pre_checkout_query` update, which older registrations don't receive.

5. Payments (each is optional): Stars need no setup; Click / Payme — BotFather
   → `/mybots` → **Payments** → copy the token into the Worker secret
   `TELEGRAM_PAYMENT_PROVIDER_TOKEN`; card transfer — `/admin/settings`.
   Telegram's terms ask bots to sell digital goods for Stars; check them
   before relying on another method.
6. Check: send `/start` to the bot — it answers with an "Ilovani ochish"
   button that opens `/tg`.

`/tg` has its own security headers (next.config.ts): no `X-Frame-Options`
and CSP `frame-ancestors https://web.telegram.org https://*.telegram.org`
so Telegram Web can embed it. Every other page keeps `DENY`.

## Cost summary

| Scenario | Monthly cost |
|---|---|
| Baseline (Workers Paid, Neon Free, R2 free tier) | ~$5 (domain ~$10/yr) |
| When the DB outgrows Neon Free (~0.4 GB) | +$19 (Neon Launch) |
| Workers Paid usage over 10M requests / 30M CPU-ms | pay-as-you-go |

## Troubleshooting

| Symptom | Likely cause | Fix |
|---|---|---|
| `Environment variables missing: …` in Workers Logs | Runtime secret not set | `npx wrangler secret put <NAME>` |
| `Failed query: …` on every page | DB unreachable | Check `DATABASE_URL` / Hyperdrive id; if Neon Free, the DB may be auto-suspended (wait 2s and retry) |
| `Cannot perform I/O on behalf of a different request` | DB client reused across requests | Import `db` from `@/db` (per-request proxy); don't cache clients at module scope |
| Images missing / blocked by CSP | `R2_PUBLIC_URL` not set at **build** time | Add it to Workers Builds variables and rebuild |
| Cron run fails with 401/503 | `CRON_SECRET` missing or mismatched | Set the secret; check Cron Triggers past events |
| Build fails on migration | Schema drift or `DATABASE_URL` missing in build vars | Run `npm run db:migrate` locally first to see the actual error |
| Deploy rejected: script too large | Workers Free plan | Subscribe to Workers Paid |
| `Source not found: imo` on import | Import format vs DB name mismatch | The internal name lookup is case-insensitive — make sure `IMO` exists in `sources` |
