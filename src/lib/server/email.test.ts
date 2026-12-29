import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// A throwaway database, set before the server modules open it.
process.env.DATABASE_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'hearts-email-test-')), 'test.db');
/** What DNS says about a domain's mail records: records, or the error code Node gives. */
const dns = vi.hoisted(() => ({ mx: [] as { exchange: string }[] | string, a: [] as string[] | string }));
vi.mock('node:dns/promises', () => ({
  Resolver: class {
    resolveMx = async () => answer(dns.mx);
    resolve4 = async () => answer(dns.a);
  },
}));
function answer<T>(value: T | string): T {
  if (typeof value === 'string') throw Object.assign(new Error(value), { code: value });
  return value;
}

const { db, sql } = await import('./db');
const auth = await import('./auth');
const admin = await import('./admin');
const email = await import('./email');
const mail = await import('./mail');
const games = await import('./games');
const { userOverview } = await import('./stats');
const { clearAttempts } = await import('./rate-limit');
const { normalizeSettings } = await import('../engine/rules');

const { createPasswordReset, createSession, createUser, getSessionUser, signIn } = auth;
const { askToAdd, askToSignIn, confirmAddress, emailOf, readEmail, signInWithCode, waitingCode } = email;

const PW = 'long-enough-pw';
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

// ---------------------------------------------------------------------------
// Stands in for Resend

