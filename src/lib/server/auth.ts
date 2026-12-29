import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import type { AstroCookies } from 'astro';
import { displayNameError, normalizeDisplayName } from '../names';
import { TERMS_VERSION } from '../terms';
import { type Theme, checkTheme, parseTheme } from '../themes';
import { now, sql, transaction } from './db';
import { clearAttempts, takeAttempt } from './rate-limit';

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
});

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

export function validateSignup(username: string, displayName: string, password: string): string | null {
  if (!USERNAME_RE.test(username)) return 'Usernames are 3–24 letters, numbers, dots, dashes or underscores.';
  if (/^bot-\d+$/i.test(username)) return 'That username is taken.';
  const nameError = displayNameError(normalizeDisplayName(displayName));
  if (nameError) return nameError;
  if (password.length < 8) return 'Passwords need at least 8 characters.';
  if (password.length > 200) return 'That password is too long.';
  return null;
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
    return { id: Number(res.lastInsertRowid), username, displayName, isBot: false, avatarId: null, termsVersion, theme: null };
  } catch {
    return null; // lost a race for the same username
  }
}

// Dummy hash so failed lookups take as long as real ones.
const DUMMY_HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA==$' + Buffer.alloc(64).toString('base64');

export async function authenticate(username: string, password: string): Promise<User | null> {
  const row = sql('SELECT * FROM users WHERE username = ? AND is_bot = 0').get(username) as UserRow | undefined;
  const ok = await verifyPassword(password, row?.password_hash ?? DUMMY_HASH);
  return ok && row ? toUser(row) : null;
}

export const TOO_MANY_ATTEMPTS = 'Too many attempts. Please wait a few minutes and try again.';

/**
 * Sign-in, limits included. Wrong guesses count against the name from that one address, so a stranger
 * can't lock someone out of their own account from elsewhere. The name also has a much higher limit of
 * its own, to slow down guessing spread over many addresses.
 */
export async function signIn(username: string, password: string, ip: string): Promise<{ user: User } | { error: string }> {
  // Only real-looking usernames get their own counters, so junk can't pile up in memory.
  const name = USERNAME_RE.test(username) ? username.toLowerCase() : null;
  const here = `login:user:${name}:ip:${ip}`;
  const allowed = takeAttempt([
    ...(name ? [{ key: here, limit: 10 }, { key: `login:user:${name}`, limit: 50 }] : []),
    { key: `login:ip:${ip}`, limit: 40 },
  ]);
  if (!allowed) return { error: TOO_MANY_ATTEMPTS };
  const user = name ? await authenticate(username, password) : null;
  if (!user) return { error: 'That username and password don’t match.' };
  clearAttempts(here);
  return { user };
}

/** Ask someone who's already signed in for their password again. Returns why not, or null if it's right. */
export async function confirmPassword(userId: number, password: string): Promise<string | null> {
  if (!takeAttempt([{ key: `password:user:${userId}`, limit: 10 }])) return TOO_MANY_ATTEMPTS;
  const row = sql('SELECT password_hash FROM users WHERE id = ?').get(userId) as { password_hash: string | null } | undefined;
  return row?.password_hash && (await verifyPassword(password, row.password_hash)) ? null : 'That password isn’t right.';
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
  sql('UPDATE users SET display_name = ? WHERE id = ?').run(name, userId);
  return { name };
}

/**
 * Save someone's own colours (null for Color Block). The theme must already be read with readThemeInput;
 * one that would leave cards or names hard to read is refused here too, whoever calls.
 */
export function setUserTheme(userId: number, theme: Theme | null): { theme: Theme | null } | { error: string } {
  const problem = checkTheme(theme).errors[0];
  if (problem) return { error: problem.message };
  sql('UPDATE users SET theme = ? WHERE id = ? AND is_bot = 0').run(theme ? JSON.stringify(theme) : null, userId);
  return { theme };
}

export async function changePassword(userId: number, current: string, next: string): Promise<string | null> {
  const row = sql('SELECT * FROM users WHERE id = ?').get(userId) as UserRow | undefined;
  if (!row?.password_hash || !(await verifyPassword(current, row.password_hash))) return 'Your current password is incorrect.';
  if (next.length < 8 || next.length > 200) return 'Passwords need at least 8 characters.';
  const hash = await hashPassword(next);
  transaction(() => {
    sql('UPDATE users SET password_hash = ? WHERE id = ?').run(hash, userId);
    // A reset link that's still out there would undo this change.
    sql('DELETE FROM password_resets WHERE user_id = ?').run(userId);
  });
  return null;
}

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

export function createSession(userId: number): { token: string; expires: Date } {
  const token = randomBytes(32).toString('base64url');
  const expires = now() + SESSION_DAYS * DAY;
  sql('INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)').run(hashToken(token), userId, expires);
  sql('DELETE FROM sessions WHERE expires_at < ?').run(now());
  return { token, expires: new Date(expires) };
}

