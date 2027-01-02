#!/usr/bin/env bash
# Commit generated data on top of the latest main. Usage: scripts/publish.sh "message" path [path ...]
# The run may have started from an older commit, so nothing is rebased: generated files are laid over the newest
# main, and data/ean.json (written by both workflows) is merged key by key. Retries if main moves meanwhile.
set -euo pipefail
msg=$1; shift
git config user.name "github-actions[bot]"
git config user.email "41898283+github-actions[bot]@users.noreply.github.com"
keep=$(mktemp -d)
tar cf "$keep/out.tar" "$@"
for try in 1 2 3 4 5; do
  git fetch -q origin main
  git reset -q --hard origin/main
  cp data/ean.json "$keep/ean-main.json" 2>/dev/null || echo '{}' > "$keep/ean-main.json"
  tar xf "$keep/out.tar"
  python3 - "$keep/ean-main.json" data/ean.json <<'PY'
import json, sys
base, mine = (json.load(open(p)) for p in sys.argv[1:3])
for store, ids in mine.items():
    base.setdefault(store, {}).update(ids)
json.dump(base, open(sys.argv[2], "w"), separators=(",", ":"))
PY
  git add -- "$@" data/ean.json
  if git diff --cached --quiet; then echo "nothing to publish"; exit 0; fi
  git commit -q -m "$msg"
  if git push -q origin HEAD:main; then git log --oneline -1; exit 0; fi
  sleep $((try * 5))
done
echo "could not publish"; exit 1
