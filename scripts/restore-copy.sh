#!/usr/bin/env bash
# Put a copy of the database that's already on an app's disk back in place, then restart the app.
# Without a file name it only lists what's there. README → Backups explains when to use it.
#   scripts/restore-copy.sh hearts-table-dev pre-v11-20261228T232050Z.db
#
# If a migration did the damage, revert that release first: the code that's running migrates whatever it
# opens, so with the bad release still deployed it would do the same damage again.
set -euo pipefail
app=${1:?Which app?}
copy=${2:-}

fail() {
  echo "::error::$1"
  exit 1
}

if [ -n "$copy" ] && ! [[ $copy =~ ^(pre-v[0-9]+|replaced)-[0-9]{8}T[0-9]{6}Z\.db$ ]]; then
  fail "That isn't the name of a copy. They look like pre-v11-20261228T232050Z.db."
fi

machine=$(flyctl machine list --app "$app" --json | jq -r '.[0].id // empty')
[ -n "$machine" ] || fail "Found no machine for $app."

# `machine exec` succeeds even when the command it ran didn't, so go by the exit code it reports.
on_machine() {
  local result
  result=$(flyctl machine exec "$machine" "$1" --app "$app" --timeout 60 --json) || return 1
  jq -r '(.stdout // ""), (.stderr // "")' <<< "$result"
  [ "$(jq -r '.exit_code // 0' <<< "$result")" = 0 ]
}

# The newest file a restore leaves behind: replaced-… when the copy was used, refused-… when it wasn't.
newest() {
  grep -oE "$1-[0-9]{8}T[0-9]{6}Z\.db(\.gz)?$" <<< "$2" | sort | tail -n 1 || true
}

# The dev site sleeps when nobody's using it.
flyctl machine start "$machine" --app "$app" > /dev/null 2>&1 || true
flyctl machine wait "$machine" --app "$app" --state started > /dev/null 2>&1 || true

before=$(on_machine "ls -l /data") || fail "Couldn't look at $app's disk."
echo "On $app's disk:"
echo "$before"
[ -n "$copy" ] || exit 0
grep -q " $copy\$" <<< "$before" || fail "There's no $copy on $app's disk."

# The server swaps in restore.db as it starts (restoreIfAsked in src/lib/server/backup.ts), and keeps the
# database it replaces as replaced-….db. The copy itself stays where it is. If it isn't used, take it away
# again, so some later restart can't pick it up. An uploaded restore.db.gz would be used instead of it.
put_away() {
  on_machine "rm -f /data/restore.db /data/restore.db.gz" || echo "::warning::Couldn't remove restore.db. It's ignored once it's an hour old."
}
put_away
on_machine "cp /data/$copy /data/restore.db" || { put_away; fail "Couldn't copy $copy. Nothing has changed."; }
# Whatever this says, the disk is what shows whether the copy was used.
flyctl machine restart "$machine" --app "$app" --skip-health-checks ||
  echo "::warning::Fly says the restart failed. Checking what became of the copy anyway."

# The database opens on the first request, so ask for one, then see what became of the file.
for _ in $(seq 1 12); do
  if curl --silent --fail --max-time 10 "https://$app.fly.dev/healthz" > /dev/null && after=$(on_machine "ls -l /data"); then
    echo "$after"
    replaced=$(newest replaced "$after")
    if [ -n "$replaced" ] && [ "$replaced" != "$(newest replaced "$before")" ]; then
      echo "::notice::$app is running on $copy. The database it replaced is $replaced."
      exit 0
    fi
    put_away
    fail "The site is up, but it didn't use the copy, so it's still on the database it had. Its logs in the Fly dashboard say why."
  fi
  sleep 5
done
fail "$app hasn't answered since the restart, so the copy may or may not be in place. If it is, the database it replaced is the newest replaced-….db (run this without a file name to see). Check the logs in the Fly dashboard before trying again."
