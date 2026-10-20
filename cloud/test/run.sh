#!/usr/bin/env bash
# Starts the Worker locally on a fresh database and runs both test files.
set -e
cd "$(dirname "$0")/.."
pkill -f "[w]rangler dev" 2>/dev/null || true
pkill -f "[w]orkerd" 2>/dev/null || true
sleep 1
rm -rf .wrangler/state
printf 'ADMIN_KEY=test-admin-key\nKEY_SECRET=test-key-secret\nANTHROPIC_BASE=http://127.0.0.1:8799\nALLOW_LOCAL_LLM=1\n' > .dev.vars
npx wrangler d1 migrations apply triple-labs-board --local > /tmp/wmig.log 2>&1
(npx wrangler dev --local --port 8787 --local-upstream 127.0.0.1:8787 > /tmp/wdev.log 2>&1 &)
for i in $(seq 1 40); do curl -s localhost:8787/ >/dev/null 2>&1 && break; sleep 1; done
npx esbuild ../src/cloud-sync.ts --bundle --format=esm --platform=node --outfile=test/.engine.mjs --log-level=warning
which="${1:-all}"
if [ "$which" = "all" ] || [ "$which" = "sync" ]; then echo "== sync engine"; node test/sync.test.mjs; fi
if [ "$which" = "all" ] || [ "$which" = "api" ]; then
  if [ "$which" = "all" ]; then pkill -f "[w]rangler dev" || true; pkill -f "[w]orkerd" || true; sleep 1; rm -rf .wrangler/state; npx wrangler d1 migrations apply triple-labs-board --local > /tmp/wmig.log 2>&1; (npx wrangler dev --local --port 8787 --local-upstream 127.0.0.1:8787 > /tmp/wdev.log 2>&1 &); for i in $(seq 1 40); do curl -s localhost:8787/ >/dev/null 2>&1 && break; sleep 1; done; fi
  echo "== api"; node test/api.test.mjs
fi
