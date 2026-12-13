#!/usr/bin/env bash
# Deploy the pushed origin/main to production. Run from the repo root on your machine.
# Needs an SSH host alias (see DEPLOYMENT.md "Deploy from local").
set -euo pipefail

HOST="${DEPLOY_HOST:-sprinthub-prod}"
DIR="${DEPLOY_DIR:-/opt/sprinthub}"
URL="${DEPLOY_URL:-https://sprinthub.salamsolusi.com}"

git fetch -q origin main
[ -z "$(git status --porcelain --untracked-files=no)" ] || { echo "Uncommitted changes; commit and push first." >&2; exit 1; }
SHA=$(git rev-parse HEAD)
[ "$SHA" = "$(git rev-parse origin/main)" ] || { echo "HEAD is not origin/main; push (or pull) first." >&2; exit 1; }

# Every feat/fix needs a release entry (and guide and test scenario updates, see CLAUDE.md).
if [ -z "${SKIP_RELEASE_CHECK:-}" ]; then
  LAST=$(git log -1 --format=%H -- frontend/src/content/releases.js)
  MISSING=$(git log --format='  %h %s' "$LAST..HEAD" | grep -E '^  [0-9a-f]+ (feat|fix)(\(|:|!)' || true)
  if [ -n "$MISSING" ]; then
    printf 'These changes have no release notes yet:\n%s\n' "$MISSING" >&2
    echo "Add a release entry to frontend/src/content/releases.js (and update guide.js and backend/test_scenarios.py), or set SKIP_RELEASE_CHECK=1." >&2
    exit 1
  fi
fi

echo "Deploying ${SHA:0:7} to $HOST:$DIR"
# The remote script arrives on stdin. The { } group makes bash read all of it
# before running anything, so a command that reads stdin cannot swallow the rest.
ssh "$HOST" "DIR='$DIR' SHA='$SHA' bash -s" <<'REMOTE'
{
set -euo pipefail
cd "$DIR"
mkdir -p ~/backups
DB=$(grep '^DB_NAME=' .env | cut -d= -f2)
OUT=~/backups/sprinthub-$(date +%F-%H%M)-$(git rev-parse --short HEAD).gz
docker compose exec -T mongo mongodump --quiet --archive --gzip --db "$DB" < /dev/null > "$OUT"
echo "Backup: $OUT ($(du -h "$OUT" | cut -f1))"
ls -1t ~/backups/sprinthub-*.gz | tail -n +11 | xargs -r rm --

git pull -q --ff-only origin main
[ "$(git rev-parse HEAD)" = "$SHA" ] || { echo "Server is at $(git rev-parse --short HEAD), expected ${SHA:0:7}" >&2; exit 1; }
docker compose build -q
docker compose up -d

for i in $(seq 60); do
  s=$(docker inspect -f '{{.State.Health.Status}}' "$(docker compose ps -q backend)")
  [ "$s" = healthy ] && break
  [ "$i" = 60 ] && { echo "backend not healthy: $s" >&2; docker compose logs --tail 30 backend >&2; exit 1; }
  sleep 5
done
echo "backend healthy"
}
REMOTE

DEPLOYED=$(ssh "$HOST" "git -C '$DIR' rev-parse HEAD")
[ "$DEPLOYED" = "$SHA" ] || { echo "Server is at ${DEPLOYED:0:7}, expected ${SHA:0:7}" >&2; exit 1; }
code=$(curl -s -o /dev/null -w '%{http_code}' "$URL/")
[ "$code" = 200 ] || { echo "$URL returned $code" >&2; exit 1; }
echo "Deployed ${SHA:0:7}; $URL returns 200"
