#!/usr/bin/env bash
# Run every smoke script in order and report pass/fail.
#
# Why we grep stdout instead of trusting exit code: on Windows + Node 24
# + tsx, libuv occasionally panics during socket cleanup AFTER the
# script's process.exit(0) — so the shell sees exit 127 even though the
# smoke itself completed cleanly. We treat "Smoke: PASSED" in stdout as
# the success signal.
#
# Two flag groups: scripts that import `server-only`-marked lib modules
# need `--conditions=react-server` so Node resolves the no-op stub
# instead of the throw-on-import default. Scripts that use
# `react-dom/server` MUST run without that flag — those two conditions
# are mutually exclusive.
#
# Safety: smokes write to the database, so DATABASE_URL must be set
# explicitly to a local 127.0.0.1 server (src/db/load-env.ts would
# otherwise fall back to .env.local, i.e. production). R2_* are exported
# empty: dotenv never overrides an already-set variable, so .env.local's
# real bucket can't leak in. The two scripts that need live R2
# (r2-smoke.ts, import-smoke.ts) run only with SMOKE_LIVE_R2=1.
#
# HTTP smokes hit $SMOKE_BASE_URL (default http://localhost:3001), a dev
# server you start yourself against the same DATABASE_URL.
set -uo pipefail

cd "$(dirname "$0")/.."

if ! [[ "${DATABASE_URL:-}" =~ ^postgres(ql)?://[^@/]+@127\.0\.0\.1:[0-9]+/ ]]; then
  echo "Refusing to run: set DATABASE_URL explicitly to a postgres://...@127.0.0.1:<port>/... URL." >&2
  exit 2
fi

LIVE_R2_ONLY=("r2-smoke.ts" "import-smoke.ts")
if [ "${SMOKE_LIVE_R2:-}" != "1" ]; then
  export R2_ACCOUNT_ID="" R2_ACCESS_KEY_ID="" R2_SECRET_ACCESS_KEY="" \
    R2_BUCKET_NAME="" R2_PUBLIC_URL=""
fi
SKIPPED=()

PLAIN=(
  "auth-smoke.ts"
  "auth-http-smoke.ts"
  "image-ref-smoke.ts"
  "markdown-smoke.ts"
  "wysiwyg-smoke.ts"
  "r2-smoke.ts"
  "taxonomy-pages-smoke.ts"
  "cron-smoke.ts"
  "telegram-smoke.ts"
  "check-answer-smoke.ts"
  "svg-sanitize-smoke.ts"
)

SERVER_ONLY=(
  "problems-smoke.ts"
  "problems-page-smoke.ts"
  "list-smoke.ts"
  "list-page-smoke.ts"
  "import-smoke.ts"
  "import-failure-smoke.ts"
  "taxonomy-smoke.ts"
  "taxonomy-delete-smoke.ts"
  "rate-limit-smoke.ts"
  "topics-xlsx-smoke.ts"
  "tests-xlsx-smoke.ts"
  "tests-xlsx-v3-smoke.ts"
  "taxonomy-xlsx-v3-smoke.ts"
  "import-v3-smoke.ts"
  "export-smoke.ts" # export (temporary) — see src/lib/export/config.ts
  "import-batches-smoke.ts"
  "import-chunked-smoke.ts"
  "import-v3-content-smoke.ts"
  "leaf-rule-smoke.ts"
  "tenant-isolation-smoke.ts"
  "solutions-smoke.ts"
  "tests-smoke.ts"
  "students-smoke.ts"
  "courses-smoke.ts"
  "course-doc-smoke.ts"
  "exams-smoke.ts"
  "course-import-smoke.ts"
  "student-app-smoke.ts"
  "grading-smoke.ts"
  "sales-smoke.ts"
  "admin-smoke.ts"
  "permissions-smoke.ts"
  "export-http-smoke.ts" # export (temporary)
  "print-smoke.ts"
  "print-omml-coverage.ts"
)

PASS=0
FAIL=0
FAILED_SCRIPTS=()

run() {
  local script=$1
  local opts=$2
  if [ "${SMOKE_LIVE_R2:-}" != "1" ] && [[ " ${LIVE_R2_ONLY[*]} " == *" $script "* ]]; then
    SKIPPED+=("$script")
    return
  fi
  echo ""
  echo "=========================================="
  echo "Running scripts/$script"
  echo "=========================================="
  local out
  out=$(NODE_OPTIONS="$opts" npx tsx "scripts/$script" 2>&1)
  echo "$out"
  # Success signal: PASSED appears AND FAILED does not.
  if echo "$out" | grep -q "PASSED" && ! echo "$out" | grep -q "FAILED"; then
    PASS=$((PASS + 1))
  else
    FAIL=$((FAIL + 1))
    FAILED_SCRIPTS+=("$script")
  fi
}

for s in "${PLAIN[@]}"; do
  run "$s" ""
done
for s in "${SERVER_ONLY[@]}"; do
  run "$s" "--conditions=react-server"
done

echo ""
echo "=========================================="
echo "Smoke suite: $PASS passed, $FAIL failed"
if [ "$FAIL" -gt 0 ]; then
  echo "Failed: ${FAILED_SCRIPTS[*]}"
fi
if [ "${#SKIPPED[@]}" -gt 0 ]; then
  echo "Skipped (need SMOKE_LIVE_R2=1): ${SKIPPED[*]}"
fi
echo "=========================================="
exit "$FAIL"
