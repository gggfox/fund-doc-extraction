#!/usr/bin/env bash
# Waits until the Docling service reports the expected commit and environment, and is ready.
set -euo pipefail

: "${DOCLING_HEALTH_URL:?}" "${EXPECTED_SHA:?}" "${EXPECTED_ENV:?}"
timeout="${TIMEOUT_SECONDS:-900}"
interval="${INTERVAL_SECONDS:-15}"
deadline=$((SECONDS + timeout))
last="no answer"

while [ "$SECONDS" -lt "$deadline" ]; do
  body="$(curl -fsS --max-time 10 "$DOCLING_HEALTH_URL" 2>/dev/null || true)"
  commit="$(jq -r '.commit // empty' <<<"$body" 2>/dev/null || true)"
  env="$(jq -r '.env // empty' <<<"$body" 2>/dev/null || true)"
  ready="$(jq -r '.ready // false' <<<"$body" 2>/dev/null || true)"
  if [ -n "$env" ] && [ "$env" != "$EXPECTED_ENV" ]; then
    echo "::error title=Health gate::$DOCLING_HEALTH_URL reports env '$env', not '$EXPECTED_ENV'. Check APP_ENV of the Dokploy app."
    exit 1
  fi
  if [ "$commit" = "$EXPECTED_SHA" ] && [ "$ready" = "true" ]; then
    echo "Health gate passed: $EXPECTED_ENV serves $EXPECTED_SHA."
    exit 0
  fi
  last="commit '${commit:-none}', ready '$ready'"
  echo "Waiting: $last."
  sleep "$interval"
done

echo "::error title=Health gate::After ${timeout}s $DOCLING_HEALTH_URL reports $last, not $EXPECTED_SHA. Check Dokploy, Deployments and Logs."
exit 1
