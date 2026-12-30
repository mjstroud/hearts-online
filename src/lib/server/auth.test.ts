import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hearts-auth-test-'));
process.env.DATABASE_PATH = path.join(dir, 'test.db');
const { sql } = await import('./db');
const {
  TERMS_REQUIRED,
  acceptTerms,
  changePassword,
  clearAttempts,
  createPasswordReset,
  createSession,
  createUser,
  findPasswordReset,
  getSessionUser,
  getUser,
  signIn,
  signUp,
  takeAttempt,
  trackedAttemptKeys,
  updateDisplayName,
  validateSignup,
} = await import('./auth');
const { TERMS_VERSION, isPageLoad, needsTerms, termsGatedPath } = await import('../terms');

describe('rate limiter', () => {
  it('allows up to the limit, then refuses without counting the refusals', () => {
    const key = { key: 'test:a', limit: 3 };
    expect([1, 2, 3].map(() => takeAttempt([key]))).toEqual([true, true, true]);
    expect(takeAttempt([key])).toBe(false);
    // A blocked IP shouldn't start new counters for other keys either.
    const before = trackedAttemptKeys();
    expect(takeAttempt([{ key: 'test:fresh', limit: 5 }, key])).toBe(false);
    expect(trackedAttemptKeys()).toBe(before);
  });

  // Plain CPU work, which can take a while when the rest of the suite is running alongside it.
  it('stays bounded under a flood of distinct keys', { timeout: 20_000 }, () => {
    for (let i = 0; i < 25_000; i++) takeAttempt([{ key: `flood:${i}`, limit: 1 }]);
    expect(trackedAttemptKeys()).toBeLessThanOrEqual(10_000);
  });
});

describe('signing in', () => {
  const wrong = { error: 'That username (or email) and password don’t match.' };
  const blocked = { error: expect.stringMatching(/Too many attempts/) };

  it('doesn’t let a stranger lock someone out from another address', async () => {
    const user = await createUser('target', 'Target', 'long-enough-pw');
    for (let i = 0; i < 10; i++) expect(await signIn('target', 'guess', 'stranger')).toEqual(wrong);
    expect(await signIn('Target', 'long-enough-pw', 'stranger')).toEqual(blocked);
    expect(await signIn('Target', 'long-enough-pw', 'home')).toEqual({ user: expect.objectContaining({ id: user!.id }) });
  });

  it('still slows down guessing spread over many addresses', { timeout: 30_000 }, async () => {
    await createUser('popular', 'Popular', 'long-enough-pw');
    for (let i = 0; i < 50; i++) expect(await signIn('popular', 'guess', `spread:${i}`)).toEqual(wrong);
    expect(await signIn('popular', 'long-enough-pw', 'spread:fresh')).toEqual(blocked);
  });

  it('forgets someone’s typos once they get in', async () => {
    await createUser('typist', 'Typist', 'long-enough-pw');
    for (let round = 0; round < 2; round++) {
      for (let i = 0; i < 9; i++) expect(await signIn('typist', 'oops', 'typist-home')).toEqual(wrong);
      expect(await signIn('typist', 'long-enough-pw', 'typist-home')).toHaveProperty('user');
    }
  });

  it('cancels a reset link when the password changes', async () => {
    const user = await createUser('changer', 'Changer', 'long-enough-pw');
    const { token } = createPasswordReset(user!.id, user!.id)!;
    expect(await changePassword(user!.id, 'wrong', 'another-long-pw')).toMatch(/incorrect/);
    expect(findPasswordReset(token)).not.toBeNull();
    expect(await changePassword(user!.id, 'long-enough-pw', 'another-long-pw')).toBeNull();
    expect(findPasswordReset(token)).toBeNull();
  });
});

