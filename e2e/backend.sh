#!/usr/bin/env bash
# Starts a local anonymous Convex backend for the e2e tests.
# The backend calls the OpenRouter stub (e2e/stub), never the real service.
# Needs: E2E_STUB_PORT (default 4010). Writes the log to $E2E_LOGS (default e2e/.results).
set -euo pipefail

export CONVEX_AGENT_MODE=anonymous
STUB_PORT="${E2E_STUB_PORT:-4010}"
LOGS="${E2E_LOGS:-e2e/.results}"
mkdir -p "$LOGS"

npx convex dev --once --typecheck disable --codegen disable >"$LOGS/convex-init.log" 2>&1 || true
test -f .convex/local/default/config.json || { echo "::error title=No local Convex deployment::convex dev did not create the anonymous deployment."; cat "$LOGS/convex-init.log"; exit 1; }

npx convex env set OPENROUTER_API_KEY e2e-stub-key >/dev/null
npx convex env set OPENROUTER_BASE_URL "http://127.0.0.1:$STUB_PORT/api/v1" >/dev/null
npx convex env set ENVIRONMENT e2e >/dev/null
npx convex env set MALWARE_SCAN on >/dev/null
npx convex env set MALWARE_SCANNER_URL "http://127.0.0.1:$STUB_PORT" >/dev/null
npx convex env set MALWARE_SCANNER_API_KEY e2e-stub-scanner-key >/dev/null
npx convex env set AUTH_GITHUB_CLIENT_ID e2e-unused >/dev/null
npx convex env set AUTH_GITHUB_CLIENT_SECRET e2e-unused >/dev/null
npx convex env set SITE_URL "http://localhost:${E2E_PORT:-3107}" >/dev/null
npx convex env set EVAL_INGEST_TOKEN "${E2E_EVAL_TOKEN:-e2e-eval-ingest-token}" >/dev/null

nohup npx convex dev --typecheck disable --codegen disable >"$LOGS/convex.log" 2>&1 &
for _ in $(seq 1 120); do
  grep -q "functions ready" "$LOGS/convex.log" && exit 0
  sleep 1
done
echo "::error title=Convex is not ready::No 'functions ready' line after 120 seconds."
cat "$LOGS/convex.log"
exit 1
