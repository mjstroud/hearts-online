import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { Resolver } from 'node:dns/promises';
import type { AstroCookies } from 'astro';
import { displayNameError, normalizeDisplayName } from '../names';
import { hasUsername } from '../usernames';
import {
  ACCOUNTS_FULL,
  SIGNUPS_PAUSED,
  SWITCHED_OFF,
  TERMS_REQUIRED,
  TOO_MANY_ATTEMPTS,
  USABLE,
  USERNAME_RE,
  type User,
  addEmailAccount,
  cancelWaysIn,
  codeFresh,
  confirmPassword,
  endSessions,
  forgetCode,
  getUser,
  hasPassword,
  hashPassword,
  passwordError,
  roomForAccount,
  signupCodeValid,
  signupsPaused,
  takeAccount,
} from './auth';
import { now, sql, transaction } from './db';
import { codeMail, emailOn, mailIsReal, roomFor, sendMail, sendNotice } from './mail';
import { type AttemptKey, takeAttempt } from './rate-limit';

/**
 * Email addresses, and the 6-digit codes that prove one is yours. There are no links to click: on an iPhone
 * they'd open Safari instead of the app, and some mail services open them first.
 *
 * A code lasts 10 minutes and 5 tries, works once, and only in the browser that asked for it: the browser
 * keeps a random token in a cookie, and the database keeps only hashes of both. An address is saved to an
 * account once its code has been typed, and never before.
 *
 * Nobody signed out is ever told whether an address has an account. To sign in, it gets the same page, just no
 * email. To sign up, every address gets the same email, and only its code shows whether there's an account.
 * (One thing shows: ten wrong passwords for a username, and then "too many" for an address, say the two belong
 * together. You'd have to have guessed the address already. See signIn in auth.ts.)
 */

const CODE_MS = 10 * 60 * 1000;
const CODE_TRIES = 5;
const DAY = 24 * 60 * 60 * 1000;
/** Before the first email has had a chance to arrive, a second one only makes the first one's code stop working. */
const AGAIN_MS = 30 * 1000;

export const CODE_COOKIE = 'hearts_code';
/** "Not now" on the games page. */
export const LATER_COOKIE = 'hearts_email_later';
export const LATER_DAYS = 30;

const sha = (s: string) => createHash('sha256').update(s).digest('hex');

/**
 * An address as typed, and the form it's matched by, or null if it isn't one. Plain ASCII only, checked before
 * lowercasing: a few other letters turn into ordinary ones, which would let one address pass for another.
 * Dots and plus signs count, so two people sharing a mailbox can use name+gran@.
 */
export function readEmail(raw: string): { email: string; key: string } | null {
  const email = raw.trim();
  if (email.length > 254) return null;
  const label = '[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?';
  if (!new RegExp(`^[A-Za-z0-9!#$%&'*+/=?^_\`{|}~.-]{1,64}@(?:${label}\\.)+[A-Za-z](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])$`).test(email)) return null;
  if (/^\.|\.\.|\.@/.test(email)) return null;
  return { email, key: email.toLowerCase() };
}

/** Whether a domain can receive email, so a typo is caught now. True when DNS can't say: the code is the real test. */
async function takesMail(domain: string): Promise<boolean> {
  if (!mailIsReal()) return true;
  const dns = new Resolver({ timeout: 2000, tries: 1 });
  try {
    // A lone "." means it takes none.
    return (await dns.resolveMx(domain)).some((mx) => mx.exchange && mx.exchange !== '.');
  } catch (err) {
    const { code } = err as { code?: string };
    if (code === 'ENOTFOUND') return false;
    if (code !== 'ENODATA') return true;
    // No mail records: mail goes to the address itself, if it has one.
    return dns.resolve4(domain).then(
      () => true,
      (e: { code?: string }) => e.code !== 'ENODATA' && e.code !== 'ENOTFOUND',
    );
  }
}

/** Someone's own address. Not part of User, so it can't end up in a game's view by accident. */
export const emailOf = (userId: number): string | null =>
  (sql('SELECT email FROM users WHERE id = ?').get(userId) as { email: string | null } | undefined)?.email ?? null;

