#!/usr/bin/env bash
# Deploys the web app of one environment through the Dokploy API, then waits for the commit and /healthz.
set -euo pipefail

: "${DOKPLOY_API_KEY:?}" "${DOKPLOY_WEB_APP_ID:?}" "${DEPLOY_SHA:?}" "${WEB_HEALTH_URL:?}"
api="${DOKPLOY_API_URL:-https://dokploy.gggfox.com/api}"
timeout="${TIMEOUT_SECONDS:-900}"
interval="${INTERVAL_SECONDS:-15}"
docling_app_id="0-Mcn2T2X25jU52ByLVCE"

if [ "$DOKPLOY_WEB_APP_ID" = "$docling_app_id" ]; then
  echo "::error title=Dokploy::DOKPLOY_WEB_APP_ID is the shared Docling app. Only docling-image.yml deploys it (ADR 0004). Nothing was deployed."
  exit 1
fi
if ! [[ "$WEB_HEALTH_URL" =~ ^https://[^/]+/healthz$ ]]; then
  echo "::error title=Dokploy::WEB_HEALTH_URL must look like https://<host>/healthz. Nothing was deployed."
  exit 1
fi

headers="$(umask 077 && mktemp "${RUNNER_TEMP:-/tmp}/dokploy.XXXXXX")"
trap 'rm -f "$headers"' EXIT
printf 'x-api-key: %s\n' "$DOKPLOY_API_KEY" >"$headers"

deployments() {
  curl -fsS --max-time 30 --retry 3 -H @"$headers" --get --data-urlencode "applicationId=$DOKPLOY_WEB_APP_ID" "$api/deployment.all"
}

before="$(deployments | jq -c '[.[].deploymentId]')" || {
  echo "::error title=Dokploy::deployment.all failed. Check DOKPLOY_API_KEY and DOKPLOY_WEB_APP_ID. Nothing was deployed."
  exit 1
}

jq -nc --arg id "$DOKPLOY_WEB_APP_ID" '{applicationId: $id}' |
  curl -fsS --max-time 30 -o /dev/null -H @"$headers" -H 'content-type: application/json' --data @- "$api/application.deploy" || {
  echo "::error title=Dokploy::application.deploy failed. The branch moved, but the web app did not deploy."
  exit 1
}
echo "Dokploy queued a deploy of the web app for $DEPLOY_SHA."

deadline=$((SECONDS + timeout))
status="none"
while [ "$SECONDS" -lt "$deadline" ]; do
  status="$(deployments 2>/dev/null | jq -r --argjson before "$before" --arg sha "$DEPLOY_SHA" '
    [.[] | select((.deploymentId | IN($before[]) | not) and ((.description // "") | contains($sha)))]
    | (map(select(.status == "done")) | length) as $done
    | if $done > 0 then "done" elif any(.[]; .status == "error") then "error" else (.[0].status // "none") end' 2>/dev/null || echo "no answer")"
  case "$status" in
    done) break ;;
    error)
      echo "::error title=Dokploy::The deploy of $DEPLOY_SHA failed. Check Dokploy, Deployments and Logs."
      exit 1
      ;;
  esac
  echo "Waiting for the deploy of ${DEPLOY_SHA:0:7}: $status."
  sleep "$interval"
done
if [ "$status" != "done" ]; then
  echo "::error title=Dokploy::After ${timeout}s the deploy of $DEPLOY_SHA is '$status', not done."
  exit 1
fi

code="none"
while [ "$SECONDS" -lt "$deadline" ]; do
  code="$(curl -sS -o /dev/null -w '%{http_code}' --max-time 10 "$WEB_HEALTH_URL" 2>/dev/null || echo "no answer")"
  if [ "$code" = "200" ]; then
    echo "Health gate passed: $WEB_HEALTH_URL returns 200 after the deploy of $DEPLOY_SHA."
    exit 0
  fi
  echo "Waiting for $WEB_HEALTH_URL: $code."
  sleep "$interval"
done
echo "::error title=Health gate::After ${timeout}s $WEB_HEALTH_URL returns $code, not 200. Check the domain and its certificate in Dokploy."
exit 1
