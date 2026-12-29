import type { GameStatus } from '../types';
import {
  OFF_MARK,
  PROOF_MINUTES,
  type User,
  createPasswordReset,
  endSessions,
  getUser,
  isAdmin,
  provenUntil,
  sessionLive,
  updateDisplayName,
} from './auth';
import { removeAvatar } from './avatars';
import { db, now, sql, transaction } from './db';
import { GameError, moveHost, publish, publishPlayerChange } from './games';

/**
 * What a site admin can do to accounts and games. Every change goes through act(), which checks who's
 * asking inside the same transaction that makes the change: the sign-in is still good, it's an admin's, and
 * its password was given again in the last 10 minutes. Routes and pages only pass the session along, so one
 * that forgets to check can't let anybody in.
 *
 * An admin can never be switched off or deleted, and nobody can change their own role. So whoever takes the
 * role from someone still has it afterwards, and there's always at least one admin.
 */

export class AdminError extends Error {
  constructor(
    message: string,
    public status = 400,
    /** Their password is needed again (or for the first time) before this will work. */
    public needsPassword = false,
  ) {
    super(message);
  }
}

export type AdminActionName =
  | 'resetLink'
  | 'rename'
  | 'removePhoto'
  | 'signOut'
  | 'disable'
  | 'enable'
  | 'giveAdmin'
  | 'takeAdmin'
  | 'delete'
  | 'makeHost'
  | 'pauseSignups'
  | 'openSignups';

const YEAR = 365 * 24 * 60 * 60 * 1000;
/** Not for a person's account: one that doesn't exist, a cat's, or one that's been deleted. */
const NO_ACCOUNT = 'That account doesn’t exist.';

/** The admin behind this sign-in, with their password given in the last 10 minutes. Throws if there isn't one. */
export function provenAdmin(session: string | null): User {
  const row = sql('SELECT user_id FROM sessions WHERE id = ?').get(session ?? '') as { user_id: number } | undefined;
  const user = row && sessionLive(session ?? '') ? getUser(row.user_id) : null;
  // The same answer as an address that doesn't exist.
  if (!user || !isAdmin(user)) throw new AdminError('Not found.', 404);
  if (provenUntil(session) === null) {
    throw new AdminError(`Enter your password again first. It lasts ${PROOF_MINUTES} minutes.`, 403, true);
  }
  return user;
}

/** Make one change as a site admin, and keep a record of it. The change and the record stand or fall together. */
function act<T>(session: string | null, action: AdminActionName, on: { userId?: number; gameId?: string }, change: (admin: User) => T): T {
  return transaction(() => {
    const admin = provenAdmin(session);
    const result = change(admin);
    const t = now();
    sql('INSERT INTO admin_actions (at, admin_id, action, user_id, game_id) VALUES (?, ?, ?, ?, ?)').run(
      t,
      admin.id,
      action,
      on.userId ?? null,
      on.gameId ?? null,
    );
    sql('DELETE FROM admin_actions WHERE at < ?').run(t - YEAR);
    return result;
  });
}

interface PersonRow {
  id: number;
  username: string;
  display_name: string;
  avatar_id: string | null;
  created_at: number;
  is_admin: number;
  disabled_at: number | null;
}

/** A person's account by id. Never a cat's, and never one that's been deleted. */
function person(id: unknown): PersonRow {
  const row =
    typeof id === 'number' && Number.isInteger(id)
      ? (sql(
          'SELECT id, username, display_name, avatar_id, created_at, is_admin, disabled_at FROM users WHERE id = ? AND is_bot = 0 AND deleted_at IS NULL',
        ).get(id) as PersonRow | undefined)
      : undefined;
  if (!row) throw new AdminError(NO_ACCOUNT, 404);
  return row;
}

const notAdmin = (p: PersonRow, what: string) => {
  if (p.is_admin) throw new AdminError(`${p.display_name} is an admin, and an admin can’t be ${what}. Take the role away first.`);
};

// ---------------------------------------------------------------------------
// Changes to an account