/** What somebody signs in with, for a password manager to save: their username, or else their address. */
export const signInName = (user: User): string => (hasUsername(user.username) ? user.username : (emailOf(user.id) ?? ''));
/** Whose account this is, on pages only they see: "@gran", or their address. */
export const ownHandle = (user: User): string => (hasUsername(user.username) ? `@${user.username}` : (emailOf(user.id) ?? `account #${user.id}`));

// ---------------------------------------------------------------------------
// Codes

/** 'new' is a sign-up whose code was right: there's nothing left to type but a name. Its code_hash is empty. */
type Purpose = 'signin' | 'signup' | 'new' | 'add';
interface CodeRow {
  id: string;
  purpose: Purpose;
  typed: string;
  user_id: number | null;
  code_hash: string;
  tries: number;
  created_at: number;
  expires_at: number;
}
export interface NewCode {
  token: string;
  expires: Date;
}

export function setCodeCookie(cookies: AstroCookies, { token, expires }: NewCode, secure: boolean) {
  cookies.set(CODE_COOKIE, token, { path: '/', httpOnly: true, sameSite: 'lax', secure, expires });
}

/** Make a code, in place of any this browser already had. Another browser's code for the same person carries on. */
function makeCode(purpose: Exclude<Purpose, 'new'>, typed: string, userId: number | null, oldToken?: string): NewCode & { code: string } {
  const token = randomBytes(32).toString('base64url');
  const code = String(randomInt(1_000_000)).padStart(6, '0');
  const t = now();
  transaction(() => {
    sql('DELETE FROM email_codes WHERE id = ? OR expires_at < ?').run(sha(oldToken ?? ''), t);
    sql('INSERT INTO email_codes (id, purpose, typed, user_id, code_hash, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
      sha(token),
      purpose,
      typed,
      userId,
      sha(`${token}:${code}`),
      t,
      t + CODE_MS,
    );
  });
  return { token, code, expires: new Date(t + CODE_MS) };
}

const find = (token: string | undefined, purpose: Purpose) =>
  token
    ? (sql('SELECT * FROM email_codes WHERE id = ? AND purpose = ? AND expires_at > ?').get(sha(token), purpose, now()) as CodeRow | undefined)
    : undefined;

/** The code this browser is waiting to type, if it has asked for one: what to show, and whether it's too soon for another. */
export function waitingCode(token: string | undefined, purpose: Exclude<Purpose, 'new'>, userId?: number): { typed: string; tooSoon: boolean } | null {
  const row = find(token, purpose);
  // Somebody else's, asked for before they signed out of this browser.
  if (!row || (purpose === 'add' && row.user_id !== userId)) return null;
  return { typed: row.typed, tooSoon: row.created_at > now() - AGAIN_MS };
}
export const TOO_SOON = 'It can take a minute to arrive. Give it a moment, then try again.';

export interface CodeProblem {
  error: string;
  /** That code can't work any more, so there's no point in offering the box again. */
  over: boolean;
}
const EXPIRED: CodeProblem = { error: 'That code has run out. Ask for a new one.', over: true };

/** Check a typed code, once, inside the caller's transaction. The row it was for, or what's wrong. Right or used up, it's gone. */
function tryCode(token: string | undefined, purpose: Exclude<Purpose, 'new'>, typed: string, userId?: number): CodeRow | CodeProblem {
  const row = find(token, purpose);
  if (!row || (purpose === 'add' && row.user_id !== userId)) return EXPIRED;
  const digits = typed.replace(/[\s-]/g, '');
  // Not a guess, so it costs nothing.
  if (!/^\d{6}$/.test(digits)) return { error: 'The code is 6 digits, from the newest email.', over: false };
  const right = timingSafeEqual(Buffer.from(sha(`${token}:${digits}`)), Buffer.from(row.code_hash));
  const left = CODE_TRIES - row.tries - 1;
  if (right || left <= 0) sql('DELETE FROM email_codes WHERE id = ?').run(row.id);
  else sql('UPDATE email_codes SET tries = tries + 1 WHERE id = ?').run(row.id);
  if (right) return row;
  return left > 0
    ? { error: `That code isn’t right. ${left} ${left === 1 ? 'try' : 'tries'} left. Use the newest email.`, over: false }
    : { error: 'That’s too many wrong codes. Ask for a new one.', over: true };
}

