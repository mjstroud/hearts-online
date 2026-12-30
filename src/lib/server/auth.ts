import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import type { AstroCookies } from 'astro';
import { displayNameError, normalizeDisplayName } from '../names';
import { TERMS_VERSION } from '../terms';
import { type Theme, checkTheme, parseTheme } from '../themes';
import { now, sql, transaction } from './db';
import { closeStreams } from './hub';
import { emailOn, sendNotice } from './mail';
import { clearAttempts, peekLimit, takeAttempt } from './rate-limit';

const scryptAsync = promisify(scrypt) as (pw: string, salt: Buffer, keylen: number, opts: object) => Promise<Buffer>;

export const SESSION_COOKIE = 'hearts_session';
const SESSION_DAYS = 60;
const DAY = 24 * 60 * 60 * 1000;
const SCRYPT = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

export interface User {
  id: number;
  username: string;
  displayName: string;
  isBot: boolean;
  /** The current profile photo (see avatarSrc), or null. Site admins add the cats' photos. */
  avatarId: string | null;
  /** The version of the Terms and Privacy Policy they last agreed to, or null if they never have. */
  termsVersion: number | null;
  /** Their own colours (themes.ts), seen only by them; null is Color Block. */
  theme: Theme | null;
  /** They run the site (see admin.ts). Only their own pages and /admin ever say so. */
  isAdmin: boolean;
}

interface UserRow {
  id: number;
  username: string;
  display_name: string;
  password_hash: string | null;
  is_bot: number;
  avatar_id: string | null;
  terms_version: number | null;
  theme: string | null;
  is_admin: number;
  disabled_at: number | null;
}

const toUser = (r: UserRow): User => ({
  id: r.id,
  username: r.username,
  displayName: r.display_name,
  isBot: !!r.is_bot,
  avatarId: r.avatar_id,
  termsVersion: r.terms_version ?? null,
  // Checked again on the way out: a bad row shows Color Block, never anything but colours.
  theme: r.is_bot ? null : parseTheme(r.theme),
  isAdmin: !r.is_bot && !!r.is_admin,
});

/** The accounts that can be used: not switched off, not deleted. For a query where users is `u`. */
export const USABLE = 'u.is_bot = 0 AND u.disabled_at IS NULL AND u.deleted_at IS NULL';
/**
 * Goes in front of a switched-off account's password hash. disabled_at is what counts, but an older
 * release doesn't know about that, and after a rollback it refuses a hash it can't read.
 */
