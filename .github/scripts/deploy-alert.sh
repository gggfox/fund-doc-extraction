#!/usr/bin/env bash
# Opens, or comments on, one deploy-failure issue for each environment.
set -euo pipefail

: "${ENV_NAME:?}" "${COMMIT_SHA:?}" "${RUN_URL:?}"
title="Deploy failed: $ENV_NAME"
serving="unknown"
if [ -n "${DOCLING_HEALTH_URL:-}" ]; then
  serving="$(curl -fsS --max-time 10 "$DOCLING_HEALTH_URL" 2>/dev/null | jq -r '.commit // "no commit"' 2>/dev/null || echo "no answer")"
fi
result="The branch $ENV_NAME did not move."
[ "$ENV_NAME" = docling ] && result="The shared Docling service may still serve the previous image."
body="$(printf 'A deploy run for **%s** failed or timed out. %s\n\n- Run: %s\n- Commit: %s\n- Docling serves: %s\n\nClose this issue when %s serves the expected commit.' \
  "$ENV_NAME" "$result" "$RUN_URL" "$COMMIT_SHA" "$serving" "$ENV_NAME")"

gh label create deploy-failure --color B60205 --description "A promote run failed" 2>/dev/null || true
number="$(gh issue list --label deploy-failure --state open --limit 20 --json number,title \
  --jq "map(select(.title == \"$title\")) | .[0].number // empty")"
if [ -n "$number" ]; then
  gh issue comment "$number" --body "$body"
else
  gh api "repos/$GITHUB_REPOSITORY/issues" --method POST -f title="$title" -f type=Bug \
    -f 'labels[]=deploy-failure' -f body="$body" --silent
fi
