#!/usr/bin/env bash
# Snapshot an app's volume, and wait until Fly says the snapshot is really there. CI runs this before a
# deploy: `snapshots create` only asks for one, so deploying straight after could migrate the database first.
#   scripts/snapshot-volume.sh hearts-table-dev
set -euo pipefail
app=${1:?Which app?}

# Every snapshot of this volume, daily ones included, is kept this many days. src/lib/server/backup.ts
# keeps copies on the disk for 14 more, and the privacy page says 30 at most for both together.
KEEP_DAYS=14
WAIT_SECONDS=300

# The one the machine is using: restoring from a snapshot leaves an old volume behind.
volume=$(flyctl volumes list --app "$app" --json | jq -r '[.[] | select((.attached_machine_id // "") != "")][0].id // empty')
if [ -z "$volume" ]; then
  echo "Found no volume in use for $app."
  exit 1
fi
flyctl volumes update "$volume" --app "$app" --snapshot-retention "$KEEP_DAYS" > /dev/null

finished() {
  flyctl volumes snapshots list "$volume" --app "$app" --json | jq -r '.[] | select(.status == "created") | .id' | sort
}

before=$(finished)
flyctl volumes snapshots create "$volume" --app "$app"
for ((waited = 0; waited < WAIT_SECONDS; waited += 10)); do
  sleep 10
  new=$(comm -13 <(echo "$before") <(finished) | head -n 1)
  if [ -n "$new" ]; then
    echo "::notice::Snapshot $new of $app is ready."
    exit 0
  fi
done
echo "The snapshot of $app wasn't ready after $WAIT_SECONDS seconds."
exit 1
