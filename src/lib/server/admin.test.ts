import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// A throwaway database, set before the server modules open it.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hearts-admin-test-'));
process.env.DATABASE_PATH = path.join(dir, 'test.db');
const { db, sql } = await import('./db');
const auth = await import('./auth');
const admin = await import('./admin');
const games = await import('./games');
const hub = await import('./hub');
const { saveAvatar } = await import('./avatars');
const { sendChat } = await import('./chat');
const { userOverview } = await import('./stats');
const { clearAttempts } = await import('./rate-limit');
const { normalizeSettings } = await import('../engine/rules');
const { startHand } = await import('../engine/hand');
const { TERMS_VERSION } = await import('../terms');

const { createPasswordReset, createSession, createUser, ensureAdmin, findPasswordReset, getSessionUser, getUser, proveSession, redeemPasswordReset, signIn } = auth;

const PW = 'long-enough-pw';
const MINUTE = 60_000;
const rules = normalizeSettings({});

let made = 0;
/** A fresh account. Usernames are unique; the display name is whatever the test wants. */
async function person(name = 'Person') {
  const user = await createUser(`person${++made}`, name, PW, TERMS_VERSION);
  return user!;
}
/** A sign-in for someone, by its stored id. `proved`: they've just given their password. */
const signedIn = (userId: number, proved = true) => getSessionUser(createSession(userId, { proved }).token)!.id;
/** An admin with a sign-in that can change things. */
async function boss() {
  const user = await person('Boss');
  sql('UPDATE users SET is_admin = 1 WHERE id = ?').run(user.id);
  return { ...user, session: signedIn(user.id) };
}
const admins = () => (sql('SELECT COUNT(*) AS n FROM users WHERE is_admin = 1').get() as { n: number }).n;
const row = (id: number) => sql('SELECT * FROM users WHERE id = ?').get(id) as Record<string, unknown>;
const records = () => (sql('SELECT COUNT(*) AS n FROM admin_actions').get() as { n: number }).n;
/** What a refused change says. Fails the test if it wasn't refused. */
function refusal(run: () => unknown): { status: number; message: string; needsPassword: boolean } {
  try {
    run();
  } catch (err) {
    if (err instanceof admin.AdminError) return { status: err.status, message: err.message, needsPassword: err.needsPassword };
    if (err instanceof games.GameError) return { status: err.status, message: err.message, needsPassword: false };
    throw err;
  }
  throw new Error('That was allowed.');
}
/** Four people in a started game, hosted by the first. */
async function table() {
  const users = [await person('Ann'), await person('Bob'), await person('Cat'), await person('Dee')];
  const id = games.createGame(users[0].id, 'Season', rules);
  for (const u of users.slice(1)) games.joinGame(id, u.id);
  games.performAction(id, users[0].id, { type: 'start' });
  return { id, users };
}
/** Everything that must never change when an account or a host does. */
const gameData = (id: string) => ({
  game: sql('SELECT name, status, mode, settings, state, join_code, created_at, updated_at, started_at, finished_at FROM games WHERE id = ?').get(id),
  seats: sql('SELECT * FROM game_players WHERE game_id = ? ORDER BY seat').all(id),
  hands: sql('SELECT * FROM hands WHERE game_id = ? ORDER BY number').all(id),
  removed: sql('SELECT * FROM removed_players WHERE game_id = ?').all(id),
});

/** Every change an admin can make, aimed at one account. */
const changes = (session: string | null, id: number, gameId: string, hostId: number): [string, () => unknown][] => [
  ['resetLink', () => admin.makeResetLink(session, id)],
  ['rename', () => admin.rename(session, id, 'Hacked')],
  ['removePhoto', () => admin.removePhoto(session, id)],
  ['removeEmail', () => admin.removeEmail(session, id)],
  ['signOut', () => admin.signOutEverywhere(session, id)],
  ['disable', () => admin.disable(session, id)],
  ['enable', () => admin.enable(session, id)],
  ['giveAdmin', () => admin.setAdmin(session, id, true)],
  ['takeAdmin', () => admin.setAdmin(session, id, false)],
  ['delete', () => admin.deleteAccount(session, id, String(row(id).username))],
  ['makeHost', () => admin.makeHostAsAdmin(session, gameId, hostId)],
  ['pauseSignups', () => admin.pauseSignups(session, true)],
  ['openSignups', () => admin.pauseSignups(session, false)],
  ['catPhoto', () => admin.setCatPhoto(session, 'bot-1', tinyJpeg())],
  ['catPhoto', () => admin.setCatPhoto(session, 'bot-1', null)],
];

