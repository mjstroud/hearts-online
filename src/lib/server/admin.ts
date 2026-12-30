import type { GameStatus } from '../types';
import { adminHandle, hasUsername } from '../usernames';
import {
  OFF_MARK,
  PROOF_MINUTES,
  type User,
  cancelWaysIn,
  createPasswordReset,
  endSessions,
  findCat,
  getUser,
  hasPassword,
  isAdmin,
  provenUntil,
  sessionLive,
  updateDisplayName,
} from './auth';
import { removeAvatar, saveAvatar } from './avatars';
import { db, now, sql, transaction } from './db';
import { clearAddress, emailOf } from './email';
import { GameError, dropPremoves, moveHost, publish, publishPlayerChange } from './games';
import { sendNotice } from './mail';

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
  | 'openSignups'
  | 'catPhoto'
  | 'backup'
  | 'removeEmail';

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

/**
 * Write down what an admin did. act() does it for every change. A backup, which changes nothing, does it itself.
 * db.ts deletes each entry after a year.
 */
export function record(adminId: number, action: AdminActionName, on: { userId?: number; gameId?: string } = {}): void {
  sql('INSERT INTO admin_actions (at, admin_id, action, user_id, game_id) VALUES (?, ?, ?, ?, ?)').run(
    now(),
    adminId,
    action,
    on.userId ?? null,
    on.gameId ?? null,
  );
}