describe('sign-up names', () => {
  it('keeps the cats’ usernames for the cats', () => {
    expect(validateSignup('bot-1', 'Imposter', 'long-enough-pw')).toMatch(/taken/);
    expect(validateSignup('BOT-7', 'Imposter', 'long-enough-pw')).toMatch(/taken/);
    expect(validateSignup('bottle', 'Bottle', 'long-enough-pw')).toBeNull();
  });

  it('limits display names to 16 characters, ignoring stray spaces', () => {
    expect(validateSignup('grandmajo', 'Grandma Jo', 'long-enough-pw')).toBeNull();
    expect(validateSignup('grandmajo', `  ${'W'.repeat(16)}  `, 'long-enough-pw')).toBeNull();
    expect(validateSignup('grandmajo', 'W'.repeat(17), 'long-enough-pw')).toMatch(/up to 16 characters/);
    expect(validateSignup('grandmajo', ' \u200b ', 'long-enough-pw')).toMatch(/enter a display name/);
  });

  it('saves display names tidied, and keeps the old one when a rename is refused', async () => {
    const user = await createUser('renamer', '  Old   Name ', 'long-enough-pw');
    expect(user?.displayName).toBe('Old Name');
    expect(getUser(user!.id)?.displayName).toBe('Old Name');
    expect(updateDisplayName(user!.id, ' New\u200b \n Name ')).toEqual({ name: 'New Name' });
    expect(updateDisplayName(user!.id, 'x'.repeat(17))).toEqual({ error: 'Display names can be up to 16 characters.' });
    expect(updateDisplayName(user!.id, '\u202e')).toEqual({ error: 'Please enter a display name.' });
    expect(getUser(user!.id)?.displayName).toBe('New Name');
  });

  it('creates all seven cats when the database is set up', () => {
    const cats = sql('SELECT username FROM users WHERE is_bot = 1 ORDER BY username').all() as { username: string }[];
    expect(cats.map((c) => c.username)).toEqual(['bot-1', 'bot-2', 'bot-3', 'bot-4', 'bot-5', 'bot-6', 'bot-7']);
  });
});

