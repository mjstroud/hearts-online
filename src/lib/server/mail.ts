import { randomUUID } from 'node:crypto';
import { SITE_NAME } from '../ui';
import { CONTACT_EMAIL } from '../terms';
import { now, sql } from './db';
import { isDevSite } from './env';

/**
 * The only place that sends email. It goes through Resend: to change service, rewrite post().
 *
 * What's sent never holds anything a player typed, such as a name, so nobody can use the site to write to
 * somebody else. An address or a code is never logged.
 */

export type MailKind = 'signin' | 'signup' | 'add' | 'notice';
export interface Mail {
  to: string;
  subject: string;
  /** Plain paragraphs. The HTML version is made from them. */
  lines: string[];
  /** A code to show large, after the first paragraph. */
  code?: string;
}

/**
 * How many of each kind are sent in 24 hours, inside Resend's free 100 a day. Apart, so signing in still
 * works when somebody has used up the others.
 */
export const MAIL_A_DAY: Record<MailKind, number> = { signin: 30, signup: 30, add: 20, notice: 10 };
const DAY = 24 * 60 * 60 * 1000;

/** Local development has no key, so it prints instead of sending. Anywhere else without one, email is off. */
const printed = () => import.meta.env.DEV && !process.env.RESEND_API_KEY;
/** Whether the site can send email at all. Without it, nobody is asked for an address or offered a code. */
export const emailOn = (): boolean => printed() || !!(process.env.RESEND_API_KEY && process.env.EMAIL_FROM);

/** Only what was really handed over counts, so failed or refused ones never use up the day. */
export const mailToday = (kind: MailKind): number =>
  (sql('SELECT COUNT(*) AS n FROM email_log WHERE kind = ? AND at > ? AND (error IS NULL OR error = ?)').get(kind, now() - DAY, SENDING) as { n: number }).n;
export const roomFor = (kind: MailKind): boolean => mailToday(kind) < MAIL_A_DAY[kind];

const SENDING = 'sending';
/** EMAIL_API_URL is for scripts/security-check.mjs, which stands in for Resend and reads what it's sent. */
const apiUrl = () => process.env.EMAIL_API_URL || 'https://api.resend.com/emails';
export const mailIsReal = (): boolean => !printed() && !process.env.EMAIL_API_URL;

/**
 * The dev site shares Resend's daily limit and its list of bad addresses with the real one, so it only writes to
 * these. With you@example.com on the list, you+anything@example.com is fine too, for trying out new accounts.
 */
function onDevList(to: string): boolean {
  if (!isDevSite()) return true;
  const list = (process.env.EMAIL_ALLOW ?? '').split(',').map((s) => s.trim().toLowerCase());
  const address = to.toLowerCase();
  return list.includes(address) || list.includes(address.replace(/\+[^@]*@/, '@'));
}

const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
function html({ lines, code }: Mail): string {
  const p = (s: string) => `<p style="margin:0 0 16px">${escape(s)}</p>`;
  const big = code ? `<p style="margin:0 0 16px;font-size:32px;font-weight:700;letter-spacing:6px">${code}</p>` : '';
  return `<div style="font:16px/1.5 system-ui,sans-serif;max-width:480px">${p(lines[0])}${big}${lines.slice(1).map(p).join('')}</div>`;
}

/** One request to Resend. Null once it's been handed over, or a short reason why not. */
async function post(mail: Mail, key: string): Promise<string | null> {
  const { to, subject, lines, code } = mail;
  let res: Response;
  try {
    res = await fetch(apiUrl(), {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
        'Content-Type': 'application/json',
        'User-Agent': 'shoot-the-sun',
        // The same for a second try, so nobody gets the email twice.
        'Idempotency-Key': key,
      },
      body: JSON.stringify({
        from: process.env.EMAIL_FROM,
        to,
        subject,
        text: [lines[0], ...(code ? [code] : []), ...lines.slice(1)].join('\n\n'),
        html: html(mail),
        ...(CONTACT_EMAIL && { reply_to: CONTACT_EMAIL }),
      }),
      signal: AbortSignal.timeout(8000),
    });
  } catch {
    return 'unreachable';
  }
  if (res.ok) return null;
  const { name } = (await res.json().catch(() => ({}))) as { name?: unknown };
  return typeof name === 'string' && /^[a-z_]{1,40}$/.test(name) ? name : `http_${res.status}`;
}
/** Worth one more try in a moment. Anything else, such as a full day or a wrong key, would only fail again. */
const PASSING = new Set(['unreachable', 'rate_limit_exceeded', 'application_error', 'internal_server_error', 'service_unavailable', 'http_500', 'http_502', 'http_503', 'http_504']);

