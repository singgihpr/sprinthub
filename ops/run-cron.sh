#!/usr/bin/env bash
# Call one of the app's cron endpoints: spawn-recurring, weekly-digest or due-reminders.
# Installed by /etc/cron.d/sprinthub-cron (see DEPLOYMENT.md).
# The secret is read from .env and sent on stdin, so it never shows in `ps`.
set -euo pipefail
job=${1:?usage: run-cron.sh spawn-recurring|weekly-digest|due-reminders}
cd "$(dirname "$0")/.."
secret=$(grep -m1 '^WEBHOOK_CRON_SECRET=' .env | cut -d= -f2- | tr -d '"'"'"'\r')
[ -n "$secret" ] || { echo "$(date -u +%FT%TZ) $job: WEBHOOK_CRON_SECRET is not set in .env" >&2; exit 1; }
# One run per job per WIB day: a retry the same day is a no-op on the server.
printf 'Authorization: Bearer %s\n' "$secret" | curl -sSf --max-time 30 -X POST \
  -H @- -H "X-Webhook-Id: $job-$(TZ=Asia/Jakarta date +%F)" \
  "http://127.0.0.1:8030/api/cron/$job"
echo " $(date -u +%FT%TZ) $job"
