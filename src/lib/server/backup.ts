import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { gunzipSync } from 'node:zlib';

/**
 * Copies of the database: one taken before every migration, and the way to put one back. db.ts calls
 * these while it's opening the database, so nothing here may import it.
 */

const DAY = 24 * 60 * 60 * 1000;
/**
 * Copies hold everyone's data, and the privacy page promises that whatever's deleted is gone from every
 * backup within 30 days. A copy on this disk is also in Fly's snapshots of the disk, which last another
 * 14 days (scripts/snapshot-volume.sh sets that), so the two together have to stay under 30.
 */
const COPY_DAYS = 14;
/**
 * Copies kept of each kind. The good ones go by age alone: when something has gone wrong, the newest few
 * may all be copies of the damage, and an older one the only way back.
 */
const COPIES_KEPT = { pre: Infinity, replaced: Infinity, refused: 2 };
/** How long restore.db may wait for a restart. One forgotten there mustn't replace the database weeks later. */
const RESTORE_WAIT = 60 * 60 * 1000;

/** pre-v11-20261228T232050Z.db: made before migrating to v11. replaced-… and refused-… come from a restore. */
const COPY_NAME = /^(pre-v\d+|replaced|refused)-(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z\.db(\.gz)?$/;
const HALF_MADE = /^pre-v\d+-\w+\.db\.tmp/;
/** What SQLite keeps beside a copy that's been opened, or that was never folded in. Goes when its copy does. */
const COPY_EXTRA = /^((?:pre-v\d+|replaced|refused)-\w+\.db)-(?:wal|shm|journal)$/;

/** 20261228T232050Z */
export const stamp = (t: number) => new Date(t).toISOString().replace(/[-:]|\.\d+/g, '');
const schemaVersion = (db: DatabaseSync) => (db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version;

/** Open a database file by itself and make sure it's whole and ours. Throws if it isn't. */
function checkDatabase(file: string): number {
  const db = new DatabaseSync(file);
  try {
    const { integrity_check: result } = db.prepare('PRAGMA integrity_check').get() as { integrity_check: string };
    if (result !== 'ok') throw new Error(`${path.basename(file)} failed its integrity check: ${result}`);
    db.prepare('SELECT COUNT(*) FROM users').get();
    return schemaVersion(db);
  } finally {
    db.close();
  }
}

/**
 * Copy a live database to a new file, and check the copy. It only gets its real name once it's known to
 * be good, so a file with that name can be trusted. Can't run inside a transaction.
 */
export function copyDatabase(db: DatabaseSync, to: string): void {
  const half = `${to}.tmp`;
  fs.rmSync(half, { force: true });
  try {
    db.prepare('VACUUM INTO ?').run(half);
    if (checkDatabase(half) !== schemaVersion(db)) throw new Error('The copy has a different version from the original.');
    // SQLite doesn't wait for the copy to reach the disk, so do that before relying on it.
    const fd = fs.openSync(half, 'r+');
    try {
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(half, to);
  } catch (err) {
    fs.rmSync(half, { force: true });
    throw err;
  }
}

export interface SavedCopy {
  name: string;
  /** What it is: a migration's safety copy, or a database that a restore set aside or turned down. */
  kind: 'pre' | 'replaced' | 'refused';
  at: number;
  bytes: number;
}

/** The copies kept beside the database, newest first. */
export function listCopies(dir: string): SavedCopy[] {
  return fs
    .readdirSync(dir)
    .flatMap((name): SavedCopy[] => {
      const m = COPY_NAME.exec(name);
      if (!m) return [];
      const at = Date.UTC(+m[2], +m[3] - 1, +m[4], +m[5], +m[6], +m[7]);
      const kind = m[1].startsWith('pre') ? 'pre' : (m[1] as 'replaced' | 'refused');
      return [{ name, kind, at, bytes: fs.statSync(path.join(dir, name)).size }];
    })
    .sort((a, b) => b.at - a.at);
}

/** Delete copies past their 14 days, more than are kept of a kind, and any left half made. */
export function pruneCopies(dir: string, t = Date.now()): void {
  for (const name of fs.readdirSync(dir)) if (HALF_MADE.test(name)) fs.rmSync(path.join(dir, name), { force: true });
  const kept = { pre: 0, replaced: 0, refused: 0 };
  for (const { name, kind, at } of listCopies(dir)) {
    if (t - at < COPY_DAYS * DAY && kept[kind] < COPIES_KEPT[kind]) kept[kind] += 1;
    else fs.rmSync(path.join(dir, name), { force: true });
  }
  const left = new Set(fs.readdirSync(dir));
  for (const name of left) {
    const copy = COPY_EXTRA.exec(name)?.[1];
    if (copy && !left.has(copy)) fs.rmSync(path.join(dir, name), { force: true });
  }
}

/**
 * Rewrite the file without its empty space, where something deleted before secure_delete was switched on
 * (db.ts) could still be read. The checkpoint is what clears it from the file itself. Only a tidy-up, so
 * failing doesn't matter.
 */
export function tidy(db: DatabaseSync): void {
  try {
    const { freelist_count: empty } = db.prepare('PRAGMA freelist_count').get() as { freelist_count: number };
    if (empty) db.exec('VACUUM; PRAGMA wal_checkpoint(TRUNCATE)');
  } catch (err) {
    console.error('Couldn’t tidy the database file. Carrying on.', err);
  }
}

/**
 * Bring a database up to date, copying it first. A new database has nothing to lose, so it isn't copied.
 * Every waiting migration runs in one transaction: either they all work or the file is as it was. Throws
 * if the copy or a migration fails, without having changed anything, and without leaving a copy: a server
 * that keeps restarting would make one each time.
 */
export function migrate(db: DatabaseSync, file: string, migrations: string[], t = Date.now()): void {
  const current = schemaVersion(db);
  if (current >= migrations.length) return;
  const copy = path.join(path.dirname(file), `pre-v${migrations.length}-${stamp(t)}.db`);
  if (current > 0) copyDatabase(db, copy);
  db.exec('BEGIN IMMEDIATE');
  try {
    for (const step of migrations.slice(current)) db.exec(step);
    db.exec(`PRAGMA user_version = ${migrations.length}`);
    db.exec('COMMIT');
  } catch (err) {
    // A full disk makes SQLite roll back by itself, and a second go would hide the real error.
    if (db.isTransaction) db.exec('ROLLBACK');
    fs.rmSync(copy, { force: true });
    throw err;
  }
}

/**
 * Move a database out of the way, whole. A killed server leaves its newest writes in the -wal file, so
 * that's folded in first: the one file then holds everything, and can be put back by itself. The -wal as it
 * was stays beside it too, because SQLite quietly drops what it can't make sense of. It does no harm there.
 */
function setAside(file: string, as: string) {
  const wal = `${file}-wal`;
  if (fs.existsSync(wal)) {
    fs.copyFileSync(wal, `${as}-wal`);
    try {
      const db = new DatabaseSync(file);
      try {
        const { busy } = db.prepare('PRAGMA wal_checkpoint(TRUNCATE)').get() as { busy: number };
        if (busy) throw new Error('Something else has it open.');
      } finally {
        db.close();
      }
    } catch (err) {
      // Too damaged to open, which may be why it's being replaced.
      console.error(`Couldn’t fold ${path.basename(wal)} into its database, so it’s only kept beside it.`, err);
    }
  }
  if (fs.existsSync(file)) fs.renameSync(file, as);
  // Left behind, SQLite could apply these to whatever takes this one's place.
  for (const suffix of ['-wal', '-shm']) fs.rmSync(file + suffix, { force: true });
}

/**
 * Put a backup back: a file left beside the database as restore.db (or restore.db.gz, as /admin
 * downloads it) takes its place when the server next starts, within the hour. Call it before opening the
 * database. The old one is kept as replaced-….db. A file that isn't a whole database of ours, or has been
 * waiting too long, is set aside as refused-….db instead, and nothing else changes.
 */
export function restoreIfAsked(file: string, t = Date.now()): 'restored' | 'refused' | null {
  const dir = path.dirname(file);
  const incoming = path.join(dir, 'restore.db');
  const zipped = `${incoming}.gz`;
  if (!fs.existsSync(incoming) && !fs.existsSync(zipped)) return null;
  try {
    // When it arrived here, whatever date the file itself carries. With no database at all, a restore was cut
    // off halfway, and finishing it is right however late.
    const arrived = fs.statSync(fs.existsSync(zipped) ? zipped : incoming).ctimeMs;
    if (fs.existsSync(file) && t - arrived > RESTORE_WAIT) throw new Error('It has been here for over an hour. Put it here again if it’s still wanted.');
    if (fs.existsSync(zipped)) {
      fs.writeFileSync(incoming, gunzipSync(fs.readFileSync(zipped)));
      fs.rmSync(zipped);
    }
    checkDatabase(incoming);
  } catch (err) {
    console.error('restore.db was not used.', err);
    const refused = path.join(dir, `refused-${stamp(t)}.db`);
    if (fs.existsSync(zipped)) {
      fs.renameSync(zipped, `${refused}.gz`);
      fs.rmSync(incoming, { force: true });
    } else fs.renameSync(incoming, refused);
    return 'refused';
  }
  const replaced = path.join(dir, `replaced-${stamp(t)}.db`);
  setAside(file, replaced);
  fs.renameSync(incoming, file);
  console.log(`Restored the database from restore.db. The one it replaced is ${path.basename(replaced)}.`);
  return 'restored';
}
