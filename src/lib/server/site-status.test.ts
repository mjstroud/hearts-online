import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it, vi } from 'vitest';

// A throwaway database, set before the server modules open it.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hearts-test-'));
process.env.DATABASE_PATH = path.join(dir, 'test.db');
const { createSession, createUser, getSessionUser, getUser } = await import('./auth');
const { sql } = await import('./db');
const { createGame, createPlaytest } = await import('./games');
const { subscribe } = await import('./hub');
const { makeBackup, siteStatus } = await import('./site-status');
const { setAdmin } = await import('./admin');
const { normalizeSettings } = await import('../engine/rules');
const { GET } = await import('../../pages/api/admin/status');
const { POST } = await import('../../pages/api/admin/backup');

const bossId = (await createUser('boss', 'The Boss', 'boss-password'))!.id;
sql('UPDATE users SET is_admin = 1 WHERE id = ?').run(bossId);
const boss = getUser(bossId)!;
const guest = (await createUser('guest', 'Guest Person', 'guest-password'))!;

const askStatus = (user: unknown) => GET({ locals: { user } } as never) as Promise<Response>;
const sessionOf = (user: unknown) => getSessionUser(createSession((user as { id: number }).id).token)!.id;
const askBackup = (user: unknown, body: unknown, session: string | null = sessionOf(user)) => {
  const request = new Request('http://localhost/api/admin/backup', { method: 'POST', body: JSON.stringify(body) });
  return POST({ locals: { user, session }, request } as never) as Promise<Response>;
};
const tempCopies = () => fs.readdirSync(os.tmpdir()).filter((f) => f.startsWith('hearts-backup-'));

describe('right now', () => {
  it('counts each person once, however many tabs they have open', () => {
    expect(siteStatus()).toMatchObject({ people: 0, tables: 0, lastMoveAt: null, lastChatAt: null });
    const waiting = createGame(guest.id, 'Waiting', normalizeSettings({}));
    const playing = createPlaytest(boss.id, 'Playing', normalizeSettings({}), 4);
    // A game that ended a minute ago still means people are about.
    sql("UPDATE games SET updated_at = 1000 WHERE id = ?").run(waiting);
    sql("UPDATE games SET updated_at = 2000, status = 'finished' WHERE id = ?").run(playing);
    expect(siteStatus().lastMoveAt).toBe(2000);

    const send = () => {};
    const leave = [
      subscribe(waiting, { userId: guest.id, send }),
      subscribe(playing, { userId: boss.id, send }),
      subscribe(playing, { userId: boss.id, send }),
      subscribe(waiting, { userId: boss.id, send }),
    ];
    expect(siteStatus()).toMatchObject({ people: 2, tables: 2 });
    leave.forEach((go) => go());
    expect(siteStatus()).toMatchObject({ people: 0, tables: 0 });
  });

  it('is for site admins, and doesn’t say who is playing', async () => {
    for (const user of [null, guest]) expect((await askStatus(user)).status).toBe(404);
    const res = await askStatus(boss);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    const text = await res.text();
    for (const name of ['boss', 'Boss', 'guest', 'Guest', 'Waiting', 'Playing']) expect(text).not.toContain(name);
  });
});

describe('downloading a backup', () => {
  it('needs an admin and their password', async () => {
    expect((await askBackup(guest, { password: 'guest-password' })).status).toBe(404);
    expect((await askBackup(boss, null)).status).toBe(400);
    for (const body of [{}, { password: 12 }, { password: 'wrong' }]) expect((await askBackup(boss, body)).status).toBe(403);
    // The right password, but the sign-in ended while it was being checked.
    expect((await askBackup(boss, { password: 'boss-password' }, 'long gone')).status).toBe(404);
    expect(siteStatus().lastDownloadAt).toBeNull();
    // Or somebody took the role away in that moment.
    const second = (await createUser('second', 'Second', 'second-password'))!;
    sql('UPDATE users SET is_admin = 1 WHERE id = ?').run(second.id);
    const theirs = sessionOf(second);
    setAdmin(getSessionUser(createSession(boss.id, { proved: true }).token)!.id, second.id, false);
    expect((await makeBackup(theirs)).status).toBe(404);
    expect(sql("SELECT 1 FROM admin_actions WHERE action = 'backup'").all()).toEqual([]);
  });

  it('sends the whole database, checked and zipped, and leaves no copy behind', async () => {
    const before = tempCopies();
    const res = await askBackup(boss, { password: 'boss-password' });
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(res.headers.get('Content-Disposition')).toMatch(/^attachment; filename="shoot-the-sun-\d{8}T\d{6}Z\.db\.gz"$/);
    expect(tempCopies()).toEqual(before);

    const file = path.join(dir, 'opened.db');
    fs.writeFileSync(file, gunzipSync(Buffer.from(await res.arrayBuffer())));
    const copy = new DatabaseSync(file);
    const count = 'SELECT COUNT(*) AS n FROM users';
    expect(copy.prepare(count).get()).toEqual(sql(count).get());
    expect(copy.prepare('PRAGMA user_version').get()).toEqual(sql('PRAGMA user_version').get());
    copy.close();
    expect(siteStatus().lastDownloadAt).toBeGreaterThan(Date.now() - 60_000);
    // It's the most an admin can take, so it's in the record with everything else.
    expect(sql("SELECT admin_id, user_id FROM admin_actions WHERE action = 'backup'").all()).toEqual([{ admin_id: boss.id, user_id: null }]);
  });

  it('still works when nothing can be saved, which is when it’s needed most', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    sql("CREATE TRIGGER disk_full BEFORE INSERT ON admin_actions BEGIN SELECT RAISE(ABORT, 'disk is full'); END").run();
    try {
      const res = await makeBackup(sessionOf(boss));
      expect(res.status).toBe(200);
      expect(gunzipSync(Buffer.from(await res.arrayBuffer())).subarray(0, 15).toString()).toBe('SQLite format 3');
      expect(log).toHaveBeenCalledWith(expect.stringContaining(`Account ${boss.id} downloaded a backup`), expect.anything());
    } finally {
      sql('DROP TRIGGER disk_full').run();
      log.mockRestore();
    }
  });

  it('stops after too many wrong passwords', async () => {
    let status = 0;
    for (let i = 0; i < 11; i++) status = (await askBackup(boss, { password: 'wrong' })).status;
    expect(status).toBe(429);
    expect((await askBackup(boss, { password: 'boss-password' })).status).toBe(429);
  });
});

it('says how much email has gone, and nothing when there’s none to send', () => {
  vi.stubEnv('DEV', false);
  try {
    expect(siteStatus().email).toBeNull();
    Object.assign(process.env, { RESEND_API_KEY: 'x', EMAIL_FROM: 'x' });
    const add = sql("INSERT INTO email_log (at, kind, error) VALUES (?, ?, ?)");
    for (const [kind, error] of [['signin', null], ['add', null], ['notice', 'sending'], ['add', 'http_500'], ['add', 'unreachable']]) add.run(Date.now(), kind, error);
    expect(siteStatus().email).toEqual({ sent: 3, limit: 90, failed: 2 });
  } finally {
    delete process.env.RESEND_API_KEY;
    delete process.env.EMAIL_FROM;
    vi.unstubAllEnvs();
  }
});
