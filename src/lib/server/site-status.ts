import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { createGzip } from 'node:zlib';
import { record } from './admin';
import { getUser, isAdmin, sessionLive, signupsPaused } from './auth';
import { copyDatabase, listCopies, stamp } from './backup';
import { databaseFile, db, now, sql } from './db';
import { whoIsHere } from './hub';
import { MAIL_A_DAY, type MailKind, emailOn, mailToday } from './mail';

/** For site admins: how the site is doing right now, and a copy of the whole database to keep. */

// Tests run without the build's defines.
const BUILD_ID = typeof __BUILD_ID__ === 'string' ? __BUILD_ID__ : 'dev';

/** When a backup was last downloaded, kept in a file beside the database. */
const downloadMark = () => path.join(path.dirname(databaseFile()), 'last-backup.txt');

export interface SiteStatus {
  /** People with a game open, and the tables they're at. */
  people: number;
  tables: number;
  /**
   * The newest change to any game (a move, someone sitting down, the end of one) and the newest chat
   * message. Null when there isn't one.
   */
  lastMoveAt: number | null;
  lastChatAt: number | null;
  build: { id: string; at: number | null };
  database: { version: number; bytes: number };
  /** The newest copy taken before a migration that's still on the server's disk. */
  lastCopyAt: number | null;
  lastDownloadAt: number | null;
  /** New accounts are paused (admin.ts). */
  signupsPaused: boolean;
  /** Email handed over in the last 24 hours and the most there can be, or null when the site can't send any. `failed`: tried and refused. */
  email: { sent: number; limit: number; failed: number } | null;
}

const kinds = Object.keys(MAIL_A_DAY) as MailKind[];
export function siteStatus(): SiteStatus {
  const file = databaseFile();
  const size = (f: string) => fs.statSync(f, { throwIfNoEntry: false })?.size ?? 0;
  let downloaded = NaN;
  try {
    downloaded = Date.parse(fs.readFileSync(downloadMark(), 'utf8').trim());
  } catch {
    // Never downloaded.
  }
  // astro.config.mjs makes the id from the build time.
  const builtAt = BUILD_ID === 'dev' ? NaN : parseInt(BUILD_ID, 36);
  return {
    ...whoIsHere(),
    lastMoveAt: (sql('SELECT MAX(updated_at) AS t FROM games').get() as { t: number | null }).t,
    lastChatAt: (sql('SELECT MAX(created_at) AS t FROM chat_messages').get() as { t: number | null }).t,
    build: { id: BUILD_ID, at: builtAt || null },
    database: {
      version: (sql('PRAGMA user_version').get() as { user_version: number }).user_version,
      bytes: size(file) + size(`${file}-wal`),
    },
    lastCopyAt: listCopies(path.dirname(file)).find((c) => c.kind === 'pre')?.at ?? null,
    lastDownloadAt: downloaded || null,
    signupsPaused: signupsPaused(),
    email: emailOn()
      ? {
          sent: kinds.reduce((n, kind) => n + mailToday(kind), 0),
          limit: kinds.reduce((n, kind) => n + MAIL_A_DAY[kind], 0),
          failed: (sql("SELECT COUNT(*) AS n FROM email_log WHERE at > ? AND error IS NOT NULL AND error != 'sending'").get(now() - 24 * 60 * 60 * 1000) as { n: number }).n,
        }
      : null,
  };
}

/**
 * A checked, zipped copy of the whole database. It holds every account, password hash, photo and hand,
 * so only hand it to an admin who has just given their password again (confirmPassword in auth.ts). Their
 * sign-in is checked once more here, because it may have ended while the password was being checked.
 */
export async function makeBackup(session: string | null): Promise<Response> {
  const who = sessionLive(session ?? '') ? (sql('SELECT user_id FROM sessions WHERE id = ?').get(session) as { user_id: number }).user_id : 0;
  if (!isAdmin(getUser(who))) return new Response('Not found.', { status: 404 });
  const t = now();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hearts-backup-'));
  try {
    const copy = path.join(dir, 'backup.db');
    copyDatabase(db, copy);
    // A full disk can't save anything, and that's when a backup matters most. So the log has to do.
    const noted = (write: () => void) => {
      try {
        write();
      } catch (err) {
        console.error(`Account ${who} downloaded a backup, and it couldn’t be written down`, err);
      }
    };
    noted(() => record(who, 'backup'));
    // By way of the disk, so the whole database is never in memory at once.
    const zipped = `${copy}.gz`;
    await pipeline(fs.createReadStream(copy), createGzip(), fs.createWriteStream(zipped));
    const body = fs.readFileSync(zipped);
    noted(() => fs.writeFileSync(downloadMark(), new Date(t).toISOString()));
    return new Response(new Uint8Array(body), {
      headers: {
        'Content-Type': 'application/gzip',
        'Content-Disposition': `attachment; filename="shoot-the-sun-${stamp(t)}.db.gz"`,
        'Cache-Control': 'no-store',
      },
    });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
