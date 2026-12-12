#!/usr/bin/env bash
# Daily snapshot of task attachments (the `uploads` Docker volume).
# Snapshots use rsync --link-dest: a file that did not change since the last
# snapshot is a hard link, so it takes no extra disk space.
# Installed on the server by /etc/cron.d/sprinthub-uploads (see DEPLOYMENT.md).
set -euo pipefail

SRC=${SRC:-/var/lib/docker/volumes/sprinthub_uploads/_data/}
DEST=${DEST:-/root/backups/uploads}
KEEP=${KEEP:-14}               # daily snapshots to keep
MIN_FREE_KB=${MIN_FREE_KB:-2097152}  # skip when less than 2 GB is free

mkdir -p "$DEST"
free_kb=$(df --output=avail -k "$DEST" | tail -1)
if [ "$free_kb" -lt "$MIN_FREE_KB" ]; then
  echo "$(date -u +%FT%TZ) SKIPPED: only $((free_kb / 1024)) MB free on the backup disk" >&2
  exit 1
fi

today=$(date -u +%F)
latest=$(ls -1d "$DEST"/20* 2>/dev/null | tail -1 || true)
tmp="$DEST/.in-progress"
rm -rf "$tmp"
rsync -a --delete ${latest:+--link-dest="$latest"} "$SRC" "$tmp/"
# Swap in only after rsync succeeded, so a failed run never replaces a good snapshot.
rm -rf "${DEST:?}/$today"
mv "$tmp" "$DEST/$today"

# Keep the newest $KEEP snapshots.
ls -1d "$DEST"/20* | head -n -"$KEEP" | xargs -r rm -rf

echo "$(date -u +%FT%TZ) snapshot $today: $(find "$DEST/$today" -type f | wc -l) files, total for all snapshots $(du -sh "$DEST" | cut -f1)"