export const OFF_MARK = 'off:';
export const SWITCHED_OFF = 'This account is switched off. Ask whoever runs the site about it.';

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scryptAsync(password.normalize('NFKC'), salt, 64, SCRYPT);
  return `scrypt$${salt.toString('base64')}$${key.toString('base64')}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [scheme, saltB64, keyB64] = stored.split('$');
  if (scheme !== 'scrypt' || !saltB64 || !keyB64) return false;
  const expected = Buffer.from(keyB64, 'base64');
  const key = await scryptAsync(password.normalize('NFKC'), Buffer.from(saltB64, 'base64'), expected.length, SCRYPT);
  return timingSafeEqual(key, expected);
}

export const USERNAME_RE = /^[a-zA-Z0-9_.-]{3,24}$/;

/** Why a new password can't be used, or null. */
export const passwordError = (password: string): string | null =>
  password.length < 8 ? 'Passwords need at least 8 characters.' : password.length > 200 ? 'That password is too long.' : null;

export function validateSignup(username: string, displayName: string, password: string): string | null {
  if (!USERNAME_RE.test(username)) return 'Usernames are 3–24 letters, numbers, dots, dashes or underscores.';
  if (/^bot-\d+$/i.test(username)) return 'That username is taken.';
  const nameError = displayNameError(normalizeDisplayName(displayName));
  return nameError ?? passwordError(password);
}

/** Call validateSignup first. Pass the terms version they just agreed to, if any, to record it with the time. */
export async function createUser(
  username: string,
  rawDisplayName: string,
  password: string,
  termsVersion: number | null = null,
): Promise<User | null> {
  if (sql('SELECT 1 FROM users WHERE username = ?').get(username)) return null;
  const displayName = normalizeDisplayName(rawDisplayName);
  const hash = await hashPassword(password);
  try {
    const t = now();
    const res = sql(
      'INSERT INTO users (username, display_name, password_hash, created_at, terms_version, terms_accepted_at) VALUES (?, ?, ?, ?, ?, ?)',
    ).run(username, displayName, hash, t, termsVersion, termsVersion === null ? null : t);
    return getUser(Number(res.lastInsertRowid));
  } catch {
    return null; // lost a race for the same username
  }
}

// Dummy hash so failed lookups take as long as real ones.
const DUMMY_HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA==$' + Buffer.alloc(64).toString('base64');

/** Whose account an email address or a username is for. An address always has an @, and a username never can. */
const findAccount = (name: string) =>
  sql(`SELECT * FROM users WHERE ${name.includes('@') ? 'email_key' : 'username'} = ? AND is_bot = 0 AND deleted_at IS NULL`).get(
    name.includes('@') ? name.toLowerCase() : name,
  ) as UserRow | undefined;

/** Whoever this email address (or username) and password belong to, or null. 'off' for the right password to a switched-off account. */
async function authenticate(name: string, password: string): Promise<User | 'off' | null> {
  const find = () => findAccount(name);
  const row = find();
  const stored = row?.password_hash;
  const ok = await verifyPassword(password, (stored?.startsWith(OFF_MARK) ? stored.slice(OFF_MARK.length) : stored) ?? DUMMY_HASH);
  if (!ok || !row) return null;
  // Checking takes a moment. If the password changed or the account was shut meanwhile, that's what counts.
  const still = find();
  if (still?.id !== row.id || still.password_hash !== stored) return null;
  return still.disabled_at === null ? toUser(still) : 'off';
}

export const TOO_MANY_ATTEMPTS = 'Too many attempts. Wait 15 minutes and try again. If it still says this, try again tomorrow.';

/**
 * Sign-in, limits included. Wrong guesses count against the name from that one address, so a stranger
 * can't lock someone out of their own account from elsewhere. The name also has a much higher limit of
 * its own, to slow down guessing spread over many addresses.
 */
export async function signIn(typed: string, password: string, ip: string): Promise<{ user: User } | { error: string }> {
  // One account has one count, whichever of its names is used. Only real-looking usernames get their own, and
  // addresses are hashed, so neither junk nor somebody's address piles up in memory.
  const isAddress = /^[!-~]{3,254}$/.test(typed) && typed.includes('@');
  const name = USERNAME_RE.test(typed)
    ? typed.toLowerCase()
    : isAddress
      ? (findAccount(typed)?.username.toLowerCase() ?? hashToken(typed.toLowerCase()))
      : null;
  const here = `login:user:${name}:ip:${ip}`;
  const allowed = takeAttempt([
    ...(name ? [{ key: here, limit: 10 }, { key: `login:user:${name}`, limit: 50 }] : []),
    { key: `login:ip:${ip}`, limit: 40 },
  ]);
  if (!allowed) return { error: TOO_MANY_ATTEMPTS };
  const user = name ? await authenticate(typed, password) : null;
  if (!user) return { error: 'That username (or email) and password don’t match.' };
  // Only someone with the right password is told, so nobody can find out by guessing names.
  if (user === 'off') return { error: SWITCHED_OFF };
  clearAttempts(here);
  return { user };
}

/** Ten guesses in 15 minutes at a signed-in person's password, wherever on the site it's asked for. */
export const mayTryPassword = (userId: number): boolean => takeAttempt([{ key: `password:user:${userId}`, limit: 10 }]);

/** Ask someone who's already signed in for their password again. Returns why not, or null if it's right. */
export async function confirmPassword(userId: number, password: string): Promise<string | null> {
  if (!mayTryPassword(userId)) return TOO_MANY_ATTEMPTS;
  const row = sql('SELECT password_hash FROM users WHERE id = ?').get(userId) as { password_hash: string | null } | undefined;
  return row?.password_hash && (await verifyPassword(password, row.password_hash)) ? null : 'That password isn’t right.';
}

/** How long giving a password again lasts, for the admin actions that need it. */
export const PROOF_MINUTES = 10;
const PROOF_MS = PROOF_MINUTES * 60 * 1000;

/** Take a password for this sign-in, so its admin actions work for the next 10 minutes. Returns why not, or null. */
export async function proveSession(session: string, userId: number, password: string): Promise<string | null> {
  const problem = await confirmPassword(userId, password);
  if (problem) return problem;
  // The sign-in may have ended while the password was being checked.
  const done = sql('UPDATE sessions SET auth_at = ? WHERE id = ? AND user_id = ?').run(now(), session, userId);
  return done.changes ? null : 'You’ve been signed out. Please sign in again.';
}

/** Forget that proof before its 10 minutes are up. */
export function unproveSession(session: string): void {
  sql('UPDATE sessions SET auth_at = NULL WHERE id = ?').run(session);
}

/** When this sign-in's proof runs out, or null if it has none. */
export function provenUntil(session: string | null): number | null {
  const row = sql('SELECT auth_at FROM sessions WHERE id = ?').get(session ?? '') as { auth_at: number | null } | undefined;
  const until = (row?.auth_at ?? 0) + PROOF_MS;
  // The second check is for a server clock that was put back: proof never lasts longer than it should.
  return until > now() && until <= now() + PROOF_MS ? until : null;
}

export function getUser(id: number): User | null {
  const row = sql('SELECT * FROM users WHERE id = ?').get(id) as UserRow | undefined;
  return row ? toUser(row) : null;
}

/** Rename someone. Returns the name as saved, or why it can't be used. */
export function updateDisplayName(userId: number, raw: string): { name: string } | { error: string } {
  const name = normalizeDisplayName(raw);
  const error = displayNameError(name);
  if (error) return { error };
  sql('UPDATE users SET display_name = ? WHERE id = ? AND deleted_at IS NULL').run(name, userId);
  return { name };
}

/**
 * Save someone's own colours (null for Color Block). The theme must already be read with readThemeInput;
 * one that would leave cards or names hard to read is refused here too, whoever calls.
 */
export function setUserTheme(userId: number, theme: Theme | null): { theme: Theme | null } | { error: string } {
  const problem = checkTheme(theme).errors[0];
  if (problem) return { error: problem.message };
  sql('UPDATE users SET theme = ? WHERE id = ? AND is_bot = 0 AND deleted_at IS NULL').run(theme ? JSON.stringify(theme) : null, userId);
  return { theme };
}

export async function changePassword(userId: number, current: string, next: string): Promise<string | null> {
  const row = sql('SELECT * FROM users WHERE id = ?').get(userId) as UserRow | undefined;
  if (!row?.password_hash || !(await verifyPassword(current, row.password_hash))) return 'Your current password is incorrect.';
  const badPassword = passwordError(next);
  if (badPassword) return badPassword;
  const hash = await hashPassword(next);
  const problem = transaction(() => {
    // Only if it's still the password that was checked: it may have been reset, or the account shut, meanwhile.
    const done = sql('UPDATE users SET password_hash = ? WHERE id = ? AND password_hash = ?').run(hash, userId, row.password_hash);
    if (!done.changes) return 'Your password was just changed somewhere else. Please sign in again.';
    cancelWaysIn(userId);
    return null;
  });
  if (!problem) tellOwner(userId);
  return problem;
}

/** Choose a new password without the old one, just after signing in with an emailed code: that's how a forgotten one is replaced. */
export async function choosePassword(session: string | null, userId: number, next: string): Promise<string | null> {
  const badPassword = passwordError(next);
  if (badPassword) return badPassword;
  const late = `It’s been over 10 minutes since you signed in with a code. ${hasPassword(userId) ? 'Type your current password, or sign' : 'Sign'} out and back in with a new code.`;
  if (!codeFresh(session)) return late;
  const hash = await hashPassword(next);
  const problem = transaction(() => {
    if (!codeFresh(session)) return late;
    const done = sql(`UPDATE users AS u SET password_hash = ? WHERE u.id = ? AND ${USABLE} AND EXISTS (SELECT 1 FROM sessions s WHERE s.id = ? AND s.user_id = u.id)`).run(hash, userId, session);
    if (!done.changes) return 'You’ve been signed out. Please sign in again.';
    cancelWaysIn(userId);
    forgetCode(session);
    return null;
  });
  if (!problem) tellOwner(userId);
  return problem;
}

/**
 * A reset link or a code that's still out there would undo a change to someone's account, so each change cancels
 * them all. A code from the sign-up page isn't tied to an account, but it opens the one with that address: so call
 * this while the account still has it.
 */
export function cancelWaysIn(userId: number): void {
  sql('DELETE FROM password_resets WHERE user_id = ?').run(userId);
  sql('DELETE FROM email_codes WHERE user_id = ?').run(userId);
  sql("DELETE FROM email_codes WHERE purpose IN ('signup', 'new') AND lower(typed) = (SELECT email_key FROM users WHERE id = ?)").run(userId);
}

/** Someone who joined with an email may never have chosen a password. A code always works for them. */
export const hasPassword = (userId: number): boolean => !!sql('SELECT 1 FROM users WHERE id = ? AND password_hash IS NOT NULL').get(userId);

/** Their password has changed: tell them by email, if they've added one, in case it wasn't them. */
const tellOwner = (userId: number) =>
  sendNotice((sql('SELECT email FROM users WHERE id = ?').get(userId) as { email: string | null }).email, userId, 'password');

/** How long after signing in with a code (or a reset link) somebody can set a password or an address without the old password. */
const CODE_FRESH_MS = 10 * 60 * 1000;
export function codeFresh(session: string | null): boolean {
  const row = sql('SELECT code_at FROM sessions WHERE id = ?').get(session ?? '') as { code_at: number | null } | undefined;
  const age = now() - (row?.code_at ?? 0);
  return age >= 0 && age < CODE_FRESH_MS;
}
/** Once is enough. */
export function forgetCode(session: string | null): void {
  sql('UPDATE sessions SET code_at = NULL WHERE id = ?').run(session ?? '');
}

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

/**
 * Sign someone in. Every way in ends here, so this is where a switched-off or deleted account is
 * refused, whatever route forgot to ask. `proved`: they typed their password just now, which is only
 * kept for an admin. Nobody else has a use for it. `code`: they used an emailed code or a reset link instead.
 */
export function createSession(userId: number, { proved = false, code = false } = {}): { token: string; expires: Date } {
  const token = randomBytes(32).toString('base64url');
  const t = now();
  const expires = t + SESSION_DAYS * DAY;
  const made = sql(
    `INSERT INTO sessions (id, user_id, expires_at, auth_at, code_at)
       SELECT ?, u.id, ?, CASE WHEN u.is_admin = 1 THEN ? END, ? FROM users u WHERE u.id = ? AND ${USABLE}`,
  ).run(
    hashToken(token),
    expires,
    proved ? t : null,
    code ? t : null,
    userId,
  );
  if (!made.changes) throw new Error('That account can’t be signed in to.');
  sql('DELETE FROM sessions WHERE expires_at < ?').run(t);
  return { token, expires: new Date(expires) };
}

/** Look up a session, sliding its expiry forward when it's getting old. */
export function getSessionUser(token: string): { id: string; user: User; renewed: Date | null } | null {
  const id = hashToken(token);
  const row = sql(
    `SELECT u.*, s.expires_at AS expires_at FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.id = ? AND ${USABLE}`,
  ).get(id) as (UserRow & { expires_at: number }) | undefined;
  if (!row) return null;
  if (row.expires_at < now()) {
    sql('DELETE FROM sessions WHERE id = ?').run(id);
    return null;
  }
  let renewed: Date | null = null;
  if (row.expires_at - now() < (SESSION_DAYS / 2) * DAY) {
    const expires = now() + SESSION_DAYS * DAY;
    sql('UPDATE sessions SET expires_at = ? WHERE id = ?').run(expires, id);
    renewed = new Date(expires);
  }
  return { id, user: toUser(row), renewed };
}

/** Whether a sign-in (by its stored id) still works. For a live stream, which outlasts the request that opened it. */
export const sessionLive = (id: string): boolean =>
  !!sql(`SELECT 1 FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.id = ? AND s.expires_at >= ? AND ${USABLE}`).get(id, now());

export function deleteSession(token: string) {
  const id = hashToken(token);
  sql('DELETE FROM sessions WHERE id = ?').run(id);
  closeStreams((s) => s.session === id);
}

export function setSessionCookie(cookies: AstroCookies, token: string, expires: Date, secure: boolean) {
  cookies.set(SESSION_COOKIE, token, { path: '/', httpOnly: true, sameSite: 'lax', secure, expires });
}

// The rate limiter is in rate-limit.ts. Re-exported for anything (the sign-in tests, say) that imports it from here.
export { clearAttempts, takeAttempt, trackedAttemptKeys } from './rate-limit';

/** If SIGNUP_CODE is set, new accounts need it, so only people who have it can join. */
export const signupCodeRequired = () => !!process.env.SIGNUP_CODE;
export function signupCodeValid(code: string): boolean {
  const expected = process.env.SIGNUP_CODE;
  if (!expected) return true;
  const digest = (s: string) => createHash('sha256').update(s).digest();
  return timingSafeEqual(digest(code.trim()), digest(expected));
}

export const TERMS_REQUIRED = 'Please tick the box to agree to the Terms and the Privacy Policy.';

export interface SignupForm {
  username: string;
  displayName: string;
  password: string;
  confirmPassword: string;
  signupCode: string;
  /** The "I agree to the Terms and the Privacy Policy" box was ticked. */
  agreedToTerms: boolean;
}

export const SIGNUPS_PAUSED = 'New accounts are paused for now. Please try again another day.';
/** A site admin has paused new accounts (admin.ts). */
export const signupsPaused = (): boolean => !!sql("SELECT 1 FROM site_settings WHERE key = 'signups' AND value = 'paused'").get();

/** New accounts in a day: from one address (a whole house joining at once is fine), and on the whole site. */
const NEW_ACCOUNTS_PER_IP = 10;
const NEW_ACCOUNTS_A_DAY = 30;
export const ACCOUNTS_FULL = 'That’s a lot of new accounts for one day. Please try again tomorrow.';
const newToday = () => (sql('SELECT COUNT(*) AS n FROM users WHERE is_bot = 0 AND created_at > ?').get(now() - DAY) as { n: number }).n;
const newAccountKeys = (ip: string) => [
  { key: `signup:new:${ip}`, limit: NEW_ACCOUNTS_PER_IP, windowMs: DAY },
  { key: 'signup:new', limit: NEW_ACCOUNTS_A_DAY, windowMs: DAY },
];
/** Whether another account can be made today, without counting one: so nobody gets a code for nothing. */
export const roomForAccount = (ip: string): boolean => newToday() < NEW_ACCOUNTS_A_DAY && peekLimit(newAccountKeys(ip)).ok;
/** Count one more, or false if that's too many. In memory as well, so a burst all at once can't slip past. */
export const takeAccount = (ip: string): boolean => newToday() < NEW_ACCOUNTS_A_DAY && takeAttempt(newAccountKeys(ip));

/**
 * Whether /signup is the form with a username and a password. It's for a site that can't send email, and for a new
 * database's first account, which may need a name from ADMIN_USERNAMES. Everybody else joins by email (email.ts).
 */
export const usernameSignup = (): boolean => !emailOn() || !sql('SELECT 1 FROM users WHERE is_bot = 0').get();
/** Inside the caller's transaction, once a code has shown the address is theirs and nobody else has it. */
export function addEmailAccount(email: string, key: string, displayName: string, passwordHash: string | null): User {
  const t = now();
  const { lastInsertRowid } = sql(
    `INSERT INTO users (username, display_name, password_hash, created_at, terms_version, terms_accepted_at, email, email_key, email_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(`new:${randomBytes(8).toString('hex')}`, displayName, passwordHash, t, TERMS_VERSION, t, email, key, t);
  return getUser(Number(lastInsertRowid))!;
}

