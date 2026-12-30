import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync, type StatementSync } from 'node:sqlite';
import { migrate, pruneCopies, restoreIfAsked, tidy } from './backup';

/**
 * SQLite via Node's built-in driver. One file, no native builds.
 * Set DATABASE_PATH to put it on a persistent volume in production.
 */

const MIGRATIONS: string[] = [
  `
  CREATE TABLE users (
    id            INTEGER PRIMARY KEY,
    username      TEXT NOT NULL UNIQUE COLLATE NOCASE,
    display_name  TEXT NOT NULL,
    password_hash TEXT,
    is_bot        INTEGER NOT NULL DEFAULT 0,
    created_at    INTEGER NOT NULL
  );
  CREATE TABLE sessions (
    id         TEXT PRIMARY KEY,
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL
  );
  CREATE INDEX sessions_user ON sessions(user_id);
  CREATE TABLE games (
    id          TEXT PRIMARY KEY,
    name        TEXT NOT NULL,
    owner_id    INTEGER NOT NULL REFERENCES users(id),
    join_code   TEXT NOT NULL UNIQUE,
    status      TEXT NOT NULL DEFAULT 'lobby',
    settings    TEXT NOT NULL,
    state       TEXT,
    version     INTEGER NOT NULL DEFAULT 0,
    created_at  INTEGER NOT NULL,
    updated_at  INTEGER NOT NULL,
    started_at  INTEGER,
    finished_at INTEGER
  );
  CREATE TABLE game_players (
    game_id   TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
    user_id   INTEGER NOT NULL REFERENCES users(id),
    seat      INTEGER NOT NULL,
    joined_at INTEGER NOT NULL,
    PRIMARY KEY (game_id, user_id),
    UNIQUE (game_id, seat)
  );
  CREATE INDEX game_players_user ON game_players(user_id);
  CREATE TABLE hands (
    game_id      TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
    number       INTEGER NOT NULL,
    record       TEXT NOT NULL,
    completed_at INTEGER NOT NULL,
    PRIMARY KEY (game_id, number)
  );
  `,
  // v2: solo playtest tables and their dev-tool settings.
  `
  ALTER TABLE games ADD COLUMN mode TEXT NOT NULL DEFAULT 'normal';
  ALTER TABLE games ADD COLUMN dev TEXT;
  `,
  // v3: the computer players are the family cats.
  `
  UPDATE users SET display_name = CASE username
    WHEN 'bot-1' THEN 'Rosie' WHEN 'bot-2' THEN 'Raul' WHEN 'bot-3' THEN 'Pippi'
    WHEN 'bot-4' THEN 'Dash' WHEN 'bot-5' THEN 'Carlito' WHEN 'bot-6' THEN 'Serena'
    WHEN 'bot-7' THEN 'Cali' ELSE display_name END
  WHERE is_bot = 1;
  `,
  // v4: one-time password reset links, made by a site admin.
  `
  CREATE TABLE password_resets (
    id         TEXT PRIMARY KEY,
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
  );
  CREATE INDEX password_resets_user ON password_resets(user_id);
  `,
  // v5: create the cats up front (same names as CAT_NAMES in cats.ts) so nobody can sign up as bot-1…bot-7.
  `
  INSERT OR IGNORE INTO users (username, display_name, password_hash, is_bot, created_at) VALUES
    ('bot-1', 'Rosie', NULL, 1, CAST(strftime('%s', 'now') AS INTEGER) * 1000),
    ('bot-2', 'Raul', NULL, 1, CAST(strftime('%s', 'now') AS INTEGER) * 1000),
    ('bot-3', 'Pippi', NULL, 1, CAST(strftime('%s', 'now') AS INTEGER) * 1000),
    ('bot-4', 'Dash', NULL, 1, CAST(strftime('%s', 'now') AS INTEGER) * 1000),
    ('bot-5', 'Carlito', NULL, 1, CAST(strftime('%s', 'now') AS INTEGER) * 1000),
    ('bot-6', 'Serena', NULL, 1, CAST(strftime('%s', 'now') AS INTEGER) * 1000),
    ('bot-7', 'Cali', NULL, 1, CAST(strftime('%s', 'now') AS INTEGER) * 1000);
  `,
  // v6: profile photos. The image bytes live in their own table so "SELECT * FROM users" stays small.
  `
  CREATE TABLE avatars (
    id         TEXT PRIMARY KEY,
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    type       TEXT NOT NULL,
    data       BLOB NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX avatars_user ON avatars(user_id);
  ALTER TABLE users ADD COLUMN avatar_id TEXT;
  `,
  // v7: which version of the Terms and Privacy Policy each person agreed to, and when. Empty until they do.
  `
  ALTER TABLE users ADD COLUMN terms_version INTEGER;
  ALTER TABLE users ADD COLUMN terms_accepted_at INTEGER;
  `,
  // v8: players a host removed mid-game, so the hands they played stay theirs in the stats and trick reviews.
  `
  CREATE TABLE removed_players (
    game_id      TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
    user_id      INTEGER NOT NULL REFERENCES users(id),
    seat         INTEGER NOT NULL,
    through_hand INTEGER NOT NULL, -- the last finished hand they played (state.handsPlayed at removal)
    removed_at   INTEGER NOT NULL,
    PRIMARY KEY (game_id, user_id)
  );
  CREATE INDEX removed_players_user ON removed_players(user_id);
  `,
  // v9: table chat, kept 24 hours. Deleting a game deletes its chat. AUTOINCREMENT so an id is never used
  // twice, even after every message has aged out: devices remember the last id they read.
  `
  CREATE TABLE chat_messages (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    game_id    TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    body       TEXT NOT NULL,
    cid        TEXT, -- the sending tab's id for it, so a retry after a timeout isn't stored twice
    created_at INTEGER NOT NULL
  );
  CREATE INDEX chat_messages_game ON chat_messages(game_id, id);
  CREATE INDEX chat_messages_created ON chat_messages(created_at);
  CREATE UNIQUE INDEX chat_messages_cid ON chat_messages(game_id, user_id, cid) WHERE cid IS NOT NULL;
  `,
  // v10: a personal theme (src/lib/themes.ts), as JSON. NULL is Color Block, the default.
  `ALTER TABLE users ADD COLUMN theme TEXT;`,
  // v11: running the site. The admin role, switching an account off, deleting one (the row stays, because games
  // point at it), when a session last gave its password, and a record of what admins did. created_by is who made
  // a table, which limits.ts counts by: hosting can be handed on. Empty means whoever hosts it.
  `
  ALTER TABLE users ADD COLUMN is_admin INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE users ADD COLUMN disabled_at INTEGER;
  ALTER TABLE users ADD COLUMN deleted_at INTEGER;
  ALTER TABLE sessions ADD COLUMN auth_at INTEGER;
  ALTER TABLE games ADD COLUMN created_by INTEGER REFERENCES users(id);
  CREATE TABLE site_settings (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  CREATE TABLE admin_actions (
    id       INTEGER PRIMARY KEY,
    at       INTEGER NOT NULL,
    admin_id INTEGER NOT NULL REFERENCES users(id),
    action   TEXT NOT NULL,
    user_id  INTEGER REFERENCES users(id), -- the account it was done to, if any
    game_id  TEXT -- the game it was done to, if any. Not a reference: games get deleted.
  );
  CREATE INDEX admin_actions_at ON admin_actions(at);
  `,
  // v12: signing in with email (email.ts). An address is saved once its code has been typed; email_key is what
  // it's matched by. code_at is when a sign-in came from a code or a reset link. A code is kept as hashes, for the
  // 10 minutes it works. email_log is what was sent, for whom and when, never the address or the code.
  `
  ALTER TABLE users ADD COLUMN email TEXT;
  ALTER TABLE users ADD COLUMN email_key TEXT;
  ALTER TABLE users ADD COLUMN email_at INTEGER;
  CREATE UNIQUE INDEX users_email ON users(email_key) WHERE email_key IS NOT NULL;
  ALTER TABLE sessions ADD COLUMN code_at INTEGER;
  CREATE TABLE email_codes (
    id         TEXT PRIMARY KEY, -- sha256 of the token in the cookie of the browser that asked
    purpose    TEXT NOT NULL, -- signin, or add
    typed      TEXT NOT NULL, -- the address (or username) it was asked for with
    user_id    INTEGER REFERENCES users(id), -- NULL when that's nobody's, so nothing was sent
    code_hash  TEXT NOT NULL,
    tries      INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
  );
  CREATE INDEX email_codes_user ON email_codes(user_id);
  CREATE TABLE email_log (
    id      INTEGER PRIMARY KEY,
    at      INTEGER NOT NULL,
    kind    TEXT NOT NULL,
    user_id INTEGER REFERENCES users(id),
    error   TEXT -- NULL once it's been handed over
  );
  CREATE INDEX email_log_at ON email_log(at);
  `,
  // v13: games other than Hearts (src/lib/kinds.ts). `kind` is which game; `rules` its house rules and `play` its
  // saved game, as JSON. A game that isn't Hearts leaves `state` empty and its finished hands go in `rounds`, never
  // in `hands`: an older release then finds nothing it could deal as Hearts or count in anyone's Hearts stats.
  `
  ALTER TABLE games ADD COLUMN kind TEXT NOT NULL DEFAULT 'hearts';
  ALTER TABLE games ADD COLUMN rules TEXT;
  ALTER TABLE games ADD COLUMN play TEXT;
  CREATE TABLE rounds (
    game_id      TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
    number       INTEGER NOT NULL,
    record       TEXT NOT NULL,
    completed_at INTEGER NOT NULL,
    PRIMARY KEY (game_id, number)
  );
  `,
];

