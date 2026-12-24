#!/usr/bin/env bash
#
# One command that proves the current working tree, locally: the same gates
# as CI, in the same order (cheapest first), against the production build.
#
#   npm run proof         everything
#   npm run proof:fast    static checks and Jest only (seconds, no build)
#
# Exits non-zero at the first gate that fails.
set -euo pipefail
cd "$(dirname "$0")/.."

fast=false
[ "${1:-}" = "--fast" ] && fast=true

# Exported variables win over .env files, both for dotenv and for Next.
# The gate uses its own database, so it never resets the one used by `dev`.
export MONGODB_URI="${MONGODB_URI:-mongodb://localhost:27017}"
export MONGODB_DB="banking_gate"

# Every test layer wipes and reseeds the collections. Local databases only: a
# production URI left in the shell must not reach the seed script.
if ! [[ "$MONGODB_URI" =~ ^mongodb://(localhost|127\.0\.0\.1)(:([0-9]+))?/?$ ]]; then
  echo "proof-gate: MONGODB_URI is not a local database, refusing to run." >&2
  exit 2
fi
mongo_port="${BASH_REMATCH[3]:-27017}"

port_open() { (exec 3<>"/dev/tcp/127.0.0.1/$1") 2>/dev/null; }

if ! port_open "$mongo_port"; then
  echo "proof-gate: no MongoDB on port $mongo_port. Run: docker compose up -d --wait" >&2
  exit 2
fi
# Without a replica set there are no transactions, and every transfer fails.
if ! node -e '
  const { MongoClient } = require("mongodb");
  new MongoClient(process.env.MONGODB_URI).db("admin").command({ hello: 1 })
    .then(({ setName }) => process.exit(setName ? 0 : 1));
'; then
  echo "proof-gate: this MongoDB is not a replica set. Run: docker compose up -d --wait" >&2
  exit 2
fi
if ! $fast && port_open 3000; then
  echo "proof-gate: port 3000 is in use. Stop that server first: the gate" >&2
  echo "must test a fresh production build, not whatever is running there." >&2
  exit 2
fi

if ! $fast; then
  # Checked up front: otherwise every E2E test fails one by one at the end.
  browsers=(chromium firefox webkit)
  while read -r dir; do
    if [ ! -d "$dir" ]; then
      echo "proof-gate: $(basename "$dir") is missing. Run: npx playwright install ${browsers[*]}" >&2
      exit 2
    fi
  done < <(npx --no-install playwright install --dry-run --only-shell "${browsers[@]}" |
    sed -n 's/^ *Install location: *//p')
fi

current=""
server_pid=""
server_log="$(mktemp)"

finish() {
  local status=$?
  if [ -n "$server_pid" ]; then kill "$server_pid" 2>/dev/null || true; fi
  if [ "$status" -ne 0 ] && [ -n "$current" ]; then
    echo
    echo "PROOF GATE: FAIL at \"$current\" (exit $status)"
    if [ -n "$server_pid" ]; then echo "Server log: $server_log"; fi
  else
    rm -f "$server_log"
  fi
}
trap finish EXIT

gate() {
  current="$1"
  shift
  local started=$SECONDS
  echo
  echo "=== $current"
  "$@"
  passed="${passed}  PASS  $current ($((SECONDS - started))s)"$'\n'
}
passed=""

start_server() {
  # Node directly rather than `npm run start`, so that killing the pid stops
  # the server itself and not just an npm wrapper around it.
  node node_modules/next/dist/bin/next start -p 3000 >"$server_log" 2>&1 &
  server_pid=$!
  for _ in $(seq 1 60); do
    kill -0 "$server_pid" 2>/dev/null || { cat "$server_log"; return 1; }
    port_open 3000 && return 0
    sleep 0.5
  done
  echo "server did not open port 3000 within 30s"
  return 1
}

gate "Lint" npm run -s lint
gate "Typecheck" npx --no-install tsc --noEmit
gate "Unit, integration and property tests (Jest)" npm test --silent -- --ci

if ! $fast; then
  gate "Production build" npm run -s build
  gate "Production server" start_server
  gate "API contract (Newman)" npm run -s test:api
  # Reuses the production server above. No CI flag, so no retries: a flaky
  # test fails here instead of being absorbed.
  gate "E2E (Playwright)" npm run -s test:e2e -- --forbid-only
fi

echo
if $fast; then
  echo "PROOF GATE: PASS (fast: build, API contract and E2E were NOT run)"
else
  echo "PROOF GATE: PASS"
fi
printf '%s' "$passed"