/** A one-time link that lets someone choose a new password. Whoever has it can take the account, so it's never stored or logged. */
export function makeResetLink(session: string | null, userId: number): { token: string; expires: Date; name: string } {
  return act(session, 'resetLink', { userId }, (admin) => {
    const p = person(userId);
    if (p.disabled_at !== null) throw new AdminError('This account is switched off. Switch it back on first.');
    const made = createPasswordReset(p.id, admin.id);
    if (!made) throw new AdminError(NO_ACCOUNT, 404);
    return { token: made.token, expires: made.expires, name: p.display_name };
  });
}

export function rename(session: string | null, userId: number, name: string): string {
  const saved = act(session, 'rename', { userId }, () => {
    const res = updateDisplayName(person(userId).id, name);
    if ('error' in res) throw new AdminError(res.error);
    return res.name;
  });
  publishPlayerChange(userId);
  return saved;
}

export function removePhoto(session: string | null, userId: number): void {
  act(session, 'removePhoto', { userId }, () => {
    const p = person(userId);
    if (!removeAvatar(p.id)) throw new AdminError(`${p.display_name} doesn’t have a photo.`);
  });
  publishPlayerChange(userId);
}

/** End every sign-in and cancel any reset link. On your own account, the device you're using stays signed in. */
export function signOutEverywhere(session: string | null, userId: number): void {
  const keep = act(session, 'signOut', { userId }, (admin) => {
    const p = person(userId);
    const keep = p.id === admin.id ? (session ?? '') : '';
    sql('DELETE FROM password_resets WHERE user_id = ?').run(p.id);
    sql('DELETE FROM sessions WHERE user_id = ? AND id != ?').run(p.id, keep);
    return keep;
  });
  endSessions(userId, keep);
}

/** Switch an account off: signed out everywhere, and no way back in until it's switched on. Seats and scores stay. */
export function disable(session: string | null, userId: number): void {
  act(session, 'disable', { userId }, () => {
    const p = person(userId);
    notAdmin(p, 'switched off');
    if (p.disabled_at !== null) throw new AdminError('This account is already switched off.');
    sql('UPDATE users SET disabled_at = ?, password_hash = ? || password_hash WHERE id = ?').run(now(), OFF_MARK, p.id);
    sql('DELETE FROM password_resets WHERE user_id = ?').run(p.id);
    sql('DELETE FROM sessions WHERE user_id = ?').run(p.id);
  });
  endSessions(userId);
}

export function enable(session: string | null, userId: number): void {
  act(session, 'enable', { userId }, () => {
    const p = person(userId);
    if (p.disabled_at === null) throw new AdminError('This account isn’t switched off.');
    sql(
      `UPDATE users SET disabled_at = NULL,
         password_hash = CASE WHEN substr(password_hash, 1, ?) = ? THEN substr(password_hash, ?) ELSE password_hash END WHERE id = ?`,
    ).run(OFF_MARK.length, OFF_MARK, OFF_MARK.length + 1, p.id);
  });
}

export function setAdmin(session: string | null, userId: number, on: boolean): void {
  act(session, on ? 'giveAdmin' : 'takeAdmin', { userId }, (admin) => {
    const p = person(userId);
    if (p.id === admin.id) throw new AdminError('You can’t change your own role. Another admin has to.');
    if (p.disabled_at !== null) throw new AdminError('This account is switched off. Switch it back on first.');
    if (!!p.is_admin === on) throw new AdminError(on ? 'They’re already an admin.' : 'They aren’t an admin.');
    sql('UPDATE users SET is_admin = ? WHERE id = ?').run(on ? 1 : 0, p.id);
  });
}

/**
 * Delete an account: everything about the person goes, and the empty row stays because games point at it.
 * It never writes to games, seats or hands, so everybody else's scores and stats are untouched, and a seat
 * they still have reads "Former player" until the host gives it to a cat. `confirm` is their username, typed.
 */