export const databaseFile = () => process.env.DATABASE_PATH || path.resolve('data', 'hearts.db');

function open(): DatabaseSync {
  const file = databaseFile();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  restoreIfAsked(file);
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000; PRAGMA synchronous = NORMAL;');
  // Wipe what's deleted instead of leaving it in the file's empty space, where every backup would copy it.
  db.exec('PRAGMA secure_delete = ON');
  return db;
}

// Keep a single connection across dev-server module reloads, but migrate on every load:
// a reload can bring new migrations, and an up-to-date database is a single PRAGMA read.
const g = globalThis as typeof globalThis & {
  __heartsDb?: DatabaseSync;
  __heartsStmts?: Map<string, StatementSync>;
  __heartsPrune?: ReturnType<typeof setInterval>;
};
function ready(): DatabaseSync {
  try {
    const starting = !g.__heartsDb;
    const db = (g.__heartsDb ??= open());
    migrate(db, databaseFile(), MIGRATIONS);
    if (starting) tidy(db);
    return db;
  } catch (err) {
    console.error('The database couldn’t be opened or brought up to date. Nothing in it was changed.', err);
    // Node remembers a module that failed to load, so staying up would mean answering 500 for good.
    // Stopping shows the deploy as failed, and the next start tries again.
    if (import.meta.env.PROD) process.exit(1);
    throw err;
  }
}
export const db: DatabaseSync = ready();
const statements: Map<string, StatementSync> = (g.__heartsStmts ??= new Map());

