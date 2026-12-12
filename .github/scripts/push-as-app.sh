#!/usr/bin/env bash
# Fast-forwards a release branch with the promoter App token. The ruleset rejects a push that is not a fast-forward.
set -euo pipefail

branch="${1:?usage: push-as-app.sh <staging|production> <sha>}"
sha="${2:?usage: push-as-app.sh <staging|production> <sha>}"
: "${PROMOTER_TOKEN:?PROMOTER_TOKEN is not set}"
case "$branch" in staging | production) ;; *) echo "::error::Unknown branch $branch." && exit 1 ;; esac

basic="$(printf 'x-access-token:%s' "$PROMOTER_TOKEN" | base64 | tr -d '\n')"
echo "::add-mask::$basic"
git -c "http.https://github.com/.extraheader=AUTHORIZATION: basic $basic" push origin "$sha:refs/heads/$branch"