describe('terms and privacy', () => {
  // The form with a username and a password is only for a site that can't send email: a key, and nobody to send as.
  beforeAll(() => void (process.env.RESEND_API_KEY = 'x'));
  afterAll(() => void delete process.env.RESEND_API_KEY);

  const form = (over: Partial<Parameters<typeof signUp>[0]> = {}) => ({
    username: 'agreeable',
    displayName: 'Agreeable',
    password: 'long-enough-pw',
    confirmPassword: 'long-enough-pw',
    signupCode: '',
    agreedToTerms: true,
    ...over,
  });
  const termsRow = (username: string) =>
    sql('SELECT terms_version, terms_accepted_at FROM users WHERE username = ?').get(username) as
      | { terms_version: number | null; terms_accepted_at: number | null }
      | undefined;

  it('refuses to sign anyone up who hasn’t ticked the box', async () => {
    expect(await signUp(form({ username: 'holdout', agreedToTerms: false }), 'ip:holdout')).toEqual({ error: TERMS_REQUIRED });
    expect(termsRow('holdout')).toBeUndefined();
  });

  it('records the version and the time on sign-up, and the middleware’s lookup sees it', async () => {
    const before = Date.now();
    const res = await signUp(form(), 'ip:agreeable');
    if (!('user' in res)) throw new Error(res.error);
    expect(res.user.termsVersion).toBe(TERMS_VERSION);
    const row = termsRow('agreeable')!;
    expect(row.terms_version).toBe(TERMS_VERSION);
    expect(row.terms_accepted_at).toBeGreaterThanOrEqual(before);
    const { token } = createSession(res.user.id);
    expect(needsTerms(getSessionUser(token)!.user.termsVersion)).toBe(false);
  });

  it('still checks the invite code and the sign-up rate limit', async () => {
    process.env.SIGNUP_CODE = 'family';
    try {
      expect(await signUp(form({ username: 'nocode', signupCode: 'guess' }), 'ip:code')).toEqual({
        error: 'That invite code isn’t right.',
      });
      expect('user' in (await signUp(form({ username: 'hascode', signupCode: 'family' }), 'ip:code'))).toBe(true);
      for (let i = 0; i < 18; i++) await signUp(form({ username: `spam${i}`, signupCode: 'guess' }), 'ip:code');
      const blocked = await signUp(form({ username: 'toolate', signupCode: 'family' }), 'ip:code');
      expect(blocked).toEqual({ error: 'Too many sign-up attempts. Please wait a few minutes and try again.' });
      expect(termsRow('toolate')).toBeUndefined();
    } finally {
      delete process.env.SIGNUP_CODE;
    }
  });

  it('won’t let a stranger take an admin’s name that nobody has yet', async () => {
    process.env.ADMIN_USERNAMES = 'someone, Unclaimed';
    try {
      expect(await signUp(form({ username: 'unclaimed' }), 'ip:admin')).toEqual({ error: 'That username is already taken.' });
    } finally {
      delete process.env.ADMIN_USERNAMES;
    }
  });

  it('limits new accounts in a day, from one address and on the whole site', async () => {
    sql('UPDATE users SET created_at = 0').run();
    clearAttempts('signup:new');
    const join = (i: number, ip: string) => signUp(form({ username: `joiner${i}` }), ip);
    for (let i = 0; i < 10; i++) expect(await join(i, 'ip:house'), `joiner${i}`).toHaveProperty('user');
    expect(await join(10, 'ip:house')).toEqual({ error: expect.stringMatching(/new accounts for one day/) });
    // A username that's taken doesn't use one up.
    for (let i = 0; i < 12; i++) expect(await join(0, 'ip:unlucky')).toEqual({ error: 'That username is already taken.' });
    expect(await join(10, 'ip:unlucky')).toHaveProperty('user');

    for (let i = 11; i < 30; i++) expect(await join(i, `ip:${i}`), `joiner${i}`).toHaveProperty('user');
    expect(await join(30, 'ip:30')).toEqual({ error: expect.stringMatching(/new accounts for one day/) });
    sql('UPDATE users SET created_at = 0').run();
    clearAttempts('signup:new');
    expect(await join(30, 'ip:30')).toHaveProperty('user');

    // All at once, before any of them is saved.
    sql('UPDATE users SET created_at = 0').run();
    clearAttempts('signup:new');
    const burst = await Promise.all(Array.from({ length: 40 }, (_, i) => join(100 + i, `ip:burst${i}`)));
    expect(burst.filter((r) => 'user' in r)).toHaveLength(30);
  });

  it('asks people from before the terms once, and stops once they agree', async () => {
    const user = await createUser('oldtimer', 'Old Timer', 'long-enough-pw');
    expect(termsRow('oldtimer')).toEqual({ terms_version: null, terms_accepted_at: null });
    const { token } = createSession(user!.id);
    expect(needsTerms(getSessionUser(token)!.user.termsVersion)).toBe(true);

    acceptTerms(user!.id);
    expect(needsTerms(getSessionUser(token)!.user.termsVersion)).toBe(false);
    expect(termsRow('oldtimer')!.terms_accepted_at).toBeGreaterThan(0);

    // A newer version asks again.
    sql('UPDATE users SET terms_version = ? WHERE id = ?').run(TERMS_VERSION - 1, user!.id);
    expect(needsTerms(getSessionUser(token)!.user.termsVersion)).toBe(true);
    expect(needsTerms(TERMS_VERSION + 1)).toBe(false);
  });

  it('asks on page loads only, never on background calls or static files', () => {
    const pages = ['/', '/games', '/games/', '/games/abc123', '/games/abc123/scoreboard', '/stats', '/account', '/join/ABC123', '/admin'];
    for (const p of pages) expect(termsGatedPath(p), p).toBe(true);
    for (const p of [
      '/api/games/abc123/events',
      '/api/games/abc123/action',
      '/api/account/avatar',
      '/avatars/AAAAAAAAAAAAAAAAAAAAAA',
      '/healthz',
      '/logout',
      '/login',
      '/signup',
      '/reset/some-token',
      '/accept-terms',
      '/terms',
      '/terms/',
      '/privacy',
      '/rules',
      '/app',
      '/_astro/client.abc123.js',
      '/icons/icon-192.png',
      '/sw.js',
      '/manifest.webmanifest',
      '/favicon.svg',
      '/robots.txt',
      '/apple-touch-icon.png',
    ]) {
      expect(termsGatedPath(p), p).toBe(false);
    }

    const page = (method: string, headers: Record<string, string>) => isPageLoad(method, new Headers(headers));
    expect(page('GET', { 'sec-fetch-dest': 'document', 'sec-fetch-mode': 'navigate' })).toBe(true);
    expect(page('GET', { accept: 'text/html,application/xhtml+xml' })).toBe(true); // older Safari sends no Sec-Fetch headers
    expect(page('POST', { 'sec-fetch-dest': 'document' })).toBe(false);
    expect(page('GET', { 'sec-fetch-dest': 'empty', accept: '*/*' })).toBe(false); // fetch()
    expect(page('GET', { 'sec-fetch-dest': 'empty', accept: 'text/event-stream' })).toBe(false); // the live stream
    expect(page('GET', { 'sec-fetch-dest': 'image', accept: 'image/webp,*/*' })).toBe(false);
    expect(page('GET', { accept: 'application/json' })).toBe(false);
  });
});
