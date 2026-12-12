#!/usr/bin/env bash
# Points the Dokploy app at the image digest, then queues a deploy. The health gate waits for the result.
set -euo pipefail

: "${DOKPLOY_API_KEY:?}" "${DOKPLOY_APP_ID:?}" "${IMAGE:?}"
api="${DOKPLOY_API_URL:-https://dokploy.gggfox.com/api}"

if ! [[ "$IMAGE" =~ ^ghcr\.io/gggfox/fund-doc-extraction-docling@sha256:[0-9a-f]{64}$ ]]; then
  echo "::error title=Dokploy::The image must be ghcr.io/gggfox/fund-doc-extraction-docling@sha256:<64 hex>. Nothing was deployed."
  exit 1
fi

headers="$(umask 077 && mktemp "${RUNNER_TEMP:-/tmp}/dokploy.XXXXXX")"
trap 'rm -f "$headers"' EXIT
printf 'x-api-key: %s\n' "$DOKPLOY_API_KEY" >"$headers"

fail() {
  echo "::error title=Dokploy::$1 failed. The image is in GHCR, but the Dokploy app did not deploy it."
  exit 1
}

jq -nc --arg id "$DOKPLOY_APP_ID" --arg image "$IMAGE" '{applicationId: $id, dockerImage: $image}' |
  curl -fsS --max-time 30 --retry 3 -o /dev/null -H @"$headers" -H 'content-type: application/json' --data @- "$api/application.update" ||
  fail application.update

jq -nc --arg id "$DOKPLOY_APP_ID" '{applicationId: $id}' |
  curl -fsS --max-time 30 -o /dev/null -H @"$headers" -H 'content-type: application/json' --data @- "$api/application.deploy" ||
  fail application.deploy

echo "Dokploy queued a deploy of $IMAGE."