/**
 * An admin's name, on a site that already has accounts, with nobody using it: whoever signed up with it
 * would become an admin. A new database's first account may take it, or there'd never be an admin.
 */
const reservedForAdmin = (username: string) =>
  adminNames().includes(username.toLowerCase()) && !!sql('SELECT 1 FROM users WHERE is_bot = 0').get();

/**
 * Every sign-up check, in order: the fields, the terms box, the rate limit (only counted once the
 * form is otherwise fine), the invite code, the username, then how many accounts are new today. A new
 * account records the terms version it agreed to.
 */
export async function signUp(form: SignupForm, ip: string): Promise<{ user: User } | { error: string }> {
  if (signupsPaused()) return { error: SIGNUPS_PAUSED };
  if (!usernameSignup()) return { error: 'New accounts are made with an email address now.' };
  const fieldError = validateSignup(form.username, form.displayName, form.password);
  if (fieldError) return { error: fieldError };
  if (form.password !== form.confirmPassword) return { error: 'Those passwords don’t match.' };
  if (!form.agreedToTerms) return { error: TERMS_REQUIRED };
  if (!takeAttempt([{ key: `signup:ip:${ip}`, limit: 20 }])) {
    return { error: 'Too many sign-up attempts. Please wait a few minutes and try again.' };
  }
  if (!signupCodeValid(form.signupCode)) return { error: 'That invite code isn’t right.' };
  const taken = { error: 'That username is already taken.' };
  if (reservedForAdmin(form.username) || sql('SELECT 1 FROM users WHERE username = ?').get(form.username)) return taken;
  // Before the slow password work.
  if (!takeAccount(ip)) return { error: ACCOUNTS_FULL };
  const user = await createUser(form.username, form.displayName, form.password, TERMS_VERSION);
  if (!user) return taken;
  // A new database's first account, if it's an admin's name.
  return ensureAdmin() ? { user: getUser(user.id)! } : { user };
}

