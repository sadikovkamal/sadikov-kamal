# Cloudflare R2 setup

What you need before the app can store images: an R2 bucket, public
read access, and an API token scoped to that bucket only.

## 1. Create a bucket

1. Sign in at https://dash.cloudflare.com.
2. Sidebar → **R2 Object Storage** → **Create bucket**.
3. Name: `sadikov-kamal-uploads` (or anything unique within your account).
4. Location: Automatic.
5. Default storage class: Standard.
6. **Create bucket**.

If R2 isn't enabled yet, Cloudflare prompts you to subscribe. The free
tier is enough for MVP (10 GB storage / 1M Class A ops / 10M Class B ops
per month) — pick "Continue" without entering a card if you can.

## 2. Enable public read access

In the bucket → **Settings** → scroll to **Public Development URL** →
**Enable**. Cloudflare gives you a URL like:

```
https://pub-XXXXXXXXXXXXXXXX.r2.dev
```

That's `R2_PUBLIC_URL`. Save it.

> ⚠️ **Everything in this bucket is public** at that URL — including
> `backups/` if the daily DB backup workflow writes here, and `imports/`
> staging ZIPs. Put backups in a separate private bucket (e.g.
> `sadikov-kamal-backups`, no public URL, its own token) — see
> `docs/restore.md` → "Backup security". Check with
> `curl -I <R2_PUBLIC_URL>/backups/backup-<date>.sql.gz`.

> The `pub-*.r2.dev` domain is throttled by Cloudflare and not meant
> for production traffic. For real launches, attach a custom domain
> (`assets.yourdomain.com`) under **Custom Domains** in the same
> Settings panel. DNS for that domain must be on Cloudflare.

## 3. Find your Account ID

The bucket Settings page also shows the **S3 API** endpoint. It looks
like:

```
https://<account-id>.r2.cloudflarestorage.com/sadikov-kamal-uploads
```

The subdomain is your `R2_ACCOUNT_ID` (32 hex characters).

## 4. Create an API token

R2 dashboard → **Manage R2 API Tokens** → **Create API token**.

| Field | Value |
|---|---|
| Token name | `sadikov-kamal-app` |
| Permissions | **Object Read & Write** (the second of three options) |
| Specify bucket(s) | **Apply to specific buckets only** → select `sadikov-kamal-uploads` |
| TTL | Forever |
| Client IP filtering | (leave empty) |

Click **Create API Token**. Cloudflare shows the secret **once**:

- **Access Key ID** → `R2_ACCESS_KEY_ID`
- **Secret Access Key** → `R2_SECRET_ACCESS_KEY`

Copy both into your password manager AND your `.env.local` before
closing the page. If you lose the secret, rotate by creating a new
token.

## 5. Fill in `.env.local`

```env
R2_ACCOUNT_ID=<32 hex chars from step 3>
R2_ACCESS_KEY_ID=<from step 4>
R2_SECRET_ACCESS_KEY=<from step 4>
R2_BUCKET_NAME=sadikov-kamal-uploads
R2_PUBLIC_URL=https://pub-XXXXXXXXXXXXXXXX.r2.dev
```

## 6. Verify

```bash
NODE_OPTIONS="--conditions=react-server" npx tsx scripts/r2-smoke.ts
```

A successful run uploads a 67-byte 1×1 PNG, fetches it back via the
public URL, and deletes it — all roundtrip in under a second. Output:

```
R2 config status: ready=true, missing=[]
pass: uploaded test/smoke/...png (67 bytes)
pass: fileExists=true after upload
pass: public URL returns 67 bytes
pass: deleteFile completed
pass: fileExists=false after delete
R2 smoke (live roundtrip): PASSED
```

## 7. Set as Worker secrets

For the deployed app, add the same five vars as Worker secrets:

```bash
npx wrangler secret put R2_ACCOUNT_ID   # repeat for each R2_* var
```

(or Worker → **Settings** → **Variables and Secrets**). `R2_PUBLIC_URL`
must also be a **build** variable in Workers Builds — `next.config.ts`
reads it at build time for `next/image` and the CSP `img-src`. Until the
secrets exist, the app's R2 helpers throw a clear "R2 storage is not
configured" error on first call (module load still succeeds — see
`src/lib/storage/r2.ts`'s lazy validation).

The app talks to R2 over its S3 API with `aws4fetch` (SigV4 over
`fetch`). Uploads accept only PNG, JPEG and GIF, detected from the file
bytes.

## 8. Enable browser-direct import uploads (CORS + lifecycle)

Problem-import ZIPs are larger than the 4 MB server-action body limit,
so the browser uploads them **straight to R2** via a presigned PUT. For that the bucket needs a CORS policy allowing cross-origin PUT;
without it the browser blocks the upload and the import fails with a
"Yuklab bo'lmadi — CORS xatosi" message.

This is a **bucket-level** change. The app's "Object Read & Write" token
can't make it, so use the dashboard (recommended) or an Admin token.

### Option A — Cloudflare dashboard (recommended, no admin token)

1. **CORS** — Bucket → **Settings** → **CORS Policy** → **Edit** → paste:

   ```json
   [
     {
       "AllowedOrigins": [
         "https://sadikov-kamal.uz",
         "https://www.sadikov-kamal.uz",
         "http://localhost:3000"
       ],
       "AllowedMethods": ["PUT"],
       "AllowedHeaders": ["content-type"],
       "MaxAgeSeconds": 3600
     }
   ]
   ```

2. **Lifecycle** — Bucket → **Settings** → **Object lifecycle rules** →
   **Add rule**: prefix `imports/`, action "Delete objects 1 day after
   upload". This reclaims ZIPs uploaded for preview but never imported
   (successful imports delete their own staging object).

   > ⚠️ **Invariant:** this rule deletes *everything* under `imports/` after
   > a day, so that prefix may hold ONLY throwaway ZIP staging objects.
   > Permanent assets must never live there. Imported problem images are
   > stored under `problems/imported/…` (not `imports/…`) precisely so the
   > lifecycle rule can't reap them — a past bug where it did made every
   > imported image disappear ~24h later.

### Option B — wrangler CLI (needs `npx wrangler login`)

```bash
npx wrangler r2 bucket cors set <bucket> --file scripts/r2-cors.json
npx wrangler r2 bucket lifecycle add <bucket> expire-import-staging imports/ --expire-days 1
```

Idempotent — re-run after adding a deploy domain to `scripts/r2-cors.json`.

## 9. Changing the public URL / migrating storage

Image references inside problem bodies are **host-independent**: `body_md`
stores `![alt](r2:problems/…/x.png)` — a relative storage key, not an
absolute URL (see `src/lib/storage/image-ref.ts`). The absolute URL is
reconstructed at render time from `R2_PUBLIC_URL`. The single-slot
`images.storage_key` is likewise a relative key.

So switching the public URL — attaching a custom domain
(`assets.example.com`), or moving the bucket/provider — is a **one-env-var
change**:

1. Point `R2_PUBLIC_URL` at the new base — both the Worker secret and the
   Workers Builds variable (`next.config.ts` derives `remotePatterns` and
   CSP `img-src` from it at build time).
2. Rebuild and redeploy. Every image resolves against the new base — no database
   rewrite needed.

Moving only the *app* (e.g. Workers → another host) while keeping the same
R2 bucket needs nothing beyond setting the same `R2_*` env vars on the new
host.

> Historical note: bodies imported before this scheme stored absolute
> URLs. Convert them once with
> `npx tsx scripts/migrate-image-refs-to-relative.ts` (dry-run first,
> then `--apply`). Idempotent and safe to skip if the DB is already clean.