const twice = (key: string, soon: number, day: number): AttemptKey[] => [
  { key, limit: soon },
  { key: `${key}:day`, limit: day, windowMs: DAY },
];
/** How often one place can ask for a code, to sign in or to sign up: a houseful in one evening, but only two thirds of either's day. */
const askedFrom = (ip: string) => twice(`code:ip:${ip}`, 15, 20);
const DAY_FULL = 'We’ve sent all the email we can for today. Use your password, or ask whoever runs the site for a reset link.';

// ---------------------------------------------------------------------------
// Signing in

/**
 * Ask for a code to sign in with, by email address or username. The answer is the same whether or not there's
 * an account, and is given before anything is sent, so neither the words nor the time it takes says which.
 */
export function askToSignIn(typed: string, ip: string, oldToken?: string): NewCode | { error: string } {
  if (!emailOn()) return { error: 'This site can’t send email at the moment. Use your password, or ask whoever runs the site for a reset link.' };
  const text = typed.trim().slice(0, 254);
  const address = readEmail(text);
  if (!address && !USERNAME_RE.test(text)) return { error: 'Type the email address on your account, or your username.' };
  // Hashed, so an address isn't sitting in the server's memory.
  const asked = sha(address?.key ?? text.toLowerCase());
  // Mostly by address and place together, or a stranger could keep somebody without a password out all day.
  if (!takeAttempt([...askedFrom(ip), ...twice(`code:for:${asked}:${ip}`, 3, 8), ...twice(`code:for:${asked}`, 6, 15)])) return { error: TOO_MANY_ATTEMPTS };
  // Before looking anybody up, so it's the same for everyone.
  if (!roomFor('signin')) return { error: DAY_FULL };

  const row = sql(`SELECT u.id, u.email FROM users u WHERE ${address ? 'u.email_key' : 'u.username'} = ? AND u.email IS NOT NULL AND ${USABLE}`).get(
    address?.key ?? text,
  ) as { id: number; email: string } | undefined;
  const { code, ...made } = makeCode('signin', text, row?.id ?? null, oldToken);
  // An account can be asked for by address and by username, so it has a limit of its own. Going over it is kept
  // quiet: saying so would show that the two belong together.
  if (row && takeAttempt(twice(`code:user:${row.id}`, 5, 15))) {
    setImmediate(() => void sendMail('signin', row.id, codeMail(row.email, code, 'signin')));
  }
  return made;
}

/** The account a sign-in code opens. The caller makes the session. */
export function signInWithCode(token: string | undefined, typed: string, ip: string): { user: User } | CodeProblem {
  if (!takeAttempt([{ key: `code:try:${ip}`, limit: 40 }])) return { error: TOO_MANY_ATTEMPTS, over: false };
  return transaction(() => {
    const row = tryCode(token, 'signin', typed);
    if ('error' in row) return row;
    // Nobody's address, or an account that's been shut since: createSession would refuse it too.
    const usable = sql(`SELECT u.id FROM users u WHERE u.id = ? AND ${USABLE}`).get(row.user_id) as { id: number } | undefined;
    return usable ? { user: getUser(usable.id)! } : EXPIRED;
  });
}

// ---------------------------------------------------------------------------
// Signing up
//
// An address, then its code, then a name and a password if they want one. Nothing is made until the end, and each step checks again: the site may
// have been paused, or the address taken, while they were reading their email.

const NAME_MS = 30 * 60 * 1000;
const GONE = 'That took a little too long, or it’s already done. Try signing in with your email, or start again.';

/** Why nobody can sign up just now, or null. The same for everybody, so it's asked before anything else. */
export function joinProblem(ip: string): string | null {
  if (signupsPaused()) return SIGNUPS_PAUSED;
  if (!emailOn()) return 'This site can’t send email at the moment.';
  if (!roomForAccount(ip)) return ACCOUNTS_FULL;
  return roomFor('signup') ? null : 'We’ve sent all the email we can for today. Please try again tomorrow.';
}