/** Record that someone agreed to the current Terms and Privacy Policy, and when. */
export function acceptTerms(userId: number) {
  sql('UPDATE users SET terms_version = ?, terms_accepted_at = ? WHERE id = ? AND is_bot = 0 AND deleted_at IS NULL').run(TERMS_VERSION, now(), userId);
}

/** Sign out every other session, e.g. after a password change. */
export function deleteOtherSessions(userId: number, keepToken: string | undefined) {
  endSessions(userId, keepToken ? hashToken(keepToken) : '');
}

/** Sign someone out everywhere, except perhaps one sign-in (by its stored id), open game tabs included. */
export function endSessions(userId: number, keep = '') {
  sql('DELETE FROM sessions WHERE user_id = ? AND id != ?').run(userId, keep);
  closeStreams((s) => s.userId === userId && s.session !== keep);
}

// ---------------------------------------------------------------------------
// Site admins and password reset links

/** The usernames in ADMIN_USERNAMES (comma-separated), in lower case. */
const adminNames = () =>
  (process.env.ADMIN_USERNAMES ?? '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

/** Whether someone runs the site: /admin, everyone's accounts, and backups. The role is in the database. */
export const isAdmin = (user: User | null | undefined): boolean => !!user && !user.isBot && user.isAdmin;

/**
 * If nobody runs the site, give the role to the accounts named in ADMIN_USERNAMES. That's only ever the case
 * on a new database, or one from before v11: an admin can't be switched off, deleted, or drop their own role.
 * Once somebody has it, the setting does nothing. True if this changed anything.
 */
export function ensureAdmin(): boolean {
  const names = adminNames();
  if (!names.length || sql('SELECT 1 FROM users WHERE is_admin = 1').get()) return false;
  let given = false;
  for (const name of names) {
    if (sql(`UPDATE users AS u SET is_admin = 1 WHERE u.username = ? AND ${USABLE}`).run(name).changes) given = true;
  }
  return given;
}

const RESET_HOURS = 24;

export interface CatSummary {
  id: number;
  /** bot-1 to bot-7. The admin page and routes pick a cat by this, never by display name or id. */
  username: string;
  displayName: string;
  avatarId: string | null;
}

type CatRow = { id: number; username: string; display_name: string; avatar_id: string | null };

const toCat = (r: CatRow): CatSummary => ({ id: r.id, username: r.username, displayName: r.display_name, avatarId: r.avatar_id });

/**
 * The cats, for the admin page. Only is_bot = 1: the dev-only long-name bots (is_bot = 2) are
 * computer players too, but they aren't cats and never get photos.
 */
export function listCats(): CatSummary[] {
  const rows = sql('SELECT id, username, display_name, avatar_id FROM users WHERE is_bot = 1 ORDER BY id').all() as CatRow[];
  return rows.map(toCat);
}

/** One cat by username (bot-3), or null for anyone else, so a person's account can never be picked by mistake. */
export function findCat(username: string): CatSummary | null {
  const row = sql('SELECT id, username, display_name, avatar_id FROM users WHERE username = ? AND is_bot = 1').get(username) as
    | CatRow
    | undefined;
  return row ? toCat(row) : null;
}

/** Make a one-time reset link for a usable account (valid 24 hours). Any older link for them stops working. */
export function createPasswordReset(userId: number, adminId: number): { token: string; user: User; expires: Date } | null {
  return transaction(() => {
    const row = sql(`SELECT u.* FROM users u WHERE u.id = ? AND ${USABLE}`).get(userId) as UserRow | undefined;
    if (!row) return null;
    const user = toUser(row);
    const token = randomBytes(32).toString('base64url');
    const t = now();
    const expires = t + RESET_HOURS * 60 * 60 * 1000;
    sql('DELETE FROM password_resets WHERE user_id = ? OR expires_at < ?').run(userId, t);
    sql('INSERT INTO password_resets (id, user_id, created_by, created_at, expires_at) VALUES (?, ?, ?, ?, ?)').run(
      hashToken(token),
      userId,
      adminId,
      t,
      expires,
    );
    return { token, user, expires: new Date(expires) };
  });
}

/** The account a reset link is for, if the link is still good. */
export function findPasswordReset(token: string): User | null {
  if (!token) return null;
  const row = sql(
    `SELECT u.* FROM password_resets r JOIN users u ON u.id = r.user_id WHERE r.id = ? AND r.expires_at > ? AND ${USABLE}`,
  ).get(hashToken(token), now()) as UserRow | undefined;
  return row ? toUser(row) : null;
}

/**
 * Use a reset link: set the new password, retire the link, and sign the account out everywhere.
 * Returns the account, or an error message.
 */
export async function redeemPasswordReset(token: string, password: string): Promise<User | string> {
  const badPassword = passwordError(password);
  if (badPassword) return badPassword;
  const hash = await hashPassword(password);
  const result = transaction(() => {
    const user = findPasswordReset(token);
    if (!user) return 'This reset link has expired or was already used. Ask for a new one.';
    sql('UPDATE users SET password_hash = ? WHERE id = ?').run(hash, user.id);
    cancelWaysIn(user.id);
    sql('DELETE FROM sessions WHERE user_id = ?').run(user.id);
    return user;
  });
  // Any game tabs still open on the old sign-ins.
  if (typeof result !== 'string') {
    endSessions(result.id);
    tellOwner(result.id);
  }
  return result;
}