/**
 * Send one email. Null once Resend has it, which isn't the same as arriving; otherwise a short reason.
 * Never throws. Kept in email_log for 30 days: what kind, for whom, when, and whether it went.
 */
export async function sendMail(kind: MailKind, userId: number | null, mail: Mail): Promise<string | null> {
  try {
    if (!emailOn()) return 'off';
    if (!roomFor(kind)) {
      // Nobody is waiting for a notice, so nobody would find out that it didn't go. /admin counts these.
      if (kind === 'notice') sql('INSERT INTO email_log (at, kind, user_id, error) VALUES (?, ?, ?, ?)').run(now(), kind, userId, 'day_full');
      return 'day_full';
    }
    if (!onDevList(mail.to)) return 'not_on_dev_list';
    // Counted before it's sent, so a burst can't go past the day's limit.
    const id = Number(sql('INSERT INTO email_log (at, kind, user_id, error) VALUES (?, ?, ?, ?)').run(now(), kind, userId, SENDING).lastInsertRowid);
    let problem: string | null = null;
    if (printed()) {
      // Not under test: the tests listen in instead.
      if (!process.env.VITEST) console.log(`\n✉ To ${mail.to}: ${mail.subject}\n`);
    } else {
      const key = randomUUID();
      problem = await post(mail, key);
      if (problem && PASSING.has(problem)) {
        await new Promise((r) => setTimeout(r, 1000));
        problem = await post(mail, key);
      }
    }
    sql('UPDATE email_log SET error = ? WHERE id = ?').run(problem, id);
    if (problem) console.error(`An email (${kind}) wasn’t sent: ${problem}`);
    return problem;
  } catch (err) {
    console.error(`An email (${kind}) wasn’t sent`, err);
    return 'failed';
  }
}

const IGNORE = 'If you didn’t ask for this, you can ignore it. Nothing happens unless the code is typed in.';

const FOR = {
  signin: `signing in to ${SITE_NAME}`,
  // It goes to whatever address was typed, and signs in whoever has an account with it. So it says so to everybody.
  signup: `joining ${SITE_NAME}, or signing in if you already have an account`,
  add: `adding this address to your ${SITE_NAME} account`,
};
export const codeMail = (to: string, code: string, kind: keyof typeof FOR): Mail => ({
  to,
  code,
  subject: `${code} is your ${SITE_NAME} code`,
  lines: [
    `Here’s your code for ${FOR[kind]}:`,
    'Type it on the page where you asked for it, in the same app or browser. It works for 10 minutes.',
    'We’ll never ask you for this code. Don’t give it to anyone.',
    IGNORE,
  ],
});

const NOTICES = {
  password: `A new password was just set on your ${SITE_NAME} account.`,
  moved: `The email address on your ${SITE_NAME} account was just changed, so this one can’t be used to sign in any more.`,
  removed: `This email address was just taken off your ${SITE_NAME} account, so it can’t be used to sign in any more.`,
};
/** Tell someone about a change to their account, at an address it has or had. Doesn't wait, and it's no matter if it fails. */
export function sendNotice(to: string | null, userId: number, what: keyof typeof NOTICES): void {
  if (!to) return;
  // A few a day each, or somebody changing their own password over and over would use up everyone's.
  const { n } = sql("SELECT COUNT(*) AS n FROM email_log WHERE kind = 'notice' AND user_id = ? AND at > ?").get(userId, now() - DAY) as { n: number };
  if (n >= 3) return;
  void sendMail('notice', userId, {
    to,
    subject: `Your ${SITE_NAME} account was changed`,
    lines: [
      NOTICES[what],
      'If that was you, there’s nothing to do.',
      `If it wasn’t, tell whoever runs the site straight away${CONTACT_EMAIL ? `, at ${CONTACT_EMAIL}` : ''}.`,
    ],
  });
}