const DAY = 24 * 60 * 60 * 1000;
/**
 * What the privacy page says is deleted after a while goes on time, even if the server doesn't restart for
 * months and nobody does anything: old copies, what admins did over a year ago, what was emailed over 30 days
 * ago, and codes that have run out.
 */
function prune() {
  try {
    pruneCopies(path.dirname(databaseFile()));
  } catch (err) {
    console.error('Failed to delete old database copies', err);
  }
  try {
    sql('DELETE FROM admin_actions WHERE at < ?').run(Date.now() - 365 * DAY);
    sql('DELETE FROM email_log WHERE at < ?').run(Date.now() - 30 * DAY);
    sql('DELETE FROM email_codes WHERE expires_at < ?').run(Date.now());
    // Only after a rollback: a release from before v12 deletes an account without knowing about its address.
    sql('UPDATE users SET email = NULL, email_key = NULL, email_at = NULL WHERE deleted_at IS NOT NULL AND email IS NOT NULL').run();
  } catch (err) {
    console.error('Failed to delete old records', err);
  }
}
if (!g.__heartsPrune) {
  prune();
  g.__heartsPrune = setInterval(prune, DAY);
  g.__heartsPrune.unref();
}

/** Cached prepared statement. */
export function sql(text: string): StatementSync {
  let stmt = statements.get(text);
  if (!stmt) {
    stmt = db.prepare(text);
    statements.set(text, stmt);
  }
  return stmt;
}

/** Run `fn` inside a write transaction. Inside another one it joins that, and they succeed or fail together. */
export function transaction<T>(fn: () => T): T {
  if (db.isTransaction) return fn();
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    // A full disk makes SQLite roll back by itself, and a second go would hide the real error.
    if (db.isTransaction) db.exec('ROLLBACK');
    throw err;
  }
}

export const now = () => Date.now();