/** Ask for a code to sign up with. It goes to any address, and says the same whether or not that has an account. */
export async function askToJoin(typed: string, inviteCode: string, ip: string, oldToken?: string): Promise<NewCode | { error: string }> {
  const problem = joinProblem(ip);
  if (problem) return { error: problem };
  const address = readEmail(typed);
  if (!address) return { error: 'That doesn’t look like an email address.' };
  // Counted before the invite code is looked at, so that can't be guessed at will.
  if (!takeAttempt(askedFrom(ip))) return { error: TOO_MANY_ATTEMPTS };
  if (!signupCodeValid(inviteCode)) return { error: 'That invite code isn’t right.' };
  return sendTo('signup', address.email, null, oldToken);
}

/** Another email for a sign-up that's waiting for its code. The invite code was right the first time. */
export async function joinAgain(token: string | undefined, ip: string): Promise<NewCode | { error: string }> {
  const waiting = waitingCode(token, 'signup');
  if (!waiting) return { error: EXPIRED.error };
  if (waiting.tooSoon) return { error: TOO_SOON };
  const problem = joinProblem(ip);
  if (problem) return { error: problem };
  if (!takeAttempt(askedFrom(ip))) return { error: TOO_MANY_ATTEMPTS };
  return sendTo('signup', waiting.typed, null, token);
}

/** Whoever has an address already, for somebody who has shown it's theirs. */
const holderOf = (email: string) =>
  sql('SELECT id, display_name, disabled_at FROM users WHERE email_key = ? AND deleted_at IS NULL').get(email.toLowerCase()) as
    | { id: number; display_name: string; disabled_at: number | null }
    | undefined;

/** Where this browser is in signing up, so a page that's opened again comes back to it. Null: at the start. */
export type JoinStep =
  | { step: 'code'; email: string; tooSoon: boolean }
  /** Nobody has the address: choose a name. */
  | { step: 'name'; email: string }
  /** Somebody has: it may be them, or somebody they share a mailbox with. */
  | { step: 'account'; email: string; name: string };
export function joinStep(token: string | undefined): JoinStep | null {
  const waiting = waitingCode(token, 'signup');
  if (waiting) return { step: 'code', email: waiting.typed, tooSoon: waiting.tooSoon };
  const row = find(token, 'new');
  if (!row) return null;
  const holder = holderOf(row.typed);
  return holder ? { step: 'account', email: row.typed, name: holder.display_name } : { step: 'name', email: row.typed };
}

/** The code from the email. Right, it leaves 30 minutes to choose a name, in this browser only: send its cookie again. */
export function checkJoinCode(token: string | undefined, typed: string, ip: string): NewCode | CodeProblem {
  if (!takeAttempt([{ key: `code:try:${ip}`, limit: 40 }])) return { error: TOO_MANY_ATTEMPTS, over: false };
  return transaction((): NewCode | CodeProblem => {
    const row = tryCode(token, 'signup', typed);
    if ('error' in row) return row;
    // Said only now, to somebody who has shown the address is theirs.
    if (holderOf(row.typed)?.disabled_at) return { error: SWITCHED_OFF, over: true };
    const t = now();
    sql("INSERT INTO email_codes (id, purpose, typed, user_id, code_hash, created_at, expires_at) VALUES (?, 'new', ?, NULL, '', ?, ?)").run(row.id, row.typed, t, t + NAME_MS);
    return { token: token!, expires: new Date(t + NAME_MS) };
  });
}

/** Start again with another address. */
export function dropJoin(token: string | undefined): void {
  sql("DELETE FROM email_codes WHERE id = ? AND purpose IN ('signup', 'new')").run(sha(token ?? ''));
}

/** "Carry on as Gran": sign in to the account that has the address. Whatever would cancel a code cancels this too. */
export function joinAsHolder(token: string | undefined): { user: User } | { error: string } {
  return transaction(() => {
    const row = find(token, 'new');
    const holder = row && holderOf(row.typed);
    if (!holder) return { error: GONE };
    dropJoin(token);
    return holder.disabled_at === null ? { user: getUser(holder.id)! } : { error: SWITCHED_OFF };
  });
}

