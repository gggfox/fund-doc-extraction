#!/usr/bin/env bash
# Fails red when a value of the GitHub Environment is missing. A green run that deploys nothing hides a missing secret.
set -euo pipefail

: "${DEPLOY_ENV:?DEPLOY_ENV is required}"
[ "$#" -gt 0 ] || { echo "::error title=Preflight::Give the names of the required values."; exit 1; }
missing=()
for name in "$@"; do
  [ -n "${!name:-}" ] || missing+=("$name")
done
if [ "${#missing[@]}" -gt 0 ]; then
  echo "::error title=Preflight::The GitHub Environment $DEPLOY_ENV has no ${missing[*]}. Run scripts/owner-setup-promote.sh. Nothing was deployed."
  exit 1
fi

case "${CONVEX_DEPLOY_KEY:-}" in
  preview:* | dev:*)
    echo "::error title=Preflight::CONVEX_DEPLOY_KEY of $DEPLOY_ENV is a preview or dev key. Use the deploy key of the $DEPLOY_ENV deployment. Nothing was deployed."
    exit 1
    ;;
esac

if [ -n "${DOCLING_HEALTH_URL:-}" ] && ! [[ "$DOCLING_HEALTH_URL" =~ ^https://[^/]+/health$ ]]; then
  echo "::error title=Preflight::DOCLING_HEALTH_URL must look like https://<host>/health. Nothing was deployed."
  exit 1
fi
echo "Preflight passed for $DEPLOY_ENV."