export function deleteAccount(session: string | null, userId: number, confirm: string): void {
  act(session, 'delete', { userId }, () => {
    const p = person(userId);
    notAdmin(p, 'deleted');
    if (confirm.trim().toLowerCase() !== p.username.toLowerCase()) throw new AdminError(`Type ${p.username} to confirm.`);
    for (const table of ['sessions', 'password_resets', 'avatars', 'chat_messages']) sql(`DELETE FROM ${table} WHERE user_id = ?`).run(p.id);
    // The ':' keeps the new username out of reach of sign-up and sign-in. The old one is free again.
    sql(
      `UPDATE users SET username = 'deleted:' || id, display_name = 'Former player', password_hash = NULL, avatar_id = NULL,
         theme = NULL, terms_version = NULL, terms_accepted_at = NULL, disabled_at = NULL, deleted_at = ? WHERE id = ?`,
    ).run(now(), p.id);
  });
  endSessions(userId);
  publishPlayerChange(userId);
  try {
    // What was wiped is still in the -wal file until it's folded in, so do that now.
    db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  } catch (err) {
    console.error('Couldn’t clear the -wal file after deleting an account. It clears by itself later.', err);
  }
}

// ---------------------------------------------------------------------------
// Changes to a game, and to the site

/** Give someone's game a new host, for when the old one has gone quiet. The same rules as the host doing it. */
export function makeHostAsAdmin(session: string | null, gameId: string, userId: unknown): void {
  act(session, 'makeHost', { gameId, userId: Number(userId) || undefined }, () => {
    try {
      moveHost(gameId, userId);
    } catch (err) {
      if (err instanceof GameError) throw new AdminError(err.message, err.status);
      throw err;
    }
  });
  publish(gameId);
}

export function pauseSignups(session: string | null, paused: boolean): void {
  act(session, paused ? 'pauseSignups' : 'openSignups', {}, () => {
    sql('INSERT INTO site_settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value').run(
      'signups',
      paused ? 'paused' : 'open',
    );
  });
}

// ---------------------------------------------------------------------------
// What an admin sees. Callers check isAdmin first: looking doesn't need the password again.

export interface AccountSummary {
  id: number;
  username: string;
  name: string;
  avatarId: string | null;
  createdAt: number;
  /** Signed-in devices right now. */
  sessions: number;
  /** When a reset link that's out expires, if there is one. */
  resetUntil: number | null;
  isAdmin: boolean;
  disabled: boolean;
}

const ACCOUNTS = `SELECT u.id, u.username, u.display_name, u.created_at, u.avatar_id, u.is_admin, u.disabled_at,
    (SELECT COUNT(*) FROM sessions s WHERE s.user_id = u.id AND s.expires_at > ?) AS sessions,
    (SELECT MAX(r.expires_at) FROM password_resets r WHERE r.user_id = u.id AND r.expires_at > ?) AS reset_until
  FROM users u WHERE u.is_bot = 0 AND u.deleted_at IS NULL`;
type AccountRow = PersonRow & { sessions: number; reset_until: number | null };

const toSummary = (r: AccountRow): AccountSummary => ({
  id: r.id,
  username: r.username,
  name: r.display_name,
  avatarId: r.avatar_id,
  createdAt: r.created_at,
  sessions: r.sessions,
  resetUntil: r.reset_until,
  isAdmin: !!r.is_admin,
  disabled: r.disabled_at !== null,
});

/** The most accounts one list shows. Search finds the rest. */
export const ACCOUNTS_SHOWN = 100;

/** Accounts, newest first, whose name or username contains `search`. */
export function listAccounts(search = ''): { accounts: AccountSummary[]; total: number } {
  const t = now();
  // instr, not LIKE: a % or _ in the search is just that character.
  const text = search.trim().toLowerCase().slice(0, 64);
  const match = ` AND (? = '' OR instr(lower(u.username), ?) OR instr(lower(u.display_name), ?))`;
  const rows = sql(`${ACCOUNTS}${match} ORDER BY u.created_at DESC, u.id DESC LIMIT ?`).all(t, t, text, text, text, ACCOUNTS_SHOWN);
  const { n } = sql('SELECT COUNT(*) AS n FROM users WHERE is_bot = 0 AND deleted_at IS NULL').get() as { n: number };
  return { accounts: (rows as unknown as AccountRow[]).map(toSummary), total: n };
}

export function getAccount(id: number): AccountSummary | null {
  const t = now();
  const row = sql(`${ACCOUNTS} AND u.id = ?`).get(t, t, id) as AccountRow | undefined;
  return row ? toSummary(row) : null;
}