/** Make the account. The caller makes the session. The password is '' for none: a code always gets them in. */
export async function finishJoining(token: string | undefined, rawName: string, agreed: boolean, ip: string, password = ''): Promise<{ user: User } | { error: string }> {
  const name = normalizeDisplayName(rawName);
  const nameProblem = displayNameError(name);
  if (nameProblem) return { error: nameProblem };
  if (!agreed) return { error: TERMS_REQUIRED };
  const badPassword = password && passwordError(password);
  if (badPassword) return { error: badPassword };
  // Hashing is slow on purpose, so it's only for somebody whose code was right, and not over and over.
  if (password && !find(token, 'new')) return { error: GONE };
  if (password && !takeAttempt([{ key: `signup:ip:${ip}`, limit: 20 }])) return { error: TOO_MANY_ATTEMPTS };
  const hash = password ? await hashPassword(password) : null;
  return transaction((): { user: User } | { error: string } => {
    const row = find(token, 'new');
    if (!row) return { error: GONE };
    if (signupsPaused()) return { error: SIGNUPS_PAUSED };
    // Taken since, perhaps by them on another device. The page now offers to carry on as that account.
    if (holderOf(row.typed)) return { error: 'That address has an account now.' };
    if (!takeAccount(ip)) return { error: ACCOUNTS_FULL };
    const { email, key } = readEmail(row.typed)!;
    const user = addEmailAccount(email, key, name, hash);
    // This one, and any other browser's for the same address.
    cancelWaysIn(user.id);
    return { user };
  });
}

// ---------------------------------------------------------------------------
// Your own address

/** For somebody with no password, more than 10 minutes after their code. */
export const NEEDS_CODE =
  'First sign out and back in with a new code, then do this within 10 minutes. If you can’t get into that mailbox any more, stay signed in and ask whoever runs the site for a reset link.';
/** The same, unless signing out now would leave them with no way back in. */
export const needsCode = (): string =>
  emailOn() && roomFor('signin') ? NEEDS_CODE : 'This site can’t email a code just now, so stay signed in and try another day, or ask whoever runs the site for a reset link.';

/**
 * Ask for a code to add an address, or change it. Whoever does this can sign in as you from then on, so it
 * takes your password, unless you came in moments ago with a code or a reset link.
 */
export async function askToAdd(
  user: User,
  session: string | null,
  typed: string,
  password: string,
  oldToken?: string,
): Promise<NewCode | { error: string }> {
  if (!emailOn()) return { error: 'This site can’t send email at the moment.' };
  const address = readEmail(typed);
  if (!address) return { error: 'That doesn’t look like an email address.' };
  if (address.key === emailOf(user.id)?.toLowerCase()) return { error: 'That’s already the address on your account.' };
  if (!codeFresh(session)) {
    if (!hasPassword(user.id)) return { error: needsCode() };
    const problem = await confirmPassword(user.id, password);
    if (problem) return { error: problem };
  }
  return sendToAdd(user, address.email, oldToken);
}

async function sendToAdd(user: User, email: string, oldToken?: string): Promise<NewCode | { error: string }> {
  if (!takeAttempt(twice(`code:add:${user.id}`, 5, 5))) return { error: TOO_MANY_ATTEMPTS };
  return sendTo('add', email, user.id, oldToken);
}

/** Send a code to an address somebody typed, and say so if it couldn't go. Every address gets the same treatment, so that tells nobody anything. */
async function sendTo(purpose: 'add' | 'signup', email: string, userId: number | null, oldToken?: string): Promise<NewCode | { error: string }> {
  if (!(await takesMail(email.split('@')[1]))) return { error: 'That address can’t receive email. Check the part after the @.' };
  // Whoever is asking: anyone can type anyone's address here, and a few of them could fill a stranger's inbox.
  if (!takeAttempt(twice(`code:to:${sha(email.toLowerCase())}`, 3, 5))) return { error: TOO_MANY_ATTEMPTS };
  const { code, ...made } = makeCode(purpose, email, userId);
  const problem = await sendMail(purpose, userId, codeMail(email, code, purpose));
  // Only now, so if this one didn't go, the last one they were sent still works.
  sql('DELETE FROM email_codes WHERE id = ?').run(sha(problem ? made.token : (oldToken ?? '')));
  if (!problem) return made;
  if (problem === 'day_full') return { error: 'We’ve sent all the email we can for today. Please try again tomorrow.' };
  if (problem === 'not_on_dev_list') return { error: 'The dev site only writes to the addresses in EMAIL_ALLOW.' };
  return { error: 'We couldn’t send that email. Please try again in a few minutes.' };
}