/** Look up a session, sliding its expiry forward when it's getting old. */
export function getSessionUser(token: string): { user: User; renewed: Date | null } | null {
  const id = hashToken(token);
  const row = sql(
    'SELECT u.*, s.expires_at AS expires_at FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.id = ?',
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
  return { user: toUser(row), renewed };
}

export function deleteSession(token: string) {
  sql('DELETE FROM sessions WHERE id = ?').run(hashToken(token));
}

export function setSessionCookie(cookies: AstroCookies, token: string, expires: Date, secure: boolean) {
  cookies.set(SESSION_COOKIE, token, { path: '/', httpOnly: true, sameSite: 'lax', secure, expires });
}

// The rate limiter is in rate-limit.ts. Re-exported for anything (the sign-in tests, say) that imports it from here.
export { clearAttempts, takeAttempt, trackedAttemptKeys } from './rate-limit';

/** If SIGNUP_CODE is set, new accounts need it (keeps the site family-only). */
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

/** New accounts in a day: from one address (a whole house joining at once is fine), and on the whole site. */
const NEW_ACCOUNTS_PER_IP = 10;
const NEW_ACCOUNTS_A_DAY = 30;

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
  const fieldError = validateSignup(form.username, form.displayName, form.password);
  if (fieldError) return { error: fieldError };
  if (form.password !== form.confirmPassword) return { error: 'Those passwords don’t match.' };
  if (!form.agreedToTerms) return { error: TERMS_REQUIRED };
  if (!takeAttempt([{ key: `signup:ip:${ip}`, limit: 20 }])) {
    return { error: 'Too many sign-up attempts. Please wait a few minutes and try again.' };
  }
  if (!signupCodeValid(form.signupCode)) return { error: 'That family invite code isn’t right.' };
  const taken = { error: 'That username is already taken.' };
  if (reservedForAdmin(form.username) || sql('SELECT 1 FROM users WHERE username = ?').get(form.username)) return taken;
  const { n } = sql('SELECT COUNT(*) AS n FROM users WHERE is_bot = 0 AND created_at > ?').get(now() - DAY) as { n: number };
  // Counted in memory as well, before the slow password work, so a burst all at once can't slip past.
  const allowed = takeAttempt([
    { key: `signup:new:${ip}`, limit: NEW_ACCOUNTS_PER_IP, windowMs: DAY },
    { key: 'signup:new', limit: NEW_ACCOUNTS_A_DAY, windowMs: DAY },
  ]);
  if (n >= NEW_ACCOUNTS_A_DAY || !allowed) {
    return { error: 'That’s a lot of new accounts for one day. Please try again tomorrow.' };
  }
  const user = await createUser(form.username, form.displayName, form.password, TERMS_VERSION);
  return user ? { user } : taken;
}

/** Record that someone agreed to the current Terms and Privacy Policy, and when. */
export function acceptTerms(userId: number) {
  sql('UPDATE users SET terms_version = ?, terms_accepted_at = ? WHERE id = ? AND is_bot = 0').run(TERMS_VERSION, now(), userId);
}

/** Sign out every other session, e.g. after a password change. */
export function deleteOtherSessions(userId: number, keepToken: string | undefined) {
  sql('DELETE FROM sessions WHERE user_id = ? AND id != ?').run(userId, keepToken ? hashToken(keepToken) : '');
}

// ---------------------------------------------------------------------------
// Site admins and password reset links

/** The usernames in ADMIN_USERNAMES (comma-separated), in lower case. */
const adminNames = () =>
  (process.env.ADMIN_USERNAMES ?? '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

/** Accounts named in ADMIN_USERNAMES run the site: /admin, reset links for anyone, and backups. */
export function isAdmin(user: User | null | undefined): boolean {
  return !!user && !user.isBot && adminNames().includes(user.username.toLowerCase());
}

const RESET_HOURS = 24;

export interface AccountSummary {
  id: number;
  username: string;
  displayName: string;
  createdAt: number;
  /** Signed-in devices right now. */
  sessions: number;
  /** When the newest unused reset link expires, if there is one. */
  resetUntil: number | null;
  avatarId: string | null;
}

export function listAccounts(): AccountSummary[] {
  const t = now();
  const rows = sql(
    `SELECT u.id, u.username, u.display_name, u.created_at, u.avatar_id,
       (SELECT COUNT(*) FROM sessions s WHERE s.user_id = u.id AND s.expires_at > ?) AS sessions,
       (SELECT MAX(r.expires_at) FROM password_resets r WHERE r.user_id = u.id AND r.expires_at > ?) AS reset_until
     FROM users u WHERE u.is_bot = 0 ORDER BY u.username COLLATE NOCASE`,
  ).all(t, t) as {
    id: number;
    username: string;
    display_name: string;
    created_at: number;
    avatar_id: string | null;
    sessions: number;
    reset_until: number | null;
  }[];
  return rows.map((r) => ({
    id: r.id,
    username: r.username,
    displayName: r.display_name,
    createdAt: r.created_at,
    sessions: r.sessions,
    resetUntil: r.reset_until,
    avatarId: r.avatar_id,
  }));
}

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

/** Make a one-time reset link for a person's account (valid 24 hours). Any older link for them stops working. */
export function createPasswordReset(userId: number, adminId: number): { token: string; user: User; expires: Date } | null {
  return transaction(() => {
    const user = getUser(userId);
    if (!user || user.isBot) return null;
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
    'SELECT u.* FROM password_resets r JOIN users u ON u.id = r.user_id WHERE r.id = ? AND r.expires_at > ? AND u.is_bot = 0',
  ).get(hashToken(token), now()) as UserRow | undefined;
  return row ? toUser(row) : null;
}

/**
 * Use a reset link: set the new password, retire the link, and sign the account out everywhere.
 * Returns the account, or an error message.
 */
export async function redeemPasswordReset(token: string, password: string): Promise<User | string> {
  if (password.length < 8) return 'Passwords need at least 8 characters.';
  if (password.length > 200) return 'That password is too long.';
  const hash = await hashPassword(password);
  return transaction(() => {
    const user = findPasswordReset(token);
    if (!user) return 'This reset link has expired or was already used. Ask for a new one.';
    sql('UPDATE users SET password_hash = ? WHERE id = ?').run(hash, user.id);
    sql('DELETE FROM password_resets WHERE user_id = ?').run(user.id);
    sql('DELETE FROM sessions WHERE user_id = ?').run(user.id);
    return user;
  });
}