interface Sent {
  to: string;
  subject: string;
  text: string;
  html: string;
  from: string;
  key: string;
}
let sent: Sent[] = [];
/** What Resend answers next: ok unless a test says otherwise. */
let answers: (Response | Error)[] = [];
beforeEach(() => {
  sent = [];
  answers = [];
  dns.mx = [{ exchange: 'mx.example.com' }];
  process.env.RESEND_API_KEY = 're_secret_key';
  process.env.EMAIL_FROM = 'Shoot the Sun <hello@mail.example.com>';
  sql('DELETE FROM email_log').run();
  sql('DELETE FROM email_codes').run();
  for (const k of [...(globalThis as unknown as { __heartsAttempts: Map<string, unknown> }).__heartsAttempts.keys()]) clearAttempts(k);
  vi.stubGlobal('fetch', async (url: string, init: { headers: Record<string, string>; body: string }) => {
    expect(url).toBe('https://api.resend.com/emails');
    expect(init.headers.Authorization).toBe('Bearer re_secret_key');
    sent.push({ ...JSON.parse(init.body), key: init.headers['Idempotency-Key'] });
    const next = answers.shift() ?? Response.json({ id: 'x' });
    if (next instanceof Error) throw next;
    return next;
  });
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(async () => {
  vi.useRealTimers();
  // Whatever's still on its way belongs to this test, not the next.
  await posted();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  delete process.env.RESEND_API_KEY;
  delete process.env.EMAIL_FROM;
  delete process.env.SITE_ENV;
  delete process.env.EMAIL_ALLOW;
});
const refusal = (status: number, name: string) => Response.json({ statusCode: status, name, message: 'No.' }, { status });
/** Sign-in codes go out after the answer has. */
const posted = () => new Promise((r) => setTimeout(r, 20));
const codeIn = (m: Sent | undefined) => /^(\d{6}) is your/.exec(m?.subject ?? '')?.[1] ?? '';
const wrong = (code: string) => String((Number(code) + 1) % 1_000_000).padStart(6, '0');

let made = 0;
let ips = 0;
const ip = () => `ip:${++ips}`;
const person = async (name = 'Person') => (await createUser(`person${++made}`, name, PW))!;
const signedIn = (id: number, opts = {}) => getSessionUser(createSession(id, opts).token)!.id;
/** Somebody with an address on their account, put there the way everybody's is. */
async function withEmail(address = `person${made + 1}@example.com`, name = 'Person') {
  const user = await person(name);
  const session = signedIn(user.id);
  const asked = ok(await askToAdd(user, session, address, PW));
  expect(confirmAddress(user, session, asked.token, codeIn(sent.pop()))).toEqual({ email: address });
  return { ...user, session, address };
}
function ok<T>(result: T | { error: string }): T {
  if (result && typeof result === 'object' && 'error' in result) throw new Error(result.error);
  return result as T;
}
async function boss() {
  const u = await person('Boss');
  sql('UPDATE users SET is_admin = 1 WHERE id = ?').run(u.id);
  return { ...u, session: signedIn(u.id, { proved: true }) };
}
const codes = () => (sql('SELECT COUNT(*) AS n FROM email_codes').get() as { n: number }).n;
const log = () => sql('SELECT kind, user_id, error FROM email_log ORDER BY id').all();

describe('an address', () => {
  it('is taken as typed, and matched whatever its capitals', () => {
    expect(readEmail(' Gran.Smith+cards@Example.co.uk ')).toEqual({ email: 'Gran.Smith+cards@Example.co.uk', key: 'gran.smith+cards@example.co.uk' });
    expect(readEmail("o'brien@x-n.example")).not.toBeNull();
  });

  it('is refused if it isn’t a plain one, before anything is looked up or sent', () => {
    const bad = ['', 'gran', '@example.com', 'gran@', 'gran@example', 'gran@@example.com', 'a b@example.com', '.a@example.com', 'a.@example.com', 'a..b@example.com'];
    // Two recipients, a header, a tag, a name, an address in numbers, and letters that lowercase into ordinary ones.
    bad.push('a@example.com,b@example.com', 'a@example.com\nBcc: b@example.com', 'a@example.com\r\n', '<a@example.com>', 'Gran <a@example.com>', 'a@[127.0.0.1]', 'a@127.0.0.1', '"a"@example.com', 'gran@example.com;b');
    bad.push('Kate@example.com', 'gran@Kates.example', 'grın@example.com', `${'a'.repeat(65)}@example.com`, `a@${'b'.repeat(64)}.com`, `a@${'b.'.repeat(130)}com`, 'a@-b.com', 'a@b-.com');
    for (const raw of bad) {
      // Ends in a line break: trimmed, and an ordinary address again.
      if (raw === 'a@example.com\r\n') expect(readEmail(raw)?.email).toBe('a@example.com');
      else expect(readEmail(raw), JSON.stringify(raw)).toBeNull();
    }
  });
});

describe('signing in with a code', () => {
  it('sends six digits that work once, in any spacing, and signs in the right person', async () => {
    const gran = await withEmail('gran@example.com');
    await withEmail('other@example.com');
    const asked = ok(askToSignIn('GRAN@example.com', ip()));
    await posted();
    expect(sent.map((m) => m.to)).toEqual(['gran@example.com']);
    const code = codeIn(sent[0]);
    expect(code).toMatch(/^\d{6}$/);
    expect(signInWithCode(asked.token, ` ${code.slice(0, 3)} - ${code.slice(3)} `, ip())).toMatchObject({ user: { id: gran.id } });
    expect(signInWithCode(asked.token, code, ip())).toMatchObject({ over: true });
  });

  it('works by username too, and goes to the address on the account', async () => {
    const gran = await withEmail('gran2@example.com');
    const asked = ok(askToSignIn(gran.username.toUpperCase(), ip()));
    await posted();
    expect(sent[0].to).toBe('gran2@example.com');
    // The page never says what that address is.
    expect(waitingCode(asked.token, 'signin')).toEqual({ typed: gran.username.toUpperCase(), tooSoon: true });
  });

  it('answers just the same for an address nobody has, one that’s switched off, and somebody without one, but sends nothing', async () => {
    const off = await withEmail('off@example.com');
    admin.disable((await boss()).session, off.id);
    const none = await person();
    sent = [];
    const known = await withEmail('known@example.com');
    const shapes = [known.address, 'nobody@example.com', off.address, none.username, 'no-such-user'].map((typed) => {
      const { token, expires } = ok(askToSignIn(typed, ip()));
      const wait = waitingCode(token, 'signin');
      const tries = Array.from({ length: 6 }, () => signInWithCode(token, '000000', ip()));
      return JSON.stringify([token.length, Math.round((expires.getTime() - Date.now()) / MINUTE), wait && { ...wait, typed: '' }, tries]);
    });
    expect(new Set(shapes).size).toBe(1);
    await posted();
    expect(sent.map((m) => m.to)).toEqual([known.address]);
  });

  it('is tied to the browser that asked, and to signing in', async () => {
    const gran = await withEmail('tied@example.com');
    const asked = ok(askToSignIn(gran.address, ip()));
    await posted();
    const code = codeIn(sent[0]);
    const elsewhere = ok(askToSignIn(gran.address, ip()));
    for (const token of [undefined, '', 'made-up', elsewhere.token]) expect(signInWithCode(token, code, ip())).toHaveProperty('error');
    // Nor can it put an address on an account.
    expect(confirmAddress(gran, gran.session, asked.token, code)).toMatchObject({ over: true });
    // Somebody else asking for the same person doesn't stop it.
    expect(signInWithCode(asked.token, code, ip())).toHaveProperty('user');
  });

  it('gives up after five wrong tries, even for the right code, and doesn’t count half a code as one', async () => {
    const { address } = await withEmail();
    const asked = ok(askToSignIn(address, ip()));
    await posted();
    const code = codeIn(sent[0]);
    for (const typed of ['', '12345', '1234567', 'abcdef', code.slice(0, 5), `${code}0`]) expect(signInWithCode(asked.token, typed, ip())).toMatchObject({ over: false });
    for (let left = 4; left >= 1; left--) expect(signInWithCode(asked.token, wrong(code), ip())).toEqual({ error: expect.stringContaining(`${left} `), over: false });
    expect(signInWithCode(asked.token, wrong(code), ip())).toMatchObject({ over: true });
    expect(signInWithCode(asked.token, code, ip())).toMatchObject({ over: true });
    expect(codes()).toBe(0);
  });

  it('runs out after ten minutes', async () => {
    const { address } = await withEmail();
    vi.useFakeTimers({ now: Date.now(), toFake: ['Date'] });
    const [a, b] = [ok(askToSignIn(address, ip())), ok(askToSignIn(address, ip()))];
    await posted();
    vi.setSystemTime(Date.now() + 10 * MINUTE - 1);
    expect(signInWithCode(a.token, codeIn(sent[0]), ip())).toHaveProperty('user');
    vi.setSystemTime(Date.now() + 1);
    expect(waitingCode(b.token, 'signin')).toBeNull();
    expect(signInWithCode(b.token, codeIn(sent[1]), ip())).toMatchObject({ over: true });
  });

  it('refuses the right code if the account was shut after it was sent, and nothing about it is kept in the clear', async () => {
    const a = await boss();
    const gran = await withEmail('clear@example.com');
    const asked = ok(askToSignIn(gran.address, ip()));
    await posted();
    const code = codeIn(sent[0]);
    const stored = JSON.stringify(sql('SELECT id, code_hash FROM email_codes').all());
    expect(stored).not.toContain(code);
    expect(stored).not.toContain(asked.token);
    // Only the account's own row, so the code is still there to be tried.
    sql('UPDATE users SET disabled_at = 1 WHERE id = ?').run(gran.id);
    expect(signInWithCode(asked.token, code, ip())).toMatchObject({ over: true });
    sql('UPDATE users SET disabled_at = NULL WHERE id = ?').run(gran.id);
    expect(admin.getAccount(gran.id)).not.toBeNull();
    expect(a.id).toBeGreaterThan(0);
  });

  it('replaces only this browser’s earlier code', async () => {
    const { address } = await withEmail();
    const first = ok(askToSignIn(address, ip()));
    const second = ok(askToSignIn(address, ip(), first.token));
    await posted();
    expect(waitingCode(first.token, 'signin')).toBeNull();
    expect(signInWithCode(second.token, codeIn(sent[1]), ip())).toHaveProperty('user');
  });
});

describe('how many can be asked for', () => {
  it('is three in 15 minutes and ten a day for one address, whether or not anybody has it', async () => {
    const { address } = await withEmail();
    vi.useFakeTimers({ now: Date.now(), toFake: ['Date'] });
    for (const typed of [address, 'nobody-at-all@example.com']) {
      let allowed = 0;
      for (let quarter = 0; quarter < 8; quarter++) {
        for (let i = 0; i < 4; i++) allowed += 'token' in askToSignIn(typed, ip()) ? 1 : 0;
        expect(allowed).toBe(Math.min(10, (quarter + 1) * 3));
        vi.setSystemTime(Date.now() + 16 * MINUTE);
      }
    }
  });

  it('is limited by where it’s asked from', () => {
    const here = ip();
    const asked = Array.from({ length: 12 }, (_, i) => 'token' in askToSignIn(`guess${i}@example.com`, here));
    expect(asked.filter(Boolean)).toHaveLength(10);
    expect(askToSignIn('one-more@example.com', ip())).toHaveProperty('token');
  });

  it('stays quiet when an account’s own limit is passed by using both its names', async () => {
    const gran = await withEmail();
    vi.useFakeTimers({ now: Date.now(), toFake: ['Date'] });
    for (let i = 0; i < 3; i++) for (const typed of [gran.address, gran.username]) expect(askToSignIn(typed, ip())).toHaveProperty('token');
    await posted();
    expect(sent).toHaveLength(5);
  });

  it('can’t be used up by asking for addresses nobody has', async () => {
    const { address } = await withEmail();
    for (let i = 0; i < 200; i++) expect(askToSignIn(`junk${i}@example.com`, ip())).toHaveProperty('token');
    await posted();
    expect(sent).toHaveLength(0);
    expect(mail.mailToday('signin')).toBe(0);
    ok(askToSignIn(address, ip()));
    await posted();
    expect(sent).toHaveLength(1);
  });

  it('stops for everyone at the day’s limit, says so, and leaves adding an address alone', async () => {
    const gran = await withEmail();
    const other = await person();
    const add = sql("INSERT INTO email_log (at, kind) VALUES (?, 'signin')");
    for (let i = 0; i < mail.MAIL_A_DAY.signin; i++) add.run(Date.now());
    for (const typed of [gran.address, 'nobody@example.com']) expect(askToSignIn(typed, ip())).toEqual({ error: expect.stringMatching(/for today/) });
    expect(await askToAdd(other, signedIn(other.id), 'other-one@example.com', PW)).toHaveProperty('token');
    // Yesterday's don't count, and neither do ones that failed.
    sql("UPDATE email_log SET at = ? WHERE kind = 'signin' AND id % 2").run(Date.now() - DAY - 1);
    expect(askToSignIn(gran.address, ip())).toHaveProperty('token');
    expect(Object.values(mail.MAIL_A_DAY).reduce((a, b) => a + b)).toBeLessThan(100);
  });

  it('counts a burst before it’s sent', async () => {
    const add = sql("INSERT INTO email_log (at, kind) VALUES (?, 'notice')");
    for (let i = 0; i < mail.MAIL_A_DAY.notice - 1; i++) add.run(Date.now());
    const one = () => mail.sendMail('notice', null, { to: 'a@example.com', subject: 's', lines: ['x'] });
    expect((await Promise.all([one(), one(), one()])).sort()).toEqual(['day_full', 'day_full', null]);
  });

  it('limits tries at codes from one place, however many codes', async () => {
    const here = ip();
    let refused = 0;
    for (let i = 0; i < 15; i++) {
      const { token } = ok(askToSignIn(`many${i}@example.com`, ip()));
      for (let j = 0; j < 4; j++) if (/Too many/.test((signInWithCode(token, '123456', here) as { error: string }).error)) refused++;
    }
    expect(refused).toBe(20);
  });
});

describe('adding an address', () => {
  it('takes the password, then the code, and changes nothing until both are right', async () => {
    const p = await person();
    const session = signedIn(p.id);
    const before = sql('SELECT * FROM users WHERE id = ?').get(p.id);
    for (const password of ['', 'wrong']) expect(await askToAdd(p, session, 'new@example.com', password)).toEqual({ error: expect.stringMatching(/isn’t right/) });
    expect(sent).toEqual([]);
    const asked = ok(await askToAdd(p, session, 'New@Example.com', PW));
    expect(confirmAddress(p, session, asked.token, wrong(codeIn(sent[0])))).toHaveProperty('error');
    expect(emailOf(p.id)).toBeNull();
    expect(sql('SELECT * FROM users WHERE id = ?').get(p.id)).toEqual(before);
    expect(confirmAddress(p, session, asked.token, codeIn(sent[0]))).toEqual({ email: 'New@Example.com' });
    // Only the address is new: same account, same password, same username.
    expect(sql('SELECT * FROM users WHERE id = ?').get(p.id)).toEqual({ ...before, email: 'New@Example.com', email_key: 'new@example.com', email_at: expect.any(Number) });
    expect(await signIn(p.username, PW, ip())).toMatchObject({ user: { id: p.id } });
    expect(await signIn('NEW@example.com', PW, ip())).toMatchObject({ user: { id: p.id } });
  });

  it('works without the password for ten minutes after a code or a reset link, once', async () => {
    const p = await person();
    vi.useFakeTimers({ now: Date.now(), toFake: ['Date'] });
    const [inTime, late] = [signedIn(p.id, { code: true }), signedIn(p.id, { code: true })];
    const asked = ok(await askToAdd(p, inTime, 'fresh@example.com', ''));
    expect(confirmAddress(p, inTime, asked.token, codeIn(sent.pop()))).toHaveProperty('email');
    expect(await askToAdd(p, inTime, 'again@example.com', '')).toHaveProperty('error');
    vi.setSystemTime(Date.now() + 10 * MINUTE);
    expect(await askToAdd(p, late, 'late@example.com', '')).toHaveProperty('error');
  });

  it('only ever saves it to the account that asked', async () => {
    const [p, q] = [await person(), await person()];
    const asked = ok(await askToAdd(p, signedIn(p.id), 'mine@example.com', PW));
    // The next person to use the same browser.
    expect(waitingCode(asked.token, 'add', q.id)).toBeNull();
    expect(confirmAddress(q, signedIn(q.id), asked.token, codeIn(sent[0]))).toMatchObject({ over: true });
    // And it's no way in.
    expect(signInWithCode(asked.token, codeIn(sent[0]), ip())).toMatchObject({ over: true });
    expect([emailOf(p.id), emailOf(q.id)]).toEqual([null, null]);
  });

  it('says whose it already is only to somebody who has shown it’s theirs', async () => {
    const holder = await withEmail('shared@example.com', 'Grandpa');
    const p = await person();
    const session = signedIn(p.id);
    const asked = ok(await askToAdd(p, session, 'Shared@example.com', PW));
    expect(confirmAddress(p, session, asked.token, wrong(codeIn(sent.at(-1))))).toEqual({ error: expect.not.stringContaining('Grandpa'), over: false });
    expect(confirmAddress(p, session, asked.token, codeIn(sent.at(-1)))).toEqual({ error: expect.stringContaining('already on Grandpa’s account'), over: true });
    expect([emailOf(holder.id), emailOf(p.id)]).toEqual(['shared@example.com', null]);
    // Two at once: the database itself allows one.
    expect(() => sql("UPDATE users SET email = 'x', email_key = 'shared@example.com' WHERE id = ?").run(p.id)).toThrow(/UNIQUE/);
  });

  it('leaves other devices signed in the first time, and signs them out for a change, telling the old address but not the new one', async () => {
    const p = await person();
    const [here, there] = [signedIn(p.id), signedIn(p.id)];
    const add = async (address: string) => confirmAddress(p, here, ok(await askToAdd(p, here, address, PW)).token, codeIn(sent.at(-1)));
    expect(await add('old@example.com')).toHaveProperty('email');
    expect(auth.sessionLive(there)).toBe(true);
    sent = [];
    expect(await add('brand-new@example.com')).toHaveProperty('email');
    await posted();
    expect([auth.sessionLive(here), auth.sessionLive(there)]).toEqual([true, false]);
    expect(sent.map((m) => m.to)).toEqual(['brand-new@example.com', 'old@example.com']);
    expect(JSON.stringify(sent[1])).not.toContain('brand-new');
    expect(await signIn('old@example.com', PW, ip())).toHaveProperty('error');
  });

  it('says so when the email couldn’t go, and doesn’t show a box for a code that isn’t coming', async () => {
    const p = await person();
    const session = signedIn(p.id);
    answers = [refusal(403, 'validation_error')];
    expect(await askToAdd(p, session, 'a@example.com', PW)).toEqual({ error: expect.stringMatching(/couldn’t send/) });
    expect(codes()).toBe(0);
    for (let i = 0; i < 40; i++) sql("INSERT INTO email_log (at, kind) VALUES (?, 'add')").run(Date.now());
    expect(await askToAdd(p, session, 'a@example.com', PW)).toEqual({ error: expect.stringMatching(/tomorrow/) });
  });

  it('catches a domain that can’t receive email, and lets DNS trouble pass', async () => {
    const p = await person();
    const session = signedIn(p.id);
    const answerFor = async (mx: typeof dns.mx, a: typeof dns.a = 'ENODATA') => {
      Object.assign(dns, { mx, a });
      clearAttempts(`code:add:${p.id}`);
      clearAttempts(`password:user:${p.id}`);
      return 'token' in (await askToAdd(p, session, 'gran@gmial.example', PW));
    };
    expect(await answerFor('ENOTFOUND')).toBe(false);
    expect(await answerFor([{ exchange: '' }])).toBe(false);
    expect(await answerFor('ENODATA')).toBe(false);
    expect(sent).toEqual([]);
    expect(await answerFor('ENODATA', ['192.0.2.1'])).toBe(true);
    expect(await answerFor('ETIMEOUT')).toBe(true);
    expect(await answerFor('ESERVFAIL')).toBe(true);
  });

  it('can be sent again without the password, after half a minute', async () => {
    const p = await person();
    vi.useFakeTimers({ now: Date.now(), toFake: ['Date'] });
    const first = ok(await askToAdd(p, signedIn(p.id), 'again@example.com', PW));
    expect(await email.addAgain(p, first.token)).toEqual({ error: email.TOO_SOON });
    vi.setSystemTime(Date.now() + 31_000);
    const second = ok(await email.addAgain(p, first.token));
    expect(confirmAddress(p, null, first.token, codeIn(sent[0]))).toHaveProperty('error');
    expect(confirmAddress(p, null, second.token, codeIn(sent[1]))).toEqual({ email: 'again@example.com' });
    expect(await email.addAgain(await person(), second.token)).toHaveProperty('error');
  });

  it('can be undone with the password, and frees the address', async () => {
    const gran = await withEmail('freed@example.com');
    expect(await email.removeAddress(gran, 'wrong')).toMatch(/isn’t right/);
    expect(emailOf(gran.id)).toBe('freed@example.com');
    expect(await email.removeAddress(gran, PW)).toBeNull();
    expect(sql('SELECT email, email_key, email_at FROM users WHERE id = ?').get(gran.id)).toEqual({ email: null, email_key: null, email_at: null });
    expect(await signIn(gran.username, PW, ip())).toHaveProperty('user');
    expect((await withEmail('freed@example.com')).id).not.toBe(gran.id);
  });
});

describe('choosing a password after a code', () => {
  it('works without the old one for ten minutes, once, and only for whoever used the code', async () => {
    const [p, q] = [await withEmail(), await person()];
    vi.useFakeTimers({ now: Date.now(), toFake: ['Date'] });
    const [byCode, byPassword, late] = [signedIn(p.id, { code: true }), signedIn(p.id, { proved: true }), signedIn(p.id, { code: true })];
    for (const session of [byPassword, null, 'made-up']) expect(await auth.choosePassword(session, p.id, 'sneaky-password')).toMatch(/over 10 minutes/);
    // Somebody else's account, from a sign-in that is allowed its own.
    expect(await auth.choosePassword(byCode, q.id, 'sneaky-password')).toMatch(/signed out/);
    expect(await auth.choosePassword(byCode, p.id, 'short')).toMatch(/at least 8/);
    expect(await auth.choosePassword(byCode, p.id, 'my-new-password')).toBeNull();
    expect(await auth.choosePassword(byCode, p.id, 'and-another-one')).toMatch(/over 10 minutes/);
    vi.setSystemTime(Date.now() + 10 * MINUTE);
    expect(await auth.choosePassword(late, p.id, 'much-too-late')).toMatch(/over 10 minutes/);
    vi.useRealTimers();
    expect(await signIn(p.username, 'my-new-password', ip())).toHaveProperty('user');
    expect(await signIn(q.username, PW, ip())).toHaveProperty('user');
  });

  it('loses to being signed out or switched off while it’s being saved', async () => {
    const a = await boss();
    const [p, q] = [await person(), await person()];
    const [s, t] = [signedIn(p.id, { code: true }), signedIn(q.id, { code: true })];
    const slow = [auth.choosePassword(s, p.id, 'my-new-password'), auth.choosePassword(t, q.id, 'my-new-password')];
    admin.signOutEverywhere(a.session, p.id);
    admin.disable(a.session, q.id);
    for (const problem of await Promise.all(slow)) expect(problem).toBeTruthy();
    expect(await signIn(p.username, PW, ip())).toHaveProperty('user');
  });

  it('doesn’t unlock /admin: that takes the password itself', async () => {
    const a = await boss();
    const session = signedIn(a.id, { code: true });
    expect(auth.provenUntil(session)).toBeNull();
    expect(() => admin.provenAdmin(session)).toThrow(/password again/);
  });
});

describe('whatever changes how somebody gets in', () => {
  it.each(['password', 'chosen', 'link', 'email', 'removed', 'signOut', 'disable', 'removeEmail', 'delete'])('cancels every code and link still out there: %s', async (how) => {
    const a = await boss();
    const p = await withEmail();
    const session = signedIn(p.id, { code: how === 'chosen' });
    const other = await withEmail();
    const link = createPasswordReset(p.id, a.id)!.token;
    const theirs = ok(askToSignIn(other.address, ip()));
    // One browser has asked to sign in, another has asked to move the account to its own address.
    const signin = ok(askToSignIn(p.address, ip()));
    await posted();
    const code = codeIn(sent.findLast((m) => m.to === p.address));
    const adding = ok(await askToAdd(p, p.session, `intruder${made}@example.com`, PW));
    const addCode = codeIn(sent.at(-1));

    if (how === 'password') expect(await auth.changePassword(p.id, PW, 'my-new-password')).toBeNull();
    if (how === 'chosen') expect(await auth.choosePassword(session, p.id, 'my-new-password')).toBeNull();
    if (how === 'link') expect(await auth.redeemPasswordReset(link, 'my-new-password')).toHaveProperty('id');
    if (how === 'email') {
      const mine = ok(await askToAdd(p, session, `moved${made}@example.com`, PW));
      expect(confirmAddress(p, session, mine.token, codeIn(sent.at(-1)))).toHaveProperty('email');
    }
    if (how === 'removed') expect(await email.removeAddress(p, PW)).toBeNull();
    if (['signOut', 'disable', 'removeEmail', 'delete'].includes(how)) admin.changeAccount(a.session, p.id, { action: how, confirm: p.username });

    expect(signInWithCode(signin.token, code, ip())).toMatchObject({ over: true });
    expect(confirmAddress(p, p.session, adding.token, addCode)).toMatchObject({ over: true });
    expect(auth.findPasswordReset(link)).toBeNull();
    expect(emailOf(p.id)).not.toBe(`intruder${made}@example.com`);
    // And nobody else's.
    expect(waitingCode(theirs.token, 'signin')).not.toBeNull();
  });

  it.each(['password', 'chosen', 'link', 'removeEmail'])('tells the address on the account: %s', async (how) => {
    const a = await boss();
    const p = await withEmail();
    sent = [];
    if (how === 'password') await auth.changePassword(p.id, PW, 'my-new-password');
    if (how === 'chosen') await auth.choosePassword(signedIn(p.id, { code: true }), p.id, 'my-new-password');
    if (how === 'link') await auth.redeemPasswordReset(createPasswordReset(p.id, a.id)!.token, 'my-new-password');
    if (how === 'removeEmail') admin.removeEmail(a.session, p.id);
    await posted();
    expect(sent.map((m) => [m.to, m.subject])).toEqual([[p.address, 'Your Shoot the Sun account was changed']]);
    // Nobody without one is written to, and a change that's refused tells nobody.
    const none = await person();
    await auth.changePassword(none.id, PW, 'my-new-password');
    await auth.changePassword(p.id, 'wrong', 'my-new-password');
    await posted();
    expect(sent).toHaveLength(1);
  });
});

describe('signing in with an address and a password', () => {
  it('has one limit for the account, whichever of its names is used', async () => {
    const gran = await withEmail();
    const here = ip();
    for (let i = 0; i < 10; i++) expect(await signIn(i % 2 ? gran.address : gran.username, `guess ${i}`, here)).toHaveProperty('error');
    for (const name of [gran.address, gran.username]) expect(await signIn(name, PW, here)).toEqual({ error: auth.TOO_MANY_ATTEMPTS });
  });

  it('says the same for a wrong password and an address nobody has', async () => {
    const gran = await withEmail();
    const [a, b] = [await signIn(gran.address, 'wrong', ip()), await signIn('nobody@example.com', PW, ip())];
    expect(a).toEqual(b);
    // A letter that only turns into an ordinary one when lowercased is somebody else.
    expect(await signIn(gran.address.replace('p', 'K'), PW, ip())).toHaveProperty('error');
  });

  it('can’t be reached by naming an account like an address, or an address like an account', async () => {
    expect(auth.validateSignup('gran@example.com', 'Gran', PW)).toMatch(/letters, numbers/);
    expect(readEmail('person1')).toBeNull();
  });
});

describe('what admins can do about an address', () => {
  it('is see it, find it, and take it off, with their password and on the record', async () => {
    const a = await boss();
    const gran = await withEmail('findme@example.com');
    expect(admin.getAccount(gran.id)).toMatchObject({ email: 'findme@example.com' });
    expect(admin.listAccounts('FINDME@').accounts.map((x) => x.id)).toEqual([gran.id]);
    const { total, withEmail: having } = admin.listAccounts();
    expect(having).toBe((sql('SELECT COUNT(*) AS n FROM users WHERE email IS NOT NULL').get() as { n: number }).n);
    expect(total).toBeGreaterThan(having);
    expect(() => admin.removeEmail(signedIn(a.id), gran.id)).toThrow(/password again/);
    expect(() => admin.removeEmail(gran.session, gran.id)).toThrow(/Not found/);
    expect(emailOf(gran.id)).toBe('findme@example.com');
    admin.removeEmail(a.session, gran.id);
    expect(emailOf(gran.id)).toBeNull();
    expect(admin.recentActions().actions[0]).toMatchObject({ action: 'removeEmail', person: { id: gran.id } });
    expect(() => admin.removeEmail(a.session, gran.id)).toThrow(/hasn’t added/);
    // The record never holds the address itself.
    expect(JSON.stringify(sql('SELECT * FROM admin_actions').all())).not.toContain('findme');
  });

  it('goes with the account when it’s deleted, from the file too', async () => {
    const a = await boss();
    const gran = await withEmail('quetzal-marker@example.com');
    ok(askToSignIn('quetzal-marker@example.com', ip()));
    await posted();
    admin.deleteAccount(a.session, gran.id, gran.username);
    db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
    expect(fs.readFileSync(process.env.DATABASE_PATH!, 'latin1').toLowerCase()).not.toContain('quetzal-marker');
    expect(sql('SELECT 1 FROM email_log WHERE user_id = ?').all(gran.id)).toEqual([]);
    expect((await withEmail('quetzal-marker@example.com')).id).not.toBe(gran.id);
  });
});

describe('who sees an address', () => {
  it('is nobody at the table, in any view, list or stat, not even as part of a User', async () => {
    const gran = await withEmail('marker-address@example.com');
    const others = [await person(), await person(), await person()];
    const id = games.createGame(gran.id, 'Season', normalizeSettings({}));
    for (const u of others) games.joinGame(id, u.id);
    games.performAction(id, gran.id, { type: 'start' });
    const seen = JSON.stringify([
      ...[gran, ...others].flatMap((u) => [games.getGameView(id, u.id), games.listGamesForUser(u.id), userOverview(u.id, '')]),
      games.getPlayers(id),
      games.loadGame(id),
      auth.getUser(gran.id),
      getSessionUser(createSession(gran.id).token),
      admin.unfinishedGames(gran.id),
    ]);
    // Not toMatch, which would print the whole deal.
    expect(/marker-address|example\.com|email/i.test(seen)).toBe(false);
    expect(JSON.stringify(admin.recentActions()).includes('example.com')).toBe(false);
  });
});

describe('sending', () => {
  const one = (over = {}) => mail.sendMail('add', null, { to: 'to@example.com', subject: 'Subject', lines: ['First <b>&"', 'Second'], ...over });

  it('says who it’s from, in words and in HTML, with nothing a player typed', async () => {
    expect(await one({ code: '012345' })).toBeNull();
    expect(sent[0]).toMatchObject({ from: process.env.EMAIL_FROM, to: 'to@example.com', subject: 'Subject', text: 'First <b>&"\n\n012345\n\nSecond' });
    expect(sent[0].html).toContain('First &lt;b&gt;&amp;&quot;');
    sent = [];
    const named = await withEmail('names@example.com', 'Buy pills');
    ok(askToSignIn(named.username, ip()));
    await auth.changePassword(named.id, PW, 'my-new-password');
    await posted();
    expect(sent).toHaveLength(2);
    expect(JSON.stringify(sent)).not.toMatch(new RegExp(`Buy pills|${named.username}|https?:`));
  });

  it('tries once more when Resend is having a moment, as the same email', async () => {
    answers = [new Error('ECONNRESET')];
    expect(await one()).toBeNull();
    expect(sent).toHaveLength(2);
    expect(sent[0].key).toBe(sent[1].key);
    expect(await one()).toBeNull();
    expect(sent[2].key).not.toBe(sent[0].key);
    answers = [refusal(500, 'application_error'), refusal(503, 'service_unavailable')];
    expect(await one()).toBe('service_unavailable');
    expect(sent).toHaveLength(5);
  });

  it('doesn’t try again when it would only be refused again, and counts none of it', async () => {
    for (const name of ['daily_quota_exceeded', 'validation_error', 'missing_api_key']) {
      sent = [];
      answers = [refusal(429, name)];
      expect(await one()).toBe(name);
      expect(sent).toHaveLength(1);
    }
    // Anything it says that isn't a plain name is only its number.
    answers = [refusal(400, 'to@example.com is <bad>')];
    expect(await one()).toBe('http_400');
    expect(mail.mailToday('add')).toBe(0);
  });

  it('keeps no address, code or key, in the log or the record', async () => {
    const said = vi.spyOn(console, 'log').mockImplementation(() => {});
    answers = [refusal(400, 'validation_error')];
    await one({ code: '987654' });
    await one({ code: '987654' });
    const kept = JSON.stringify([sql('SELECT * FROM email_log').all(), vi.mocked(console.error).mock.calls, said.mock.calls]);
    expect(kept).toContain('validation_error');
    expect(kept).not.toMatch(/to@example|987654|re_secret/);
    expect(log()).toEqual([
      { kind: 'add', user_id: null, error: 'validation_error' },
      { kind: 'add', user_id: null, error: null },
    ]);
  });

  it('only writes to the list from the dev site', async () => {
    process.env.SITE_ENV = 'dev';
    expect(await one()).toBe('not_on_dev_list');
    process.env.EMAIL_ALLOW = ' Other@example.com, TO@example.com ';
    expect(await one()).toBeNull();
    expect(await one({ to: 'to@example.com.evil.example' })).toBe('not_on_dev_list');
    expect(sent).toHaveLength(1);
  });

  it('is off without a key anywhere but a developer’s own computer, and then nothing is offered', async () => {
    vi.stubEnv('DEV', false);
    try {
      expect(mail.emailOn()).toBe(true);
      delete process.env.EMAIL_FROM;
      expect(mail.emailOn()).toBe(false);
      expect(await one()).toBe('off');
      expect(askToSignIn('a@example.com', ip())).toEqual({ error: expect.stringMatching(/can’t send email/) });
      const p = await person();
      expect(await askToAdd(p, signedIn(p.id), 'a@example.com', PW)).toHaveProperty('error');
      expect(sent).toEqual([]);
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