/** Another email for a change that's already waiting for its code, so the password isn't needed again. */
export async function addAgain(user: User, token: string | undefined): Promise<NewCode | { error: string }> {
  const waiting = waitingCode(token, 'add', user.id);
  if (!waiting) return { error: EXPIRED.error };
  if (waiting.tooSoon) return { error: TOO_SOON };
  return sendToAdd(user, waiting.typed, token);
}

/**
 * Save the address its code was sent to. Changing one signs out your other devices and tells the old address;
 * adding the first one changes nothing else.
 */
export function confirmAddress(user: User, session: string | null, token: string | undefined, typed: string): { email: string } | CodeProblem {
  if (!takeAttempt([{ key: `code:try:user:${user.id}`, limit: 40 }])) return { error: TOO_MANY_ATTEMPTS, over: false };
  const old = emailOf(user.id);
  const result = transaction((): { email: string } | CodeProblem => {
    const row = tryCode(token, 'add', typed, user.id);
    if ('error' in row) return row;
    const { email, key } = readEmail(row.typed)!;
    // Said only now, to someone who has shown the address is theirs.
    const holder = sql('SELECT display_name, username FROM users WHERE email_key = ? AND id != ?').get(key, user.id) as
      | { display_name: string; username: string }
      | undefined;
    if (holder && !hasUsername(holder.username)) {
      // Most likely their own, made by mistake: somebody who already played, and signed up again with an email.
      return {
        error: `That address already has an account of its own, called ${holder.display_name}. If you made it by mistake, ask whoever runs the site to delete it, then add the address here.`,
        over: true,
      };
    }
    if (holder) {
      // With the username, because it may be a second account of their own, under the same name.
      return {
        error: `That address is already on ${holder.display_name}’s account (@${holder.username}). Each person needs their own. You can keep signing in as you do now.`,
        over: true,
      };
    }
    const done = sql(`UPDATE users AS u SET email = ?, email_key = ?, email_at = ? WHERE u.id = ? AND ${USABLE}`).run(email, key, now(), user.id);
    if (!done.changes) return EXPIRED;
    cancelWaysIn(user.id);
    forgetCode(session);
    return { email };
  });
  if ('email' in result && old) {
    endSessions(user.id, session ?? '');
    sendNotice(old, user.id, 'moved');
  }
  return result;
}

/**
 * Take your own address off your account again. You can still sign in with your username and password. Your other
 * devices are signed out: if the address was somebody else's doing, they may be in already.
 */
export async function removeAddress(user: User, session: string | null, password: string): Promise<string | null> {
  const old = emailOf(user.id);
  if (!old) return 'There’s no address on your account.';
  if (!hasUsername(user.username)) return KEEP_ADDRESS;
  const problem = await confirmPassword(user.id, password);
  if (problem) return problem;
  transaction(() => {
    clearAddress(user.id);
    forgetCode(session);
  });
  endSessions(user.id, session ?? '');
  sendNotice(old, user.id, 'removed');
  return null;
}

/** An account made with an email has nothing else to sign in with. */
const KEEP_ADDRESS = 'Your email is how you sign in, so it can’t be taken off. You can change it to another one.';

/** Inside the caller's transaction. Only for an account with a username to go back to. */
export function clearAddress(userId: number): void {
  // First, while the account still has the address: a code from the sign-up page goes by that.
  cancelWaysIn(userId);
  sql('UPDATE users SET email = NULL, email_key = NULL, email_at = NULL WHERE id = ?').run(userId);
}