export interface HostedGame {
  id: string;
  name: string;
  status: GameStatus;
  hostId: number;
  hostName: string;
  updatedAt: number;
  /** Everyone else seated who could host it. */
  others: { id: number; name: string }[];
}

/** The unfinished games someone sits at: who hosts each, and who else could. Never a card, a score or a message. */
export function unfinishedGames(userId: number): HostedGame[] {
  const rows = sql(
    `SELECT g.id, g.name, g.status, g.owner_id, g.updated_at, h.display_name AS host FROM games g
       JOIN game_players gp ON gp.game_id = g.id AND gp.user_id = ? JOIN users h ON h.id = g.owner_id
     WHERE g.mode = 'normal' AND g.status != 'finished' ORDER BY g.updated_at DESC LIMIT 50`,
  ).all(userId) as { id: string; name: string; status: GameStatus; owner_id: number; updated_at: number; host: string }[];
  return rows.map((g) => ({
    id: g.id,
    name: g.name,
    status: g.status,
    hostId: g.owner_id,
    hostName: g.host,
    updatedAt: g.updated_at,
    others: (
      sql(
        `SELECT u.id, u.display_name FROM game_players gp JOIN users u ON u.id = gp.user_id
         WHERE gp.game_id = ? AND u.id != ? AND u.is_bot = 0 AND u.disabled_at IS NULL AND u.deleted_at IS NULL ORDER BY gp.seat`,
      ).all(g.id, g.owner_id) as { id: number; display_name: string }[]
    ).map((p) => ({ id: p.id, name: p.display_name })),
  }));
}

export interface AdminActionRecord {
  at: number;
  admin: string;
  action: AdminActionName;
  /** The account it was done to, by the name it has now. */
  person: { id: number; name: string } | null;
}

/** What admins have done lately, newest first. */
export function recentActions(limit = 20): AdminActionRecord[] {
  const rows = sql(
    `SELECT a.at, a.action, a.user_id, w.display_name AS admin, u.display_name AS name FROM admin_actions a
       JOIN users w ON w.id = a.admin_id LEFT JOIN users u ON u.id = a.user_id ORDER BY a.id DESC LIMIT ?`,
  ).all(limit) as { at: number; action: AdminActionName; user_id: number | null; admin: string; name: string | null }[];
  return rows.map((r) => ({
    at: r.at,
    admin: r.admin,
    action: r.action,
    person: r.user_id === null ? null : { id: r.user_id, name: r.name ?? '' },
  }));
}

// ---------------------------------------------------------------------------
// One way in for the account page and its JSON endpoint

export type AccountChange = { done: string; link?: { token: string; expires: Date; name: string }; gone?: boolean };

/** Do what an account page's form, or the same thing as JSON, asks for. Throws an AdminError if it can't. */
export function changeAccount(session: string | null, userId: number, input: Record<string, unknown>): AccountChange {
  const text = (value: unknown) => (typeof value === 'string' ? value : '');
  switch (input.action) {
    case 'resetLink':
      return { done: 'Reset link made.', link: makeResetLink(session, userId) };
    case 'rename':
      return { done: `Renamed to ${rename(session, userId, text(input.name))}.` };
    case 'removePhoto':
      removePhoto(session, userId);
      return { done: 'Photo removed.' };
    case 'signOut':
      signOutEverywhere(session, userId);
      return { done: 'Signed out everywhere. Any reset link is cancelled too.' };
    case 'disable':
      disable(session, userId);
      return { done: 'Account switched off.' };
    case 'enable':
      enable(session, userId);
      return { done: 'Account switched back on. They can sign in with the password they had.' };
    case 'giveAdmin':
      setAdmin(session, userId, true);
      return { done: 'They’re an admin now.' };
    case 'takeAdmin':
      setAdmin(session, userId, false);
      return { done: 'They aren’t an admin any more.' };
    case 'delete':
      deleteAccount(session, userId, text(input.confirm));
      return { done: 'Account deleted.', gone: true };
    default:
      throw new AdminError('Invalid request.');
  }
}