/** Make one change as a site admin, and keep a record of it. The change and the record stand or fall together. */
function act<T>(session: string | null, action: AdminActionName, on: { userId?: number; gameId?: string }, change: (admin: User) => T): T {
  return transaction(() => {
    const admin = provenAdmin(session);
    const result = change(admin);
    record(admin.id, action, on);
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

/**
 * Take someone's email address off their account: it was the wrong one, or somebody else needs it. They sign in
 * with their username and password again, and can add another. An admin can't set one: only its code can.
 */
export function removeEmail(session: string | null, userId: number): void {
  const old = act(session, 'removeEmail', { userId }, () => {
    const p = person(userId);
    const old = emailOf(p.id);
    if (!old) throw new AdminError(`${p.display_name} hasn’t added an email address.`);
    if (!hasUsername(p.username)) {
      throw new AdminError(`${p.display_name} joined by email and has nothing else to sign in with, so it can’t be taken off. With a reset link they can change it.`);
    }
    clearAddress(p.id);
    return old;
  });
  sendNotice(old, userId, 'removed');
}

/** End every sign-in and cancel any reset link. On your own account, the device you're using stays signed in. */
export function signOutEverywhere(session: string | null, userId: number): void {
  const keep = act(session, 'signOut', { userId }, (admin) => {
    const p = person(userId);
    const keep = p.id === admin.id ? (session ?? '') : '';
    cancelWaysIn(p.id);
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
    cancelWaysIn(p.id);
    sql('DELETE FROM sessions WHERE user_id = ?').run(p.id);
  });
  dropPremoves(userId);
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
    // Changing anything here asks for a password, and one chosen after an emailed code would prove only the mailbox.
    if (on && !hasPassword(p.id)) throw new AdminError(`${p.display_name} hasn’t chosen a password yet. They need one before they can be an admin.`);
    if (!!p.is_admin === on) throw new AdminError(on ? 'They’re already an admin.' : 'They aren’t an admin.');
    sql('UPDATE users SET is_admin = ? WHERE id = ?').run(on ? 1 : 0, p.id);
    if (on) return;
    // Nothing they set up as an admin outlasts the role. A link they made and kept would open somebody's account.
    sql('DELETE FROM password_resets WHERE created_by = ?').run(p.id);
    sql('UPDATE sessions SET auth_at = NULL WHERE user_id = ?').run(p.id);
  });
}

/**
 * Delete an account: everything about the person goes, and the empty row stays because games point at it.
 * It never writes to games, seats or hands, so everybody else's scores and stats are untouched, and a seat
 * they still have reads "Former player" until the host gives it to a cat. A game's own name stays too, even
 * one with their name in it, and so does the date of the deletion. `confirm` is their username, typed, or
 * #42 for somebody who joined by email.
 */
export function deleteAccount(session: string | null, userId: number, confirm: string): void {
  act(session, 'delete', { userId }, () => {
    const p = person(userId);
    notAdmin(p, 'deleted');
    const word = hasUsername(p.username) ? p.username.toLowerCase() : `#${p.id}`;
    if (![word, word.replace('#', '')].includes(confirm.trim().toLowerCase())) {
      throw new AdminError(`Type ${hasUsername(p.username) ? p.username : word} to confirm.`);
    }
    // While the account still has its address: a code from the sign-up page goes by that.
    cancelWaysIn(p.id);
    for (const table of ['sessions', 'password_resets', 'email_codes', 'avatars', 'chat_messages']) {
      sql(`DELETE FROM ${table} WHERE user_id = ?`).run(p.id);
    }
    // Still counted towards the day's email, but for nobody.
    sql('UPDATE email_log SET user_id = NULL WHERE user_id = ?').run(p.id);
    // The ':' keeps the new username out of reach of sign-up and sign-in. The old one is free again.
    sql(
      `UPDATE users SET username = 'deleted:' || id, display_name = 'Former player', password_hash = NULL, avatar_id = NULL, created_at = 0,
         email = NULL, email_key = NULL, email_at = NULL, theme = NULL, terms_version = NULL, terms_accepted_at = NULL, disabled_at = NULL, deleted_at = ? WHERE id = ?`,
    ).run(now(), p.id);
  });
  dropPremoves(userId);
  endSessions(userId);
  publishPlayerChange(userId);
  // secure_delete misses what SQLite left behind when it once split a full page, so write the file out afresh.
  // Then fold in the -wal file, which still has the old one. It's a small file: this takes a moment.
  for (const step of ['VACUUM', 'PRAGMA wal_checkpoint(TRUNCATE)']) {
    try {
      db.exec(step);
    } catch (err) {
      console.error(`The account is deleted, but ${step} failed, so traces of it may stay in the database file for now.`, err);
    }
  }
}

/** Change a cat's photo, or remove it when there are no `bytes`. Returns the new photo's id. */
export function setCatPhoto(session: string | null, username: string, bytes: Uint8Array | null): string | null {
  // By username, and only ever a cat: a person's photo can't be set by anybody else.
  const cat = findCat(username);
  const saved = act(session, 'catPhoto', { userId: cat?.id }, () => {
    if (!cat) throw new AdminError('There’s no cat by that name.', 404);
    if (!bytes) {
      if (!removeAvatar(cat.id)) throw new AdminError(`${cat.displayName} doesn’t have a photo.`);
      return null;
    }
    const res = saveAvatar(cat.id, bytes);
    if ('error' in res) throw new AdminError(res.error);
    return res.id;
  });
  // Tables the cat is sitting at swap 🐱 and the photo right away.
  publishPlayerChange(cat!.id);
  return saved;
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
  /** Null until they've added one. */
  email: string | null;
  avatarId: string | null;
  createdAt: number;
  /** Signed-in devices right now. */
  sessions: number;
  /** When a reset link that's out expires, if there is one. */
  resetUntil: number | null;
  isAdmin: boolean;
  disabled: boolean;
}

const ACCOUNTS = `SELECT u.id, u.username, u.display_name, u.email, u.created_at, u.avatar_id, u.is_admin, u.disabled_at,
    (SELECT COUNT(*) FROM sessions s WHERE s.user_id = u.id AND s.expires_at > ?) AS sessions,
    (SELECT MAX(r.expires_at) FROM password_resets r WHERE r.user_id = u.id AND r.expires_at > ?) AS reset_until
  FROM users u WHERE u.is_bot = 0 AND u.deleted_at IS NULL`;
type AccountRow = PersonRow & { email: string | null; sessions: number; reset_until: number | null };

const toSummary = (r: AccountRow): AccountSummary => ({
  id: r.id,
  username: r.username,
  name: r.display_name,
  email: r.email,
  avatarId: r.avatar_id,
  createdAt: r.created_at,
  sessions: r.sessions,
  resetUntil: r.reset_until,
  isAdmin: !!r.is_admin,
  disabled: r.disabled_at !== null,
});

/** The most accounts one list shows. Search finds the rest. */
export const ACCOUNTS_SHOWN = 100;

/** Accounts, newest first, whose name, username or email contains `search`, and how many there are with and without an email. */
export function listAccounts(search = ''): { accounts: AccountSummary[]; total: number; withEmail: number } {
  const t = now();
  // instr, not LIKE: a % or _ in the search is just that character.
  const text = search.trim().toLowerCase().slice(0, 64);
  // A made-up username means nothing to anyone, so it isn't searched. #42 finds that account.
  const match = ` AND (? = '' OR (instr(u.username, ':') = 0 AND instr(lower(u.username), ?)) OR '#' || u.id = ? OR instr(lower(u.display_name), ?) OR instr(u.email_key, ?))`;
  const rows = sql(`${ACCOUNTS}${match} ORDER BY u.created_at DESC, u.id DESC LIMIT ?`).all(t, t, text, text, text, text, text, ACCOUNTS_SHOWN);
  const { n, e } = sql('SELECT COUNT(*) AS n, COUNT(email) AS e FROM users WHERE is_bot = 0 AND deleted_at IS NULL').get() as { n: number; e: number };
  return { accounts: (rows as unknown as AccountRow[]).map(toSummary), total: n, withEmail: e };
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
  hostUsername: string;
  updatedAt: number;
  /** Everyone else seated who could host it. Two people can have the same name, so show the username. */
  others: { id: number; name: string; username: string }[];
}

/** The unfinished games someone sits at: who hosts each, and who else could. Never a card, a score or a message. */
export function unfinishedGames(userId: number): HostedGame[] {
  const rows = sql(
    `SELECT g.id, g.name, g.status, g.owner_id, g.updated_at, h.display_name AS host, h.username AS host_username FROM games g
       JOIN game_players gp ON gp.game_id = g.id AND gp.user_id = ? JOIN users h ON h.id = g.owner_id
     WHERE g.mode = 'normal' AND g.status != 'finished' ORDER BY g.updated_at DESC LIMIT 50`,
  ).all(userId) as { id: string; name: string; status: GameStatus; owner_id: number; updated_at: number; host: string; host_username: string }[];
  return rows.map((g) => ({
    id: g.id,
    name: g.name,
    status: g.status,
    hostId: g.owner_id,
    hostName: g.host,
    hostUsername: g.host_username,
    updatedAt: g.updated_at,
    others: (
      sql(
        `SELECT u.id, u.display_name, u.username FROM game_players gp JOIN users u ON u.id = gp.user_id
         WHERE gp.game_id = ? AND u.id != ? AND u.is_bot = 0 AND u.disabled_at IS NULL AND u.deleted_at IS NULL ORDER BY gp.seat`,
      ).all(g.id, g.owner_id) as { id: number; display_name: string; username: string }[]
    ).map((p) => ({ id: p.id, name: p.display_name, username: p.username })),
  }));
}

/** Someone in the record, as they are now. A name can be anything, so the handle is what tells people apart. */
export interface RecordName {
  id: number;
  name: string;
  /** "@gran", or "#42" for somebody who joined by email. Null once the account has been deleted. */
  handle: string | null;
  isBot: boolean;
}
export interface AdminActionRecord {
  id: number;
  at: number;
  admin: RecordName;
  action: AdminActionName;
  /** The account it was done to, if any. */
  person: RecordName | null;
  /** The game it was done to, if any. Its name is null once it's been deleted. */
  game: { id: string; name: string | null } | null;
}

/** How much of the record one page shows. */
export const ACTIONS_SHOWN = 50;

/**
 * What admins have done, newest first, a page at a time. `before` is `older` from the page before, straight
 * from the address; anything else starts at the newest. The whole year can be reached, so nobody can push
 * what they did out of sight by doing more.
 */
export function recentActions(before: string | null = null): { actions: AdminActionRecord[]; older: number | null } {
  const rows = sql(
    `SELECT a.id, a.at, a.action,
       w.id AS w_id, w.display_name AS w_name, w.username AS w_username, w.is_bot AS w_bot, w.deleted_at AS w_deleted,
       u.id AS u_id, u.display_name AS u_name, u.username AS u_username, u.is_bot AS u_bot, u.deleted_at AS u_deleted,
       a.game_id, g.name AS game_name
     FROM admin_actions a JOIN users w ON w.id = a.admin_id LEFT JOIN users u ON u.id = a.user_id LEFT JOIN games g ON g.id = a.game_id
     WHERE a.id < ? ORDER BY a.id DESC LIMIT ?`,
  ).all(/^\d{1,15}$/.test(before ?? '') ? Number(before) : Number.MAX_SAFE_INTEGER, ACTIONS_SHOWN + 1) as Record<string, never>[];
  const who = (r: Record<string, never>, as: 'w' | 'u'): RecordName => ({
    id: r[`${as}_id`],
    name: r[`${as}_name`],
    handle: r[`${as}_deleted`] === null ? adminHandle({ id: r[`${as}_id`], username: r[`${as}_username`] }) : null,
    isBot: !!r[`${as}_bot`],
  });
  const actions = rows.slice(0, ACTIONS_SHOWN).map((r) => ({
    id: r.id as number,
    at: r.at as number,
    admin: who(r, 'w'),
    action: r.action as AdminActionName,
    person: r.u_id === null ? null : who(r, 'u'),
    game: r.game_id === null ? null : { id: r.game_id, name: r.game_name },
  }));
  return { actions, older: rows.length > ACTIONS_SHOWN ? actions[ACTIONS_SHOWN - 1].id : null };
}

/**
 * The accounts someone made reset links for as an admin, in the last year. Taking the role away cancels the
 * links that are still out, but one they'd already used themselves left them with that account's password.
 */
export function linksMadeBy(userId: number): { id: number; name: string; username: string }[] {
  const rows = sql(
    `SELECT u.id, u.display_name, u.username, MAX(a.id) AS last FROM admin_actions a JOIN users u ON u.id = a.user_id
     WHERE a.admin_id = ? AND a.action = 'resetLink' AND u.id != a.admin_id AND u.deleted_at IS NULL GROUP BY u.id ORDER BY last DESC`,
  ).all(userId) as { id: number; display_name: string; username: string }[];
  return rows.map((r) => ({ id: r.id, name: r.display_name, username: r.username }));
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
    case 'removeEmail':
      removeEmail(session, userId);
      return { done: 'Email address removed. Any reset link is cancelled too.' };
    case 'disable':
      disable(session, userId);
      return { done: 'Account switched off.' };
    case 'enable':
      enable(session, userId);
      return { done: 'Account switched back on. They can sign in as they did before.' };
    case 'giveAdmin':
      setAdmin(session, userId, true);
      return { done: 'They’re an admin now.' };
    case 'takeAdmin':
      setAdmin(session, userId, false);
      return { done: 'They aren’t an admin any more. Any reset link they made and nobody used is cancelled.' };
    case 'delete':
      deleteAccount(session, userId, text(input.confirm));
      return { done: 'Account deleted.', gone: true };
    default:
      throw new AdminError('Invalid request.');
  }
}