describe('who can change anything', () => {
  it('refuses everyone but an admin, with the answer an unknown address gets, and changes nothing', async () => {
    const { id, users } = await table();
    const [victim, nobody] = [users[1], await person()];
    const host = signedIn(users[0].id);
    const before = JSON.stringify([row(victim.id), gameData(id), records(), admins()]);
    // Nobody, a made-up sign-in, an ordinary account, the host of the very game, and the person themselves.
    for (const session of [null, '', 'made-up', signedIn(nobody.id), host, signedIn(victim.id)]) {
      for (const [name, run] of changes(session, victim.id, id, victim.id)) {
        expect(refusal(run), `${name} as ${session}`).toEqual({ status: 404, message: 'Not found.', needsPassword: false });
      }
    }
    sql('DELETE FROM sessions WHERE user_id = ?').run(victim.id);
    expect(JSON.stringify([row(victim.id), gameData(id), records(), admins()])).toBe(before);
  });

  it('needs an admin’s password in the last 10 minutes, from that same sign-in', async () => {
    const { id, users } = await table();
    const a = await boss();
    const elsewhere = signedIn(a.id, false); // the phone somebody else is holding
    const before = JSON.stringify([row(users[1].id), gameData(id), records()]);
    for (const [name, run] of changes(elsewhere, users[1].id, id, users[1].id)) {
      expect(refusal(run), name).toMatchObject({ status: 403, needsPassword: true });
    }
    expect(JSON.stringify([row(users[1].id), gameData(id), records()])).toBe(before);
    // The other device's proof doesn't help this one, and this one's own does.
    expect(admin.rename(a.session, users[1].id, 'Fine')).toBe('Fine');
    expect(await proveSession(elsewhere, a.id, 'wrong')).toMatch(/isn’t right/);
    expect(refusal(() => admin.rename(elsewhere, users[1].id, 'No')).needsPassword).toBe(true);
    expect(await proveSession(elsewhere, a.id, PW)).toBeNull();
    expect(admin.rename(elsewhere, users[1].id, 'Yes')).toBe('Yes');
    // Locking it again ends it early.
    auth.unproveSession(elsewhere);
    expect(refusal(() => admin.rename(elsewhere, users[1].id, 'No')).needsPassword).toBe(true);
  });

  it('forgets the password after 10 minutes, and never trusts a time in the future', async () => {
    const a = await boss();
    const p = await person();
    vi.useFakeTimers({ now: Date.now() });
    try {
      sql('UPDATE sessions SET auth_at = ? WHERE id = ?').run(Date.now(), a.session);
      vi.advanceTimersByTime(10 * MINUTE - 1);
      expect(admin.rename(a.session, p.id, 'In time')).toBe('In time');
      vi.advanceTimersByTime(1);
      expect(refusal(() => admin.rename(a.session, p.id, 'Late')).needsPassword).toBe(true);
      sql('UPDATE sessions SET auth_at = ? WHERE id = ?').run(Date.now() + 60 * MINUTE, a.session);
      expect(refusal(() => admin.rename(a.session, p.id, 'Early')).needsPassword).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('unlocks only the device the password was typed on', async () => {
    const a = await boss();
    const [desk, phone] = [signedIn(a.id, false), signedIn(a.id, false)];
    expect(await proveSession(desk, a.id, PW)).toBeNull();
    expect(auth.provenUntil(desk)).toBeGreaterThan(Date.now());
    expect(auth.provenUntil(phone)).toBeNull();
  });

  it('keeps when a password was typed for admins only, as the privacy page says', async () => {
    const [a, p] = [await boss(), await person()];
    const authAt = (id: number) => (sql('SELECT auth_at FROM sessions WHERE id = ?').get(signedIn(id)) as { auth_at: number | null }).auth_at;
    expect(authAt(a.id)).toBeGreaterThan(0);
    expect(authAt(p.id)).toBeNull();
    // So someone given the role moments after signing in still has to type it, as an admin.
    const session = signedIn(p.id);
    admin.setAdmin(a.session, p.id, true);
    expect(refusal(() => admin.rename(session, a.id, 'Hi')).needsPassword).toBe(true);
  });

  it('stops password guessing after 10 tries, even with the right one', async () => {
    const a = await boss();
    const session = signedIn(a.id, false);
    for (let i = 0; i < 10; i++) expect(await proveSession(session, a.id, `guess ${i}`)).toMatch(/isn’t right/);
    expect(await proveSession(session, a.id, PW)).toMatch(/Too many/);
    expect(auth.provenUntil(session)).toBeNull();
    clearAttempts(`password:user:${a.id}`);
    // Somebody else's password, or somebody else's sign-in, is no use either.
    const other = await person();
    expect(await proveSession(session, other.id, PW)).toMatch(/signed out/);
    expect(auth.provenUntil(session)).toBeNull();
  });

  it('counts nothing but the role: not a name in ADMIN_USERNAMES, and not what someone sends', async () => {
    const p = await person();
    process.env.ADMIN_USERNAMES = p.username;
    try {
      expect(ensureAdmin()).toBe(false); // somebody already runs this site
      expect(refusal(() => admin.rename(signedIn(p.id), p.id, 'Me')).status).toBe(404);
      process.env.RESEND_API_KEY = 'x'; // and nobody to send as, so this site can't send email
      const res = await auth.signUp(
        { username: 'sneaky', displayName: 'Sneaky', password: PW, confirmPassword: PW, signupCode: '', agreedToTerms: true, isAdmin: true, is_admin: 1 } as never,
        'ip:sneaky',
      );
      expect(res).toMatchObject({ user: { isAdmin: false } });
    } finally {
      delete process.env.RESEND_API_KEY;
      delete process.env.ADMIN_USERNAMES;
    }
  });
});

describe('the admin role', () => {
  it('can’t be changed on your own account, so there’s always an admin left', async () => {
    const [a, b] = [await boss(), await boss()];
    sql('UPDATE users SET is_admin = 0 WHERE id NOT IN (?, ?)').run(a.id, b.id);
    for (const on of [true, false]) expect(refusal(() => admin.setAdmin(a.session, a.id, on)).message).toMatch(/your own role/);
    // Both take it from each other at the same moment: whoever is second isn't an admin any more.
    admin.setAdmin(a.session, b.id, false);
    expect(refusal(() => admin.setAdmin(b.session, a.id, false)).status).toBe(404);
    expect(admins()).toBe(1);
    expect(getUser(b.id)!.isAdmin).toBe(false);
  });

  it('leaves nothing behind when it’s taken away: not a reset link, and not an unlocked device', async () => {
    const [a, b] = [await boss(), await boss()];
    const [p, q] = [await person(), await person()];
    // Links made while they had the role, kept for later: one for the other admin, one for a player.
    const kept = [admin.makeResetLink(b.session, a.id).token, admin.makeResetLink(b.session, p.id).token];
    const mine = admin.makeResetLink(a.session, q.id).token;
    expect(kept.map((t) => findPasswordReset(t)?.id)).toEqual([a.id, p.id]);
    admin.setAdmin(a.session, b.id, false);
    for (const t of kept) {
      expect(findPasswordReset(t)).toBeNull();
      expect(await redeemPasswordReset(t, 'taken-over-pw')).toMatch(/expired/);
    }
    expect(findPasswordReset(mine)?.id).toBe(q.id);
    for (const u of [a, p]) expect(await signIn(u.username, PW, 'ip:still-mine')).toHaveProperty('user');
    // Given it back within ten minutes, they still have to type their password again.
    admin.setAdmin(a.session, b.id, true);
    expect(refusal(() => admin.rename(b.session, p.id, 'No')).needsPassword).toBe(true);
  });

  it('leaves a list of whose accounts they could have got into, for whoever took it away', async () => {
    const [a, b] = [await boss(), await boss()];
    const [p, q, gone, theirs] = [await person('Pat'), await person(), await person(), await person()];
    for (const id of [p.id, gone.id, b.id, p.id]) admin.makeResetLink(b.session, id);
    admin.rename(b.session, q.id, 'Only renamed');
    admin.makeResetLink(a.session, theirs.id);
    admin.deleteAccount(a.session, gone.id, gone.username);
    admin.setAdmin(a.session, b.id, false);
    expect(admin.linksMadeBy(b.id)).toEqual([{ id: p.id, name: 'Pat', username: p.username }]);
    expect(admin.linksMadeBy(p.id)).toEqual([]);
  });

  it('protects whoever has it from being switched off or deleted, themselves included', async () => {
    const [a, b] = [await boss(), await boss()];
    for (const target of [a, b]) {
      expect(refusal(() => admin.disable(a.session, target.id)).message).toMatch(/is an admin/);
      expect(refusal(() => admin.deleteAccount(a.session, target.id, target.username)).message).toMatch(/is an admin/);
    }
    expect(row(b.id)).toMatchObject({ is_admin: 1, disabled_at: null, deleted_at: null });
  });

  it('never goes to a cat, a switched-off account, a deleted one, or one that doesn’t exist', async () => {
    const a = await boss();
    const cat = (sql("SELECT id FROM users WHERE username = 'bot-1'").get() as { id: number }).id;
    const [off, gone] = [await person(), await person()];
    admin.disable(a.session, off.id);
    admin.deleteAccount(a.session, gone.id, gone.username);
    const before = admins();
    for (const id of [cat, off.id, gone.id, 999_999, -1, 1.5, NaN, '1' as never, null as never]) {
      expect([400, 404], String(id)).toContain(refusal(() => admin.setAdmin(a.session, id, true)).status);
    }
    expect(admins()).toBe(before);
    // Even a cat's row that says so by mistake doesn't make an admin.
    sql('UPDATE users SET is_admin = 1 WHERE id = ?').run(cat);
    expect(auth.isAdmin(getUser(cat))).toBe(false);
    sql('UPDATE users SET is_admin = 0 WHERE id = ?').run(cat);
  });
});

/**
 * switching off and deleting an account end its sign-ins and links themselves, which would hide a lookup that
 * had stopped checking. So these set only what the lookup looks at.
 */
describe('the lookups every way in goes through', () => {
  it.each(['disabled_at', 'deleted_at'])('refuse an account with only %s set', async (column) => {
    const a = await boss();
    const p = await person();
    const { token } = createSession(p.id);
    const id = getSessionUser(token)!.id;
    const link = createPasswordReset(p.id, a.id)!.token;
    expect([auth.sessionLive(id), findPasswordReset(link)?.id]).toEqual([true, p.id]);
    sql(`UPDATE users SET ${column} = 1 WHERE id = ?`).run(p.id);
    expect(getSessionUser(token)).toBeNull();
    expect(auth.sessionLive(id)).toBe(false);
    expect(findPasswordReset(link)).toBeNull();
    expect(await signIn(p.username, PW, 'ip:lookups')).toHaveProperty('error');
  });

  it('refuse a sign-in that has run out', async () => {
    const [a, p] = [await boss(), await person()];
    const { token } = createSession(p.id);
    const late = Date.now() - 1;
    sql('UPDATE sessions SET expires_at = ? WHERE id = ? OR user_id = ?').run(late, a.session, p.id);
    // One each: getSessionUser deletes what it finds expired, which would answer for the others.
    expect(auth.sessionLive(a.session)).toBe(false);
    expect(refusal(() => admin.provenAdmin(a.session)).status).toBe(404);
    expect(getSessionUser(token)).toBeNull();
  });

  it('refuse a reset link after 24 hours, or once a newer one is made', async () => {
    const [a, p] = [await boss(), await person()];
    const first = createPasswordReset(p.id, a.id)!;
    const second = createPasswordReset(p.id, a.id)!;
    expect(findPasswordReset(first.token)).toBeNull();
    expect(findPasswordReset(second.token)?.id).toBe(p.id);
    expect(second.expires.getTime() - Date.now()).toBeLessThanOrEqual(24 * 60 * MINUTE);
    sql('UPDATE password_resets SET expires_at = ? WHERE user_id = ?').run(Date.now() - 1, p.id);
    expect(findPasswordReset(second.token)).toBeNull();
    expect(await redeemPasswordReset(second.token, 'brand-new-pw')).toMatch(/expired/);
    expect(await signIn(p.username, PW, 'ip:expired')).toHaveProperty('user');
  });
});

describe('one account at a time', () => {
  const TABLES = ['users', 'sessions', 'password_resets', 'email_codes', 'avatars', 'chat_messages'];
  it.each(['delete', 'disable', 'enable', 'signOut', 'rename', 'removePhoto', 'removeEmail', 'giveAdmin', 'takeAdmin'])(
    '%s leaves everybody else’s account, sign-ins, links, codes, photo and chat as they were',
    async (action) => {
      const { id, users } = await table();
      const [a, other] = [await boss(), await boss()];
      for (const u of users) {
        signedIn(u.id);
        createPasswordReset(u.id, other.id);
        sql("UPDATE users SET email = ?, email_key = ?, email_at = 1 WHERE id = ?").run(`u${u.id}@example.com`, `u${u.id}@example.com`, u.id);
        sql("INSERT INTO email_codes (id, purpose, typed, user_id, code_hash, created_at, expires_at) VALUES (?, 'signin', 'x', ?, 'x', 1, ?)").run(`code-${u.id}`, u.id, Date.now() + MINUTE);
        expect(saveAvatar(u.id, tinyJpeg())).toHaveProperty('id');
        sendChat(id, u.id, 'hello');
      }
      const target = users[1];
      if (action === 'enable') admin.disable(a.session, target.id);
      if (action === 'takeAdmin') admin.setAdmin(a.session, target.id, true);
      const others = () => TABLES.map((t) => sql(`SELECT * FROM ${t} WHERE ${t === 'users' ? 'id' : 'user_id'} != ?`).all(target.id));
      const before = others();
      for (const [i, rows] of before.entries()) expect(rows.length, TABLES[i]).toBeGreaterThanOrEqual(3);
      admin.changeAccount(a.session, target.id, { action, name: 'New', confirm: target.username });
      expect(others()).toEqual(before);

      if (action !== 'delete') return;
      // And of the one that was deleted, nothing is left but an empty row.
      for (const t of TABLES.slice(1)) expect(sql(`SELECT * FROM ${t} WHERE user_id = ?`).all(target.id), t).toEqual([]);
      expect(row(target.id)).toEqual({
        id: target.id,
        username: `deleted:${target.id}`,
        display_name: 'Former player',
        password_hash: null,
        is_bot: 0,
        avatar_id: null,
        created_at: 0,
        terms_version: null,
        terms_accepted_at: null,
        theme: null,
        email: null,
        email_key: null,
        email_at: null,
        is_admin: 0,
        disabled_at: null,
        deleted_at: expect.any(Number),
      });
    },
  );
});

describe('a new database, or one from before the role', () => {
  let kept: number[];
  beforeEach(() => {
    kept = (sql('SELECT id FROM users WHERE is_admin = 1').all() as { id: number }[]).map((r) => r.id);
    sql('UPDATE users SET is_admin = 0').run();
  });
  afterEach(() => {
    delete process.env.ADMIN_USERNAMES;
    sql('UPDATE users SET is_admin = 0').run();
    for (const id of kept) sql('UPDATE users SET is_admin = 1 WHERE id = ?').run(id);
  });

  it('gives the role to the accounts in ADMIN_USERNAMES that exist and work, once', async () => {
    const [p, off, late] = [await person(), await person(), await person()];
    sql('UPDATE users SET disabled_at = 1 WHERE id = ?').run(off.id);
    process.env.ADMIN_USERNAMES = ` ${p.username.toUpperCase()} , ${off.username}, nobody-yet, bot-1,, `;
    expect(ensureAdmin()).toBe(true);
    expect(admins()).toBe(1);
    expect(getUser(p.id)!.isAdmin).toBe(true);
    process.env.ADMIN_USERNAMES = late.username;
    expect(ensureAdmin()).toBe(false);
    expect(getUser(late.id)!.isAdmin).toBe(false);
  });

  it('does nothing without the setting', () => {
    expect(ensureAdmin()).toBe(false);
    expect(admins()).toBe(0);
  });
});

describe('switching an account off', () => {
  it('shuts every way in at once, and leaves everything else alone', async () => {
    const { id, users } = await table();
    const a = await boss();
    const p = users[1];
    const { token } = createSession(p.id);
    const link = createPasswordReset(p.id, a.id)!.token;
    const before = gameData(id);
    const hash = row(p.id).password_hash;
    admin.disable(a.session, p.id);

    expect(getSessionUser(token)).toBeNull();
    expect(findPasswordReset(link)).toBeNull();
    expect(await redeemPasswordReset(link, 'brand-new-pw')).toMatch(/expired/);
    expect(await signIn(p.username, PW, 'ip:off')).toEqual({ error: auth.SWITCHED_OFF });
    // Only someone with the right password hears that it's off.
    expect(await signIn(p.username, 'wrong', 'ip:off')).toEqual({ error: expect.stringMatching(/don’t match/) });
    expect(() => createSession(p.id)).toThrow(/can’t be signed in/);
    expect(createPasswordReset(p.id, a.id)).toBeNull();
    expect(refusal(() => admin.makeResetLink(a.session, p.id)).message).toMatch(/switched off/);
    expect(await auth.changePassword(p.id, PW, 'brand-new-pw')).toMatch(/incorrect/);
    expect(gameData(id)).toEqual(before);
    // An older release only knows about the password hash, and can't read this one.
    expect(await auth.verifyPassword(PW, String(row(p.id).password_hash))).toBe(false);

    admin.enable(a.session, p.id);
    // Exactly as it was, or they could sign in but never change it.
    expect(row(p.id).password_hash).toBe(hash);
    expect(await signIn(p.username, PW, 'ip:on')).toEqual({ user: expect.objectContaining({ id: p.id }) });
    // The old link and sign-in stay dead.
    expect(getSessionUser(token)).toBeNull();
    expect(findPasswordReset(link)).toBeNull();
  });

  it('beats a sign-in, a password change and a reset that were already being checked', async () => {
    const a = await boss();
    const [p, q, r] = [await person(), await person(), await person()];
    const link = createPasswordReset(r.id, a.id)!.token;
    // Each is halfway through its slow password work when the account is switched off.
    const slow = [signIn(p.username, PW, 'ip:slow'), auth.changePassword(q.id, PW, 'brand-new-pw'), redeemPasswordReset(link, 'brand-new-pw')] as const;
    for (const u of [p, q, r]) admin.disable(a.session, u.id);
    const [signedInAs, changed, reset] = await Promise.all(slow);
    expect(signedInAs).toHaveProperty('error');
    expect(changed).toMatch(/changed somewhere else|incorrect/);
    expect(reset).toMatch(/expired/);
    for (const u of [p, q, r]) {
      expect(String(row(u.id).password_hash)).toMatch(/^off:scrypt\$/);
      expect(sql('SELECT 1 FROM sessions WHERE user_id = ?').get(u.id)).toBeUndefined();
    }
  });

  it('doesn’t let an old password in once it’s been changed, however slow the sign-in', async () => {
    const p = await person();
    const hash = await auth.hashPassword('the-new-password');
    // It has read the old password's hash, and is busy checking it, when the password changes.
    const oldPassword = signIn(p.username, PW, 'ip:old');
    sql('UPDATE users SET password_hash = ? WHERE id = ?').run(hash, p.id);
    expect(await oldPassword).toHaveProperty('error');
    expect(await signIn(p.username, 'the-new-password', 'ip:new')).toHaveProperty('user');
  });

  it('can’t be done twice, or undone twice', async () => {
    const a = await boss();
    const p = await person();
    expect(refusal(() => admin.enable(a.session, p.id)).message).toMatch(/isn’t switched off/);
    admin.disable(a.session, p.id);
    expect(refusal(() => admin.disable(a.session, p.id)).message).toMatch(/already/);
    admin.enable(a.session, p.id);
    expect(await signIn(p.username, PW, 'ip:twice')).toHaveProperty('user');
  });
});

describe('a game someone shut out was playing', () => {
  it.each(['disable', 'delete'])('never plays a card they’d queued before the %s', async (action) => {
    const { id, users } = await table();
    const a = await boss();
    const act = (seat: number, move: object) => games.performAction(id, users[seat].id, move as never);
    const hand = () => games.loadGame(id)!.state!.hand!;
    // Seat 0 leads the 2♣, and nobody after it is down to one card: that would be played for them, queued or not.
    const dealt = startHand(1, 4, [
      ['2C', '3C', '4C', '5C', '6C', '7C', '2D', '3D', '4D', '5D', '6D', '7D'],
      ['8C', '9C', 'TC', '8D', '9D', 'TD', '2S', '3S', '4S', '5S', '6S', '7S'],
      ['JD', 'QD', 'KD', 'AD', '8S', '9S', 'TS', 'JS', '2H', '3H', '4H', '5H'],
      ['JC', 'QC', 'KC', 'AC', 'QS', 'KS', 'AS', '6H', '7H', '8H', '9H', 'TH'],
    ], ['JH', 'QH', 'KH', 'AH'], 0);
    sql('UPDATE games SET state = ? WHERE id = ?').run(JSON.stringify({ ...games.loadGame(id)!.state!, hand: dealt }), id);
    const leader = hand().turn!;
    const play = (seat: number) => act(seat, { type: 'play', card: games.getGameView(id, users[seat].id)!.table!.legal[0] });
    play(leader);
    // The last two seats each queue a card, waiting for the seat before them.
    const [next, waiting, last] = [1, 2, 3].map((n) => (leader + n) % 4);
    const queue = (seat: number) =>
      hand().hands[seat].find((c) => {
        try {
          act(seat, { type: 'premove', card: c, hand: hand().number, trick: hand().tricks.length + 1 });
          return true;
        } catch {
          return false;
        }
      });
    const [card, other] = [queue(waiting), queue(last)];
    const queued = (seat: number) => games.getGameView(id, users[seat].id)!.premove;
    expect([queued(waiting), queued(last)]).toEqual([card, other]);
    expect(other).toBeTruthy();
    admin.changeAccount(a.session, users[waiting].id, { action, confirm: users[waiting].username });
    // Nobody else's is forgotten.
    expect(queued(last)).toBe(other);
    play(next);
    expect(hand().turn).toBe(waiting);
    expect(hand().hands[waiting]).toContain(card);
  });

  it('is told straight away, and one that can’t be told stops nothing else', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { id, users } = await table();
    const a = await boss();
    const closed: string[] = [];
    const leave = [
      hub.subscribe(id, { userId: users[0].id, session: 'stuck', send() {}, signOut: () => { throw new Error('stuck'); } }),
      hub.subscribe(id, { userId: users[0].id, session: 'fine', send() {}, signOut: () => void closed.push('fine') }),
      hub.subscribe(id, { userId: users[1].id, session: 'other', send() {}, signOut: () => void closed.push('other') }),
    ];
    try {
      admin.disable(a.session, users[0].id);
      expect(closed).toEqual(['fine']);
      expect(row(users[0].id).disabled_at).not.toBeNull();
    } finally {
      leave.forEach((go) => go());
      vi.restoreAllMocks();
    }
  });
});

describe('signing someone out', () => {
  it('ends every sign-in and any reset link, and keeps yours on your own account', async () => {
    const a = await boss();
    const p = await person();
    const tokens = [createSession(p.id).token, createSession(p.id).token];
    const link = createPasswordReset(p.id, a.id)!.token;
    admin.signOutEverywhere(a.session, p.id);
    expect(tokens.map((t) => getSessionUser(t))).toEqual([null, null]);
    expect(findPasswordReset(link)).toBeNull();
    expect(await signIn(p.username, PW, 'ip:back')).toHaveProperty('user');

    const other = createSession(a.id).token;
    admin.signOutEverywhere(a.session, a.id);
    expect(getSessionUser(other)).toBeNull();
    expect(admin.provenAdmin(a.session).id).toBe(a.id);
  });
});

describe('deleting an account', () => {
  it('needs the username typed out', async () => {
    const a = await boss();
    const p = await person('Pat');
    for (const typed of ['', ' ', 'Pat', `${p.username}x`, 'delete']) {
      expect(refusal(() => admin.deleteAccount(a.session, p.id, typed)).message, typed).toBe(`Type ${p.username} to confirm.`);
    }
    expect(row(p.id).deleted_at).toBeNull();
    admin.deleteAccount(a.session, p.id, ` ${p.username.toUpperCase()} `);
    expect(row(p.id)).toMatchObject({ username: `deleted:${p.id}`, display_name: 'Former player', password_hash: null, avatar_id: null, theme: null });
    // It's gone from here on: nothing can be done to it, and it can't be found.
    expect(refusal(() => admin.deleteAccount(a.session, p.id, `deleted:${p.id}`)).status).toBe(404);
    expect(refusal(() => admin.makeResetLink(a.session, p.id)).status).toBe(404);
    expect(refusal(() => admin.enable(a.session, p.id)).status).toBe(404);
    expect(admin.getAccount(p.id)).toBeNull();
    expect(admin.listAccounts('deleted').accounts).toEqual([]);
  });

  it('shuts every way in, for good', async () => {
    const a = await boss();
    const p = await person();
    const { token } = createSession(p.id);
    const link = createPasswordReset(p.id, a.id)!.token;
    const slow = [signIn(p.username, PW, 'ip:gone'), auth.changePassword(p.id, PW, 'brand-new-pw'), redeemPasswordReset(link, 'brand-new-pw')] as const;
    admin.deleteAccount(a.session, p.id, p.username);
    const [signedInAs, changed, reset] = await Promise.all(slow);
    expect(signedInAs).toHaveProperty('error');
    expect(typeof changed).toBe('string');
    expect(typeof reset).toBe('string');
    expect(getSessionUser(token)).toBeNull();
    expect(() => createSession(p.id)).toThrow();
    expect(createPasswordReset(p.id, a.id)).toBeNull();
    // Nothing that was on its way can put anything back.
    auth.updateDisplayName(p.id, 'Back again');
    auth.setUserTheme(p.id, { felt: '#204030' } as never);
    auth.acceptTerms(p.id);
    expect(saveAvatar(p.id, tinyJpeg())).toEqual({ error: expect.stringMatching(/no longer exists/) });
    expect(row(p.id)).toMatchObject({ display_name: 'Former player', password_hash: null, avatar_id: null, theme: null, terms_version: null });
    expect(await signIn(`deleted:${p.id}`, '', 'ip:gone')).toHaveProperty('error');
  });

  it('never touches games, seats or hands, and leaves everybody else’s stats as they were', async () => {
    const { id, users } = await table();
    const a = await boss();
    playHands(id, 3);
    const [gone, ...others] = [users[2], users[0], users[1], users[3]];
    // Everyone is listed by name, so put them in a fixed order before comparing.
    const stats = () =>
      others.map((u) => {
        const o = userOverview(u.id, '');
        const everyone = o.everyone.map((p) => ({ ...p, name: p.userId === gone.id ? '' : p.name })).sort((x, y) => x.userId - y.userId);
        return { ...o, everyone };
      });
    const before = { data: gameData(id), stats: stats() };
    admin.deleteAccount(a.session, gone.id, gone.username);
    expect(gameData(id)).toEqual(before.data);
    expect(stats()).toEqual(before.stats);
    expect(games.getPlayers(id)[2]).toMatchObject({ userId: gone.id, displayName: 'Former player', username: `deleted:${gone.id}`, avatarId: null });
    // The host can still give the seat to a cat, and the game goes on.
    games.performAction(id, users[0].id, { type: 'removePlayer', userId: gone.id });
    expect(games.getPlayers(id)[2].isBot).toBe(true);
    playHands(id, 1);
  });

  it('leaves nothing of the person anywhere in the database file', async () => {
    const a = await boss();
    const secret = await createUser('zyxwvut-secret', 'Quetzalcoatl', PW);
    const { id } = await table();
    const lobby = games.createGame(secret!.id, 'Lobby', rules);
    expect(lobby).toBeTruthy();
    auth.setUserTheme(secret!.id, { felt: '#1a2b3c' } as never);
    const photo = tinyJpeg('PHOTO-MARKER-91827');
    expect(saveAvatar(secret!.id, photo)).toHaveProperty('id');
    sendChat(id, secret!.id, 'a very private xylophone');
    const hash = String(row(secret!.id).password_hash).split('$')[2];
    const link = admin.makeResetLink(a.session, secret!.id);
    db.exec('PRAGMA wal_checkpoint(PASSIVE)');
    const onDisk = () => ['', '-wal'].map((s) => process.env.DATABASE_PATH + s).filter((f) => fs.existsSync(f)).map((f) => fs.readFileSync(f, 'latin1')).join('');
    const marks = ['zyxwvut-secret', 'Quetzalcoatl', '#1a2b3c', 'PHOTO-MARKER-91827', 'a very private xylophone', hash];
    for (const mark of marks) expect(onDisk().includes(mark), `${mark} before`).toBe(true);
    expect(onDisk()).not.toContain(link.token);
    admin.deleteAccount(a.session, secret!.id, 'zyxwvut-secret');
    for (const mark of marks) expect(onDisk().includes(mark), `${mark} after`).toBe(false);
  });

  it('isn’t the only thing wiped from the file: a chat message that’s deleted is too', async () => {
    const { id, users } = await table();
    sendChat(id, users[0].id, 'an unforgettable marmalade');
    const inFile = () => {
      db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
      return fs.readFileSync(process.env.DATABASE_PATH!, 'latin1').includes('an unforgettable marmalade');
    };
    expect(inFile()).toBe(true);
    sql('DELETE FROM chat_messages WHERE user_id = ?').run(users[0].id);
    expect(inFile()).toBe(false);
  });

  it('writes the database file out afresh, because wiping a row can leave an old copy of it in a page that was split', async () => {
    const a = await boss();
    const p = await person();
    db.exec("CREATE TABLE scrap (b BLOB); INSERT INTO scrap VALUES (randomblob(50000)); DROP TABLE scrap");
    const spare = () => (db.prepare('PRAGMA freelist_count').get() as { freelist_count: number }).freelist_count;
    expect(spare()).toBeGreaterThan(5);
    admin.deleteAccount(a.session, p.id, p.username);
    expect(spare()).toBe(0);
    expect(fs.statSync(`${process.env.DATABASE_PATH}-wal`).size).toBe(0);
  });

  it('frees the username without handing anything over to whoever takes it next', async () => {
    const a = await boss();
    const p = await person();
    const { id } = await table();
    const mine = games.createGame(p.id, 'Mine', rules);
    admin.deleteAccount(a.session, p.id, p.username);
    const next = (await createUser(p.username, 'Newcomer', PW))!;
    expect(next.id).not.toBe(p.id);
    expect(next.isAdmin).toBe(false);
    expect(games.listGamesForUser(next.id)).toEqual([]);
    for (const game of [mine, id]) expect(games.isMember(game, next.id)).toBe(false);
    expect(await signIn(p.username, PW, 'ip:next')).toMatchObject({ user: { id: next.id } });
  });

  it('isn’t dealt into a rematch, and neither is anyone switched off', async () => {
    const { id, users } = await table();
    const a = await boss();
    games.endGame(id, users[0].id, 'now');
    admin.deleteAccount(a.session, users[1].id, users[1].username);
    admin.disable(a.session, users[3].id);
    const next = games.rematchGame(id, users[0].id);
    expect(games.getPlayers(next).map((p) => [p.seat, p.userId])).toEqual([
      [0, users[0].id],
      [1, users[2].id],
    ]);
  });
});

describe('giving a game a new host', () => {
  it('is up to the host, and only to someone at the table whose account works', async () => {
    const { id, users } = await table();
    const [ann, bob, cat, dee] = users;
    const a = await boss();
    const outsider = await person();
    const elsewhere = (await table()).users[0]; // at a table, but not this one
    const removed = cat;
    games.performAction(id, ann.id, { type: 'removePlayer', userId: removed.id });
    const bot = games.getPlayers(id)[2].userId;
    admin.disable(a.session, dee.id);
    const before = gameData(id);

    // Nobody else at the table, nor anyone outside it, can hand it to anybody.
    for (const who of [bob, removed, dee, outsider]) {
      for (const to of [who, bob]) expect(refusal(() => games.performAction(id, who.id, { type: 'makeHost', userId: to.id })).status).toBe(403);
    }
    // The host can't pick a cat, a stranger, someone removed, someone switched off, or nonsense.
    for (const to of [bot, outsider.id, elsewhere.id, removed.id, dee.id, ann.id, 0, -1, 1.5, NaN, String(bob.id), null, undefined, { id: bob.id }, [bob.id]]) {
      expect(refusal(() => games.performAction(id, ann.id, { type: 'makeHost', userId: to as number })).status, String(to)).toBe(400);
      expect([400, 404], String(to)).toContain(refusal(() => admin.makeHostAsAdmin(a.session, id, to)).status);
    }
    expect(refusal(() => admin.makeHostAsAdmin(a.session, 'no-such-game', bob.id)).status).toBe(404);
    expect(games.possibleHosts(id).map((p) => p.userId)).toEqual([bob.id]);
    expect(gameData(id)).toEqual(before);
    expect(games.loadGame(id)!.ownerId).toBe(ann.id);

    games.performAction(id, ann.id, { type: 'makeHost', userId: bob.id });
    // The cards, scores and seats are byte for byte the same. Only who hosts has changed.
    expect(gameData(id)).toEqual(before);
    expect(games.getGameView(id, bob.id)).toMatchObject({ me: { isOwner: true }, ownerId: bob.id });
    expect(games.getGameView(id, ann.id)!.me.isOwner).toBe(false);
    // The old host has given up every host power, taking it back included.
    for (const run of [
      () => games.performAction(id, ann.id, { type: 'makeHost', userId: ann.id }),
      () => games.performAction(id, ann.id, { type: 'removePlayer', userId: bob.id }),
      () => games.updateSettings(id, ann.id, 'Mine', {}),
      () => games.endGame(id, ann.id, 'now'),
      () => games.deleteGame(id, ann.id),
    ])
      expect(refusal(run).status).toBe(403);
    // An admin can move it on when a host goes quiet, without being at the table.
    admin.makeHostAsAdmin(a.session, id, ann.id);
    expect(games.loadGame(id)!.ownerId).toBe(ann.id);
    expect(gameData(id)).toEqual(before);
  });

  it('never moves a playtest table, where the host sees every hand', async () => {
    const a = await boss();
    const p = await person();
    const id = games.createPlaytest(p.id, 'Playtest', rules, 4);
    // Even with somebody else's row slipped into a seat.
    const other = await person();
    sql('UPDATE game_players SET user_id = ? WHERE game_id = ? AND seat = 1').run(other.id, id);
    expect(refusal(() => games.performAction(id, p.id, { type: 'makeHost', userId: other.id })).message).toMatch(/playtest/);
    expect(refusal(() => admin.makeHostAsAdmin(a.session, id, other.id)).message).toMatch(/playtest/);
    expect(games.possibleHosts(id)).toEqual([]);
    expect(games.loadGame(id)!.ownerId).toBe(p.id);
  });

  it('changes nothing in anyone’s view but who hosts, so a new host sees no more cards than before', async () => {
    const { id, users } = await table();
    for (const hands of [0, 1]) {
      playHands(id, hands);
      const [from, to] = hands ? [users[1], users[2]] : [users[0], users[1]];
      const look = () => users.map((u) => games.getGameView(id, u.id)!);
      const before = look();
      games.performAction(id, from.id, { type: 'makeHost', userId: to.id });
      const after = look();
      for (const [i, view] of after.entries()) {
        expect(view.dev).toBeNull();
        expect(view.me.isOwner).toBe(users[i].id === to.id);
        expect(view).toEqual({ ...before[i], ownerId: to.id, me: view.me, version: before[i].version + 1 });
      }
    }
  });
});

describe('pausing new accounts', () => {
  it('stops sign-up before anything else is looked at, and opens again', async () => {
    const a = await boss();
    // This file makes more accounts than a day allows.
    sql('UPDATE users SET created_at = 0').run();
    const form = { username: 'latecomer', displayName: 'Late', password: PW, confirmPassword: PW, signupCode: '', agreedToTerms: true };
    admin.pauseSignups(a.session, true);
    expect(await auth.signUp(form, 'ip:late')).toEqual({ error: auth.SIGNUPS_PAUSED });
    expect(await auth.signUp({ ...form, username: '' }, 'ip:late')).toEqual({ error: auth.SIGNUPS_PAUSED });
    expect(sql("SELECT 1 FROM users WHERE username = 'latecomer'").get()).toBeUndefined();
    admin.pauseSignups(a.session, false);
    process.env.RESEND_API_KEY = 'x'; // and nobody to send as, so this site can't send email
    try {
      expect(await auth.signUp(form, 'ip:late')).toHaveProperty('user');
    } finally {
      delete process.env.RESEND_API_KEY;
    }
  });
});

describe('the record of what admins did', () => {
  it('keeps every change with who did it, nothing refused, and no link, name or password', async () => {
    const a = await boss();
    const p = await person('Memorable');
    const from = records();
    const link = admin.makeResetLink(a.session, p.id);
    admin.rename(a.session, p.id, 'Rude Name');
    admin.disable(a.session, p.id);
    refusal(() => admin.disable(a.session, p.id));
    refusal(() => admin.rename(signedIn(p.id === 0 ? 0 : a.id, false), p.id, 'Nope'));
    expect(records() - from).toBe(3);
    const rows = sql('SELECT * FROM admin_actions ORDER BY id DESC LIMIT 3').all() as Record<string, unknown>[];
    expect(rows.map((r) => [r.action, r.admin_id, r.user_id])).toEqual([
      ['disable', a.id, p.id],
      ['rename', a.id, p.id],
      ['resetLink', a.id, p.id],
    ]);
    const all = JSON.stringify(sql('SELECT * FROM admin_actions').all());
    for (const text of [link.token, 'Memorable', 'Rude Name', p.username]) expect(all).not.toContain(text);
    // Deleting the account changes the name the record shows, too.
    admin.deleteAccount(a.session, p.id, p.username);
    const shown = admin.recentActions().actions.slice(0, 4);
    expect(shown.map((r) => r.person)).toEqual(Array(4).fill({ id: p.id, name: 'Former player', handle: null, isBot: false }));
    expect(shown[0]).toMatchObject({ action: 'delete', admin: { id: a.id, name: 'Boss', handle: `@${a.username}` } });
  });

  it('says which game, who made a link, and which cat', async () => {
    const { id, users } = await table();
    const a = await boss();
    const last = () => sql('SELECT admin_id, action, user_id, game_id FROM admin_actions ORDER BY id DESC LIMIT 1').get();
    admin.makeHostAsAdmin(a.session, id, users[1].id);
    expect(last()).toEqual({ admin_id: a.id, action: 'makeHost', user_id: users[1].id, game_id: id });
    const shown = () => admin.recentActions().actions.find((r) => r.action === 'makeHost')!.game;
    expect(shown()).toEqual({ id, name: 'Season' });
    games.deleteGame(id, users[1].id);
    expect(shown()).toEqual({ id, name: null });
    admin.makeResetLink(a.session, users[2].id);
    expect(sql('SELECT created_by FROM password_resets WHERE user_id = ?').get(users[2].id)).toEqual({ created_by: a.id });

    const cat = auth.findCat('bot-3')!;
    const before = records();
    const photo = admin.setCatPhoto(a.session, 'bot-3', tinyJpeg());
    expect(auth.findCat('bot-3')!.avatarId).toBe(photo);
    expect(last()).toEqual({ admin_id: a.id, action: 'catPhoto', user_id: cat.id, game_id: null });
    admin.setCatPhoto(a.session, 'bot-3', null);
    expect(auth.findCat('bot-3')!.avatarId).toBeNull();
    // Only a cat, only a real photo, and nothing refused is written down.
    const p = await person();
    expect(refusal(() => admin.setCatPhoto(a.session, p.username, tinyJpeg())).status).toBe(404);
    expect(refusal(() => admin.setCatPhoto(a.session, 'bot-3', null)).message).toMatch(/doesn’t have a photo/);
    expect(refusal(() => admin.setCatPhoto(a.session, 'bot-3', new Uint8Array([1, 2, 3]))).status).toBe(400);
    expect(records() - before).toBe(2);
  });

  it('can be read back to the start, however much is piled on top', async () => {
    const a = await boss();
    const p = await person();
    admin.makeResetLink(a.session, p.id);
    for (let i = 0; i < admin.ACTIONS_SHOWN * 2; i++) admin.pauseSignups(a.session, false);
    let page = admin.recentActions();
    const seen = [...page.actions];
    expect(seen).toHaveLength(admin.ACTIONS_SHOWN);
    expect(seen.some((r) => r.action === 'resetLink')).toBe(false);
    while (page.older !== null) seen.push(...(page = admin.recentActions(String(page.older))).actions);
    expect(seen.map((r) => r.id)).toEqual((sql('SELECT id FROM admin_actions ORDER BY id DESC').all() as { id: number }[]).map((r) => r.id));
    expect(seen.find((r) => r.action === 'resetLink')!.person).toEqual({ id: p.id, name: 'Person', handle: `@${p.username}`, isBot: false });
    for (const odd of ['', 'x', '-1', '1e3', '1 OR 1=1', '9'.repeat(40)]) expect(admin.recentActions(odd).actions[0].id, odd).toBe(seen[0].id);
  });


  it('undoes the change if it can’t be recorded', async () => {
    const a = await boss();
    const p = await person('Before');
    db.exec("CREATE TRIGGER no_record BEFORE INSERT ON admin_actions BEGIN SELECT RAISE(ABORT, 'full'); END");
    try {
      expect(() => admin.rename(a.session, p.id, 'After')).toThrow(/full/);
      expect(() => admin.deleteAccount(a.session, p.id, p.username)).toThrow(/full/);
    } finally {
      db.exec('DROP TRIGGER no_record');
    }
    expect(row(p.id)).toMatchObject({ display_name: 'Before', username: p.username, deleted_at: null });
    expect(await signIn(p.username, PW, 'ip:kept')).toHaveProperty('user');
  });
});

describe('what an admin sees', () => {
  it('finds accounts by the exact letters typed, and never a cat or a hidden wildcard', async () => {
    await createUser('per_cent', '100% Sure', PW);
    const found = (q: string) => admin.listAccounts(q).accounts.map((x) => x.username);
    expect(found('100%')).toEqual(['per_cent']);
    expect(found('r_c')).toEqual(['per_cent']);
    expect(found('PER_CENT')).toEqual(['per_cent']);
    for (const q of ['%', '_']) expect(found(q)).toEqual(['per_cent']);
    for (const q of ['bot-', "' OR 1=1 --", '"; DROP TABLE users; --', '\\', '*']) expect(found(q), q).toEqual([]);
    expect(sql('SELECT COUNT(*) AS n FROM users').get()).toBeTruthy();
  });

  it('shows an account’s unfinished games, and nothing that happened in them', async () => {
    const { id, users } = await table();
    sendChat(id, users[1].id, 'meet me at noon');
    const [game] = admin.unfinishedGames(users[1].id);
    expect(game).toEqual({
      id,
      name: 'Season',
      status: 'active',
      hostId: users[0].id,
      hostName: 'Ann',
      hostUsername: users[0].username,
      updatedAt: expect.any(Number),
      others: users.slice(1).map((u) => ({ id: u.id, name: u.displayName, username: u.username })),
    });
    // Their playtest tables are their own business, and nobody shut out is offered as a host.
    const a = await boss();
    games.createPlaytest(users[1].id, 'Playtest', rules, 4);
    admin.disable(a.session, users[2].id);
    admin.deleteAccount(a.session, users[3].id, users[3].username);
    expect(admin.unfinishedGames(users[1].id).map((g) => [g.name, g.others.map((o) => o.id)])).toEqual([['Season', [users[1].id]]]);
  });

  it('is sent these things about an account, and nothing else', async () => {
    const p = await person();
    expect(Object.keys(admin.getAccount(p.id)!).sort()).toEqual(['avatarId', 'createdAt', 'disabled', 'email', 'id', 'isAdmin', 'name', 'resetUntil', 'sessions', 'username']);
  });
});

describe('what everyone else sees', () => {
  it('never says who runs the site or who is switched off', async () => {
    const { id, users } = await table();
    const a = await boss();
    const look = () => JSON.stringify([games.getGameView(id, users[1].id), games.listGamesForUser(users[1].id), userOverview(users[1].id, '')]);
    const before = look();
    admin.setAdmin(a.session, users[0].id, true);
    admin.disable(a.session, users[2].id);
    const seen = look();
    expect(seen).toBe(before);
    for (const word of ['admin', 'disabled', 'deleted', 'auth_at', 'created_by', 'createdBy', 'session', 'password']) expect(seen.toLowerCase()).not.toContain(word.toLowerCase());
    sql('UPDATE users SET is_admin = 0 WHERE id = ?').run(users[0].id);
  });
});

/** Plays whole hands with the computer in every seat, straight on the stored game. */
function playHands(id: string, count: number) {
  const until = games.loadGame(id)!.state!.handsPlayed + count;
  for (let i = 0; i < 2000 && games.loadGame(id)!.state!.handsPlayed < until; i++) {
    const game = games.loadGame(id)!;
    const hand = game.state!.hand!;
    const players = games.getPlayers(id);
    if (hand.phase === 'passing') {
      const seat = hand.passes.findIndex((p) => !p);
      games.performAction(id, players[seat].userId, { type: 'pass', cards: hand.hands[seat].slice(0, 3) });
    } else {
      const seat = hand.turn!;
      const legal = games.getGameView(id, players[seat].userId)?.table?.legal ?? [];
      games.performAction(id, players[seat].userId, { type: 'play', card: legal[0] });
    }
  }
  expect(games.loadGame(id)!.state!.handsPlayed).toBe(until);
}

/** The smallest JPEG saveAvatar takes, with a marker in its picture data. */
function tinyJpeg(marker = ''): Uint8Array {
  const side = 64;
  const text = Buffer.from(marker, 'latin1');
  return new Uint8Array(
    Buffer.concat([
      Buffer.from([0xff, 0xd8]),
      Buffer.from([0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00, side, 0x00, side, 0x01, 0x01, 0x11, 0x00]),
      Buffer.from([0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00]),
      text,
      Buffer.from([0x11, 0x22, 0x33]),
      Buffer.from([0xff, 0xd9]),
    ]),
  );
}
