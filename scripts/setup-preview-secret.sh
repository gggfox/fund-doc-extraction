#!/usr/bin/env bash
# Owner script. Run it once on the owner Mac, from the repo root.
# It encrypts the Convex preview deploy key with SOPS and age.
# It never prints a secret. It prints only the length and a non-secret prefix.
set -euo pipefail

repo="gggfox/fund-doc-extraction"
workdir="$(mktemp -d)"
trap 'rm -rf "$workdir"' EXIT

for tool in sops age-keygen gh; do
  command -v "$tool" >/dev/null || { echo "Install $tool first." >&2; exit 1; }
done

owner_keys="${SOPS_AGE_KEY_FILE:-$HOME/.config/sops/age/keys.txt}"
[ -f "$owner_keys" ] || { echo "No owner age key at $owner_keys. Run: age-keygen -o $owner_keys" >&2; exit 1; }
owner_pub="$(age-keygen -y "$owner_keys" | head -n 1)"

read -r -s -p "Paste the Convex preview deploy key (hidden): " key
echo
case "$key" in
  preview:*) ;;
  *) echo "The key must start with preview:. Stop." >&2; exit 1 ;;
esac
echo "Key length: ${#key}. Prefix: ${key:0:8}"

age-keygen -o "$workdir/ci.txt" 2>/dev/null
ci_pub="$(age-keygen -y "$workdir/ci.txt" | head -n 1)"

cat > .sops.yaml <<YAML
# Public keys only. owner: the repo owner. ci: GitHub secret SOPS_AGE_KEY.
creation_rules:
  - path_regex: ^secrets/preview\.enc\.yaml\$
    age: "${owner_pub},${ci_pub}"
YAML

mkdir -p secrets
printf 'CONVEX_DEPLOY_KEY: "%s"\n' "$key" > "$workdir/plain.yaml"
sops -e --filename-override secrets/preview.enc.yaml "$workdir/plain.yaml" > secrets/preview.enc.yaml
unset key

grep -v '^#' "$workdir/ci.txt" | gh secret set SOPS_AGE_KEY -R "$repo"
echo "Done. Review, then commit: .sops.yaml secrets/preview.enc.yaml"
echo "Run: git add .sops.yaml secrets/preview.enc.yaml && git commit -m 'Add the encrypted Convex preview key' && git push"
