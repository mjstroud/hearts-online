#!/usr/bin/env bash
# Put a copy of the database that's already on an app's disk back in place, then restart the app.
# Without a file name it only lists what's there. README → Backups explains when to use it.
#   scripts/restore-copy.sh hearts-table-dev pre-v11-20261228T232050Z.db
set -euo pipefail
app=${1:?Which app?}
copy=${2:-}

if [ -n "$copy" ] && ! [[ $copy =~ ^(pre-v[0-9]+|replaced)-[0-9]{8}T[0-9]{6}Z\.db$ ]]; then
  echo "::error::That isn't the name of a copy. They look like pre-v11-20261228T232050Z.db."
  exit 1
fi

machine=$(flyctl machine list --app "$app" --json | jq -r '.[0].id // empty')
if [ -z "$machine" ]; then
  echo "::error::Found no machine for $app."
  exit 1
fi

# `machine exec` succeeds even when the command it ran didn't, so go by the exit code it reports.
on_machine() {
  local result
  result=$(flyctl machine exec "$machine" "$1" --app "$app" --timeout 60 --json)
  jq -r '(.stdout // ""), (.stderr // "")' <<< "$result"
  [ "$(jq -r '.exit_code // 0' <<< "$result")" = 0 ]
}

# The dev site sleeps when nobody's using it.
flyctl machine start "$machine" --app "$app" > /dev/null 2>&1 || true
flyctl machine wait "$machine" --app "$app" --state started > /dev/null 2>&1 || true

echo "On $app's disk:"
on_machine "ls -l /data"
[ -n "$copy" ] || exit 0

# The server swaps in restore.db as it starts (restoreIfAsked in src/lib/server/backup.ts), and keeps the
# database it replaces as replaced-….db. The copy itself stays where it is.
on_machine "cp /data/$copy /data/restore.db"
flyctl machine restart "$machine" --app "$app"

# The database opens on the first request, so ask for one, then see whether the file was used.
for _ in $(seq 1 12); do
  if curl --silent --fail --max-time 10 "https://$app.fly.dev/healthz" > /dev/null; then
    listing=$(on_machine "ls -l /data")
    echo "$listing"
    if grep -q ' restore\.db$' <<< "$listing"; then
      echo "::error::The site is up, but it didn't use the copy. Check its logs in the Fly dashboard."
      exit 1
    fi
    echo "::notice::$app is running on $copy. What it replaced is the newest replaced-….db."
    exit 0
  fi
  sleep 5
done
echo "::error::$app hasn't answered since the restart. Check its logs in the Fly dashboard."
exit 1
