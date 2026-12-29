import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { gzipSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { listCopies, migrate, pruneCopies, restoreIfAsked, tidy } from './backup';

const DAY = 24 * 60 * 60 * 1000;
const T = Date.UTC(2026, 11, 28, 23, 20, 50);
const V1 = 'CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT)';
const V2 = 'ALTER TABLE users ADD COLUMN email TEXT';
const V3 = 'UPDATE users SET name = upper(name)';

let dir: string;
let file: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hearts-copies-test-'));
  file = path.join(dir, 'hearts.db');
});
afterEach(() => {
  vi.restoreAllMocks();
});

/** An open database at v1 with one person in it. */
function v1(name = 'Ann', at = file) {
  const db = new DatabaseSync(at);
  db.exec('PRAGMA journal_mode = WAL');
  migrate(db, at, [V1], T);
  db.prepare('INSERT INTO users (name) VALUES (?)').run(name);
  return db;
}
const version = (db: DatabaseSync) => (db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version;
const names = (db: DatabaseSync) => (db.prepare('SELECT name FROM users ORDER BY id').all() as { name: string }[]).map((r) => r.name);
function peek<R>(at: string, look: (db: DatabaseSync) => R): R {
  const db = new DatabaseSync(at);
  try {
    return look(db);
  } finally {
    db.close();
  }
}

describe('migrating', () => {
  it('doesn’t copy a new database, or one that’s up to date', () => {
    const db = v1();
    migrate(db, file, [V1], T);
    expect(version(db)).toBe(1);
    expect(listCopies(dir)).toEqual([]);
    db.close();
  });

  it('copies the database first, then runs everything that’s waiting', () => {
    const db = v1();
    migrate(db, file, [V1, V2, V3], T);
    expect(version(db)).toBe(3);
    expect(names(db)).toEqual(['ANN']);

    expect(listCopies(dir)).toEqual([{ name: 'pre-v3-20261228T232050Z.db', kind: 'pre', at: T, bytes: expect.any(Number) }]);
    // The copy is the database as it was, and opens on its own.
    peek(path.join(dir, 'pre-v3-20261228T232050Z.db'), (copy) => {
      expect(version(copy)).toBe(1);
      expect(names(copy)).toEqual(['Ann']);
    });
    db.close();
  });

  it('leaves the database as it was when any step fails, and works once it’s fixed', () => {
    const db = v1();
    expect(() => migrate(db, file, [V1, V2, 'NOT SQL'], T)).toThrow();
    expect(version(db)).toBe(1);
    expect(() => db.prepare('SELECT email FROM users')).toThrow(/no such column/);
    // Nothing changed, so there's nothing to keep a copy for.
    expect(listCopies(dir)).toEqual([]);

    migrate(db, file, [V1, V2, V3], T + 60_000);
    expect(version(db)).toBe(3);
    expect(listCopies(dir).map((c) => c.name)).toEqual(['pre-v3-20261228T232150Z.db']);
    db.close();
  });

  it('says what really went wrong when the disk fills up halfway', () => {
    const db = v1();
    const { page_count: pages } = db.prepare('PRAGMA page_count').get() as { page_count: number };
    db.exec(`PRAGMA max_page_count = ${pages}`);
    const big = "INSERT INTO users (name) VALUES (hex(zeroblob(50000)))";
    expect(() => migrate(db, file, [V1, big], T)).toThrow(/full/);
    expect(version(db)).toBe(1);
    expect(names(db)).toEqual(['Ann']);
    db.close();
  });

  it('clears what was deleted out of the file itself', () => {
    const db = v1();
    db.exec('PRAGMA secure_delete = OFF');
    db.prepare('INSERT INTO users (name) VALUES (?)').run('a deleted photo '.repeat(2000));
    db.exec('PRAGMA wal_checkpoint(TRUNCATE); DELETE FROM users WHERE id = 2; PRAGMA wal_checkpoint(TRUNCATE)');
    expect(fs.readFileSync(file, 'latin1')).toContain('a deleted photo');
    tidy(db);
    expect(fs.readFileSync(file, 'latin1')).not.toContain('a deleted photo');
    expect(names(db)).toEqual(['Ann']);
    db.close();
  });

  it('clears away a half-made copy from a start that was cut short', () => {
    const db = v1();
    fs.writeFileSync(path.join(dir, 'pre-v2-20261228T232050Z.db.tmp'), 'half');
    fs.writeFileSync(path.join(dir, 'pre-v2-20261201T000000Z.db.tmp'), 'half');
    migrate(db, file, [V1, V2], T);
    expect(version(db)).toBe(2);
    pruneCopies(dir, T); // as db.ts does once it's up
    expect(fs.readdirSync(dir).filter((f) => f.includes('.tmp'))).toEqual([]);
    db.close();
  });

  it('won’t migrate when the copy can’t be made', () => {
    const db = v1();
    // Something that can't be cleared away is sitting where the copy goes.
    fs.mkdirSync(path.join(dir, 'pre-v2-20261228T232050Z.db.tmp', 'stuck'), { recursive: true });
    expect(() => migrate(db, file, [V1, V2], T)).toThrow();
    expect(version(db)).toBe(1);
    db.close();
  });
});

describe('keeping copies', () => {
  it('keeps every good copy for 14 days, two refused ones, and touches nothing else', () => {
    const others = ['hearts.db', 'hearts.db-wal', 'last-backup.txt', 'pre-notes.db', 'restore.db'];
    const kept = [
      'pre-v10-20261220T000000Z.db',
      'pre-v11-20261228T000000Z.db',
      'pre-v9-20261219T000000Z.db',
      'refused-20261227T000000Z.db.gz',
      'refused-20261228T000000Z.db',
      'replaced-20261227T000000Z.db',
      'replaced-20261227T000001Z.db',
      'replaced-20261227T000002Z.db',
    ];
    const old = [
      'pre-v8-20261213T000000Z.db',
      'refused-20261226T000000Z.db',
      'replaced-20261101T000000Z.db',
      'replaced-20261101T000000Z.db-wal',
      'replaced-20261226T000000Z.db-wal', // its copy never got made
    ];
    for (const f of [...others, ...kept, ...old]) fs.writeFileSync(path.join(dir, f), 'x');
    pruneCopies(dir, T);
    expect(fs.readdirSync(dir).sort()).toEqual([...others, ...kept].sort());
    pruneCopies(dir, T + 15 * DAY);
    expect(fs.readdirSync(dir).sort()).toEqual(others.sort());
  });
});

describe('putting a backup back', () => {
  it('does nothing without a restore file', () => {
    v1().close();
    expect(restoreIfAsked(file, T)).toBeNull();
    expect(peek(file, names)).toEqual(['Ann']);
  });

  it('swaps it in, and keeps what was there, unsaved changes included', () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    v1('Backup', path.join(dir, 'restore.db')).close();
    // The live one as a killed server leaves it: its newest writes are still in the -wal file.
    const elsewhere = path.join(dir, 'elsewhere.db');
    const live = v1('Live', elsewhere);
    for (const suffix of ['', '-wal', '-shm']) fs.copyFileSync(elsewhere + suffix, file + suffix);
    live.close();
    expect(fs.statSync(`${file}-wal`).size).toBeGreaterThan(0);

    expect(restoreIfAsked(file, T)).toBe('restored');
    expect(fs.existsSync(`${file}-wal`)).toBe(false);
    expect(peek(file, names)).toEqual(['Backup']);
    // All in the one file, so putting that back by itself brings back everything.
    const alone = path.join(dir, 'alone.db');
    fs.copyFileSync(path.join(dir, 'replaced-20261228T232050Z.db'), alone);
    expect(peek(alone, names)).toEqual(['Live']);
    expect(peek(path.join(dir, 'replaced-20261228T232050Z.db'), names)).toEqual(['Live']);
    // Used up, so the next start leaves the database alone.
    expect(restoreIfAsked(file, T + 1000)).toBeNull();
  });

  it('replaces a database too damaged to open, and keeps what there is of it', () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const complain = vi.spyOn(console, 'error').mockImplementation(() => {});
    v1('Backup', path.join(dir, 'restore.db')).close();
    fs.writeFileSync(file, 'ruined '.repeat(1000));
    fs.writeFileSync(`${file}-wal`, 'ruined too');
    expect(restoreIfAsked(file, T)).toBe('restored');
    expect(complain).toHaveBeenCalled();
    expect(peek(file, names)).toEqual(['Backup']);
    const kept = path.join(dir, 'replaced-20261228T232050Z.db');
    expect(fs.readFileSync(kept, 'utf8')).toContain('ruined');
    expect(fs.readFileSync(`${kept}-wal`, 'utf8')).toBe('ruined too');
  });

  it('won’t use one that was left there and forgotten', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    v1('Live').close();
    v1('Old backup', path.join(dir, 'restore.db')).close();
    expect(restoreIfAsked(file, Date.now() + 61 * 60_000)).toBe('refused');
    expect(peek(file, names)).toEqual(['Live']);
    expect(listCopies(dir).map((c) => c.kind)).toEqual(['refused']);
  });

  it('finishes one that was cut off halfway, however late', () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    // The old database had already been moved out of the way.
    v1('Backup', path.join(dir, 'restore.db')).close();
    expect(restoreIfAsked(file, Date.now() + 5 * 60 * 60_000)).toBe('restored');
    expect(peek(file, names)).toEqual(['Backup']);
  });

  it('takes the zipped file that /admin downloads', () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const other = path.join(dir, 'other.db');
    v1('Zipped', other).close();
    fs.writeFileSync(path.join(dir, 'restore.db.gz'), gzipSync(fs.readFileSync(other)));
    v1('Live').close();
    expect(restoreIfAsked(file, T)).toBe('restored');
    expect(peek(file, names)).toEqual(['Zipped']);
    expect(fs.existsSync(path.join(dir, 'restore.db.gz'))).toBe(false);
  });

  it('turns down a file that isn’t a whole database of ours, and carries on', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    v1('Live').close();
    fs.writeFileSync(path.join(dir, 'restore.db'), 'just some text, long enough to be mistaken for something else'.repeat(20));
    expect(restoreIfAsked(file, T)).toBe('refused');
    // An upload that was cut short.
    fs.writeFileSync(path.join(dir, 'restore.db.gz'), gzipSync('some text that was zipped').subarray(0, 20));
    expect(restoreIfAsked(file, T + 1000)).toBe('refused');
    // Whole, but some other program's.
    const stranger = new DatabaseSync(path.join(dir, 'restore.db'));
    stranger.exec('CREATE TABLE recipes (id INTEGER)');
    stranger.close();
    expect(restoreIfAsked(file, T + 2000)).toBe('refused');

    expect(peek(file, names)).toEqual(['Live']);
    expect(listCopies(dir).map((c) => c.kind)).toEqual(['refused', 'refused', 'refused']);
    expect(restoreIfAsked(file, T + 3000)).toBeNull();
  });
});
