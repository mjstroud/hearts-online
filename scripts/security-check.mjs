// Attacks the built site over HTTP, as a stranger, a player, a host, somebody holding an admin's phone and
// somebody who's just been shut out would. Starts dist/ itself, on a throwaway database.
//   npm run build && npm run check:security
// The same rules are tested piece by piece in src/lib/server/admin.test.ts and routes.test.ts. This is what
// only shows with the real server in the way: pages, cookies, half-sent requests, open streams, the log.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

// "localhost" can be two addresses, and the server only answers on one. Node gives up on the first after a
// quarter of a second, so on a busy machine it could try the wrong one and stop a deploy for nothing.
net.setDefaultAutoSelectFamilyAttemptTimeout(10_000);
const PW = 'long-enough-pw';
const SITE = 'https://cards.example';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hearts-security-'));
const file = path.join(dir, 'test.db');

/** Stands in for Resend: the real server sends its email here, so the codes in it can be read and misused. */
const mails = [];
const resend = http.createServer((req, res) => {
  let body = '';
  req.on('data', (d) => (body += d));
  req.on('end', () => {
    mails.push({ ...JSON.parse(body), key: req.headers.authorization });
    res.writeHead(200, { 'content-type': 'application/json' }).end('{"id":"x"}');
  });
});
await new Promise((r) => resend.listen(0, '127.0.0.1', r));
// Only now, with that port taken: otherwise the site could be given the same one.
const port = await new Promise((done) => {
  const s = net.createServer().listen(0, '127.0.0.1', () => {
    const { port } = s.address();
    s.close(() => done(port));
  });
});
const base = `http://localhost:${port}`;
const MAIL_KEY = 're_not_a_real_key';

let log = '';
// SITE_URL is set as it is on the real site. Requests to localhost aren't sent there.
const env = { ...process.env, DATABASE_PATH: file, PORT: String(port), HOST: 'localhost', ADMIN_USERNAMES: 'owner', SITE_URL: SITE, SIGNUP_CODE: '', SITE_ENV: '', RESEND_API_KEY: MAIL_KEY, EMAIL_FROM: 'Cards <hello@mail.cards.example>', EMAIL_API_URL: `http://127.0.0.1:${resend.address().port}/` };
let stopped = null;
let server;
function start(more = {}) {
  stopped = null;
  const s = (server = spawn(process.execPath, ['./dist/server/entry.mjs'], { env: { ...env, ...more } }));
  s.stdout.on('data', (d) => (log += d));
  s.stderr.on('data', (d) => (log += d));
  s.on('exit', (code) => s === server && (stopped = code ?? 0));
}
const NO_MAIL = { RESEND_API_KEY: '', EMAIL_FROM: '' };
const awake = () => until(async () => (await fetch(`${base}/healthz`).catch(() => null))?.status === 200, 15_000);
async function restart(more) {
  server.kill();
  await until(() => stopped !== null, 10_000);
  start(more);
  if (!(await awake())) throw new Error(`The server didn’t start again.\n${log}`);
}
// The family's accounts have usernames, from before there was email. A site that can't send any still makes those.
start(NO_MAIL);

let checks = 0;
const failures = [];
function ok(what, passed, detail = '') {
  checks++;
  if (!passed) {
    failures.push(what);
    console.log(`FAIL  ${what}${detail ? `\n      ${String(detail).slice(0, 300)}` : ''}`);
  }
}

/** One request. `as` is a cookie; `form` and `json` make it a POST, unless `method` says otherwise. */
async function ask(where, { as, form, json, method, headers = {}, body } = {}) {
  const h = { origin: base, 'fly-client-ip': '192.0.2.1', ...headers };
  for (const k of Object.keys(h)) if (h[k] === undefined) delete h[k];
  if (as) h.cookie = as;
  if (form) body = new URLSearchParams(form);
  if (json !== undefined) {
    body = JSON.stringify(json);
    h['content-type'] = 'application/json';
  }
  const res = await fetch(base + where, { method: method ?? (body === undefined ? 'GET' : 'POST'), headers: h, body, redirect: 'manual' });
  const text = await res.text();
  const cookies = res.headers.getSetCookie();
  const named = (name) => cookies.map((c) => c.split(';')[0]).find((c) => c.startsWith(`${name}=`) && c.length > name.length + 1);
  return { status: res.status, headers: res.headers, text, to: res.headers.get('location'), cookies, cookie: named('hearts_session'), code: named('hearts_code') };
}
/** The same, with the path sent exactly as written: fetch tidies up "..", "//" and the like first. */
const raw = (where, as, headers = {}) =>
  new Promise((done, fail) => {
    const req = http.get({ host: 'localhost', port, path: where, headers: { ...(as && { cookie: as }), ...headers } }, (res) => {
      let text = '';
      res.on('data', (d) => (text += d));
      res.on('end', () => done({ status: res.statusCode, text, to: res.headers.location ?? null }));
    });
    req.on('error', fail);
  });
let ips = 1;
async function signUp(username, displayName = username, extra = {}) {
  const res = await ask('/signup', {
    form: { username, displayName, password: PW, confirmPassword: PW, agreeTerms: 'on', ...extra },
    headers: { 'fly-client-ip': `198.51.100.${ips++}` },
  });
  if (!res.cookie) throw new Error(`Couldn’t sign up ${username}: ${res.status} ${res.text.match(/role="alert">([^<]*)/)?.[1]}`);
  return res.cookie;
}
const signIn = (username, password = PW) => ask('/login', { form: { username, password }, headers: { 'fly-client-ip': `203.0.113.${ips++}` } });
const db = () => new DatabaseSync(file, { readOnly: true });
function look(query, ...args) {
  const d = db();
  try {
    return d.prepare(query).all(...args);
  } finally {
    d.close();
  }
}
const idOf = (username) => look('SELECT id FROM users WHERE username = ?', username)[0].id;
/** Everything an attack might have changed. Sign-ins are left out: attackers may sign in. */
const world = () =>
  JSON.stringify(['users', 'games', 'game_players', 'chat_messages', 'password_resets', 'email_codes', 'email_log', 'site_settings', 'admin_actions', 'avatars'].map((t) => look(`SELECT * FROM ${t}`)));

/**
 * The tags a browser would see in a page that came from somebody's name or a game's. A "<" inside a quoted
 * attribute is only text, so tags are read whole, quoted values and all.
 */
const planted = (html) =>
  [...html.matchAll(/<[a-z/!](?:"[^"]*"|'[^']*'|[^'">])*>/gi)]
    .filter((m) => /^<(img src=x|svg\/onload|b onx|i a=)/i.test(m[0]) || (m[0] === '<script>' && html.startsWith('alert(', m.index + m[0].length)))
    .map((m) => html.slice(m.index, m.index + 60));

/** Open a live stream. `ended` turns true when the server hangs up. */
async function stream(gameId, as) {
  const hangUp = new AbortController();
  const res = await fetch(`${base}/api/games/${gameId}/events`, { headers: { cookie: as }, signal: hangUp.signal });
  const s = { status: res.status, text: '', ended: false, close: () => hangUp.abort() };
  (async () => {
    try {
      for await (const chunk of res.body) s.text += Buffer.from(chunk).toString();
    } catch {
      // We hung up.
    }
    s.ended = true;
  })();
  await until(() => s.text.includes('event: state'));
  return s;
}
async function until(test, ms = 3000) {
  for (const end = Date.now() + ms; Date.now() < end; ) {
    if (await test()) return true;
    await new Promise((r) => setTimeout(r, 20));
  }
  return false;
}
/** Send a request but hold back its last bytes. Returns a function that sends them and gives the answer's status. */
async function halfSend(where, as, body, type) {
  const socket = net.connect(port, 'localhost');
  let got = '';
  socket.on('data', (d) => (got += d));
  socket.on('error', () => {});
  await new Promise((r) => socket.once('connect', r));
  const bytes = Buffer.from(body);
  socket.write(
    `POST ${where} HTTP/1.1\r\nHost: localhost:${port}\r\nOrigin: ${base}\r\nCookie: ${as}\r\nContent-Type: ${type}\r\nContent-Length: ${bytes.length}\r\nConnection: close\r\n\r\n`,
  );
  socket.write(bytes.subarray(0, -4));
  await new Promise((r) => setTimeout(r, 150));
  return async () => {
    socket.write(bytes.subarray(-4));
    await until(() => got.includes('\r\n\r\n'));
    socket.destroy();
    return { status: Number(got.match(/^HTTP\/1\.1 (\d+)/)?.[1]), text: got };
  };
}

try {
  if (!(await awake())) throw new Error(`The server didn’t start.\n${log}`);

  // The page reader itself: it has to see a planted tag, and not one that's only text inside quotes.
  ok('a planted tag is spotted', planted('<p title="a"><img src=x></p>').length === 1 && planted("<b>hi</b><script>alert('x')</script>").length === 1);
  ok('text in quotes isn’t one', planted('<p title="&quot;><img src=x><script>alert(1)</script>">hi</p>').length === 0);

  // --- The people ---------------------------------------------------------------------------------------------
  const XSS = ['"><img src=x>', '<svg/onload=x>', "'><b onx=1>"];
  const GAME_XSS = `"><script>alert('x')</script><i a="`;
  const owner = await signUp('owner', 'Owner', { isAdmin: '1', is_admin: '1' });
  const ann = await signUp('ann', 'Ann', { is_admin: '1', isAdmin: 'true', role: 'admin' });
  const bob = await signUp('bob', XSS[0]);
  const cal = await signUp('cal', XSS[1]);
  const dee = await signUp('dee', XSS[2]);
  const eve = await signUp('eve', 'Eve');
  // These four are for later.
  for (const [username, name] of [['fay', 'Fay'], ['gwen', XSS[0]], ['hal', 'Hal'], ['kim', 'Kim']]) await signUp(username, name);
  const ivy = await signUp('ivy', 'Ivy');
  ok('a name that’s taken can’t be signed up with again', !(await ask('/signup', { form: { username: 'CAL', displayName: 'Cal', password: PW, confirmPassword: PW, agreeTerms: 'on' } })).cookie);
  // And from here on, one that can.
  await restart();
  ok('only the first account, with an admin’s name, runs the site', JSON.stringify(look('SELECT username FROM users WHERE is_admin = 1')) === '[{"username":"owner"}]');
  const made = await ask('/games/new', { as: ann, form: { name: GAME_XSS } });
  const gameId = made.to.split('/').pop();
  const { joinCode } = JSON.parse((await ask(`/api/games/${gameId}/state`, { as: ann })).text);
  for (const p of [bob, cal, dee]) await ask(`/join/${joinCode}`, { as: p, form: { x: '1' } });
  await ask(`/api/games/${gameId}/action`, { as: ann, json: { type: 'start' } });
  ok('four people are playing', JSON.parse((await ask(`/api/games/${gameId}/state`, { as: bob })).text).status === 'active');

  // --- Every page, as everyone ----------------------------------------------------------------------------------
  // out: what somebody signed out gets. in: what an ordinary account gets that has nothing to do with it.
  const [annId, bobId] = [idOf('ann'), idOf('bob')];
  const PAGES = {
    '404.astro': null,
    'accept-terms.astro': ['/accept-terms', 302, 302],
    'account.astro': ['/account', 302, 200],
    'account/email.astro': ['/account/email', 302, 200],
    'account/theme.astro': ['/account/theme', 302, 200],
    'admin.astro': ['/admin', 302, 404],
    'admin/accounts/[id].astro': [`/admin/accounts/${annId}`, 302, 404],
    'app.astro': ['/app', 200, 200],
    'avatars/[id].ts': ['/avatars/aaaaaaaaaaaaaaaaaaaaaa', 401, 404],
    'dev/art.astro': ['/dev/art', 404, 404],
    'dev/checklist.astro': ['/dev/checklist', 404, 404],
    'dev/long-names.ts': ['/dev/long-names', 404, 404],
    'dev/phones.astro': ['/dev/phones', 404, 404],
    'games/[id]/index.astro': [`/games/${gameId}`, 302, 302],
    // Other games' own pages. Asked for by their real address, they only send you to the game.
    'games/[id]/dominoes.astro': [`/games/${gameId}/dominoes`, 302, 302],
    'games/[id]/euchre.astro': [`/games/${gameId}/euchre`, 302, 302],
    'games/[id]/rounds.astro': [`/games/${gameId}/rounds`, 302, 302],
    'games/[id]/scoreboard.astro': [`/games/${gameId}/scoreboard`, 302, 302],
    'games/[id]/settings.astro': [`/games/${gameId}/settings`, 302, 302],
    'games/[id]/stats.astro': [`/games/${gameId}/stats`, 302, 302],
    'games/index.astro': ['/games', 302, 200],
    'games/new.astro': ['/games/new', 302, 200],
    'healthz.ts': ['/healthz', 200, 200],
    'index.astro': ['/', 200, 302],
    'join/[code].astro': [`/join/${joinCode}`, 302, 200],
    'join/index.astro': ['/join', 302, 200],
    'login.astro': ['/login', 200, 302],
    'login/code.astro': ['/login/code', 200, 302],
    'logout.ts': ['/logout', 404, 404],
    'manifest.webmanifest.ts': ['/manifest.webmanifest', 200, 200],
    'more-games.astro': ['/more-games', 200, 200],
    'rules/dominoes.astro': ['/rules/dominoes', 200, 200],
    'rules/euchre.astro': ['/rules/euchre', 200, 200],
    'playtest.astro': ['/playtest', 302, 200],
    'privacy.astro': ['/privacy', 200, 200],
    'reset/[token].astro': ['/reset/nope', 200, 200],
    'rules.astro': ['/rules', 200, 200],
    'signup.astro': ['/signup', 200, 302],
    'stats.astro': ['/stats', 302, 200],
    'terms.astro': ['/terms', 200, 200],
  };
  const pages = fs
    .readdirSync('src/pages', { recursive: true })
    .map((f) => f.replaceAll('\\', '/'))
    .filter((f) => /\.(astro|ts)$/.test(f) && !f.startsWith('api/'));
  ok('every page is in the list here', JSON.stringify(pages.sort()) === JSON.stringify(Object.keys(PAGES).sort()), pages.filter((p) => !(p in PAGES)));
  for (const [name, rule] of Object.entries(PAGES)) {
    if (!rule) continue;
    const [where, out, ordinary] = rule;
    const nobody = await ask(where);
    ok(`${name}: signed out gets ${out}`, nobody.status === out, `${nobody.status} ${nobody.to ?? ''}`);
    if (out === 302) ok(`${name}: and is sent to sign in`, nobody.to?.startsWith('/login') || where === '/accept-terms', nobody.to);
    const stranger = await ask(where, { as: eve });
    ok(`${name}: an outsider gets ${ordinary}`, stranger.status === ordinary, `${stranger.status} ${stranger.to ?? ''}`);
    for (const [who, res] of [['signed out', nobody], ['an outsider', stranger]]) {
      ok(`${name}: ${who} learns nothing about the game`, !/alert\(|onload=x|Ann\b/.test(res.text), res.text.match(/.{40}(alert\(|onload=x|Ann\b).{40}/)?.[0]);
      ok(`${name}: ${who} can’t be framed`, res.headers.get('x-frame-options') === 'DENY' || res.status === 401 || res.status >= 300);
    }
  }

  // --- What every reply carries, and how much anyone can send -----------------------------------------------------
  {
    const page = await ask('/rules', { headers: { 'x-forwarded-proto': 'https' } });
    const sent = {
      'content-security-policy': "object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
      'referrer-policy': 'same-origin',
      'x-content-type-options': 'nosniff',
      'strict-transport-security': 'max-age=31536000',
    };
    for (const [header, value] of Object.entries(sent)) ok(`every page sends ${header}`, page.headers.get(header) === value, page.headers.get(header));
    for (const p of ['/_image', '/_image/', '/_image?href=/icons/icon-192.png&w=10&f=webp']) {
      const res = await ask(p);
      ok(`${p}: nobody can use the image resizer`, res.status === 404 && res.text === 'Not found.', res.status);
    }
    // A request that would work if it were smaller, so only its size can be what stops it. Then the same in
    // pieces, which doesn't say how long it is.
    const name = () => look("SELECT display_name FROM users WHERE username = 'eve'")[0].display_name;
    const type = { 'content-type': 'application/x-www-form-urlencoded' };
    const form = (padding) => `intent=profile&displayName=Padded&x=${'y'.repeat(padding)}`;
    await ask('/account', { as: eve, body: form(100_000), headers: type }).catch(() => {});
    ok('a request over 64 KB does nothing', name() === 'Eve', name());
    const pieces = new ReadableStream({
      start(c) {
        c.enqueue(new TextEncoder().encode(form(100_000)));
        c.close();
      },
    });
    await fetch(`${base}/account`, { method: 'POST', body: pieces, duplex: 'half', redirect: 'manual', headers: { origin: base, cookie: eve, ...type } }).catch(() => {});
    ok('nor does one that doesn’t say how long it is', name() === 'Eve', name());
    await ask('/account', { as: eve, body: form(10), headers: type });
    ok('and a small one works', name() === 'Padded', name());
    await ask('/account', { as: eve, form: { intent: 'profile', displayName: 'Eve' } });
  }

  // --- Signing out, and a new password, on a shared or lost device --------------------------------------------------
  {
    const [here, there] = [(await signIn('fay')).cookie, (await signIn('fay')).cookie];
    const mine = (await ask('/games/new', { as: here, form: { name: 'Mine' } })).to.split('/').pop();
    const [one, two] = [await stream(mine, here), await stream(mine, there)];
    await ask('/logout', { as: here, method: 'POST' });
    ok('signing out ends that sign-in, not just the cookie', (await ask('/games', { as: here })).status === 302);
    ok('and hangs up its open game at once', await until(() => one.ended, 1000));
    ok('and no other', !two.ended && (await ask('/games', { as: there })).status === 200);
    const now = (await signIn('fay')).cookie;
    await ask('/account', { as: now, form: { intent: 'password', currentPassword: PW, newPassword: `${PW}-2`, confirmPassword: `${PW}-2` } });
    ok('a new password signs out every other device', (await ask('/games', { as: there })).status === 302 && (await ask('/games', { as: now })).status === 200);
    ok('and hangs up their open games', await until(() => two.ended, 1000));
  }

  // --- Finding another way to an admin page ---------------------------------------------------------------------
  const targets = ['/admin', `/admin/accounts/${bobId}`, '/api/admin/status', '/api/admin/actions', '/api/admin/accounts', `/api/admin/accounts/${bobId}`];
  const twists = [
    (p) => `${p}/`,
    (p) => p.toUpperCase(),
    (p) => p,
    (p) => `/${p}`,
    (p) => p.replace('/admin', '/%61dmin'),
    (p) => p.replace('/admin', '//admin'),
    (p) => p.replace('/admin', '/./admin'),
    (p) => p.replace('/admin', '/x/../admin'),
    (p) => p.replace('/admin', '/%2e%2e/admin'),
    (p) => (p.lastIndexOf('/') > 0 ? p.replace(/\/([^/]+)$/, '%2f$1') : `/%2f${p.slice(1)}`),
    (p) => `${p}?isAdmin=1&admin=true`,
    (p) => `${p}%23/../../login`,
    (p) => `${p}%00`,
    (p) => p.replace('/admin', '/\\admin'),
    (p) => `${p};jsessionid=1`,
    (p) => `${p}.json`,
    (p) => `/rules/..${p}`,
  ];
  const secrets = /Running the site|Right now|Unfinished games|lastMoveAt|resetUntil|"accounts"|"actions"|@owner/;
  for (const p of targets) {
    for (const [i, twist] of twists.entries()) {
      for (const [who, as] of [['nobody', undefined], ['a host', ann]]) {
        const res = await raw(twist(p), as, { 'x-original-url': p, 'x-rewrite-url': p, 'x-forwarded-user': 'owner' });
        ok(`${twist(p)} shows ${who} nothing (${i})`, !secrets.test(res.text) && (res.status !== 200 || /<title>Sign in/.test(res.text)), `${res.status} ${res.text.slice(0, 200)}`);
      }
    }
    for (const method of ['HEAD', 'OPTIONS', 'PUT', 'PATCH', 'DELETE', 'POST']) {
      const res = await ask(p, { as: ann, method, ...(method === 'POST' || method === 'PUT' || method === 'PATCH' ? { json: { action: 'rename', name: 'Hacked' } } : {}) });
      ok(`${method} ${p} shows a host nothing`, !secrets.test(res.text) && (res.status >= 400 || (method === 'OPTIONS' && res.text === '')), `${res.status}`);
    }
  }
  // An address of an account that exists says exactly what one that doesn't says.
  const real = await ask(`/api/admin/accounts/${bobId}`, { as: ann });
  const fake = await ask('/api/admin/accounts/987654', { as: ann });
  ok('a player can’t tell which accounts exist', real.status === fake.status && real.text === fake.text);

  // --- Somebody holding the owner's phone -------------------------------------------------------------------------
  const phone = (await signIn('owner')).cookie;
  {
    // Signing in gives the password, so take that proof away: this phone has been signed in for weeks.
    await ask('/api/admin/unlock', { as: phone, method: 'DELETE' });
    ok('a sign-in from sign-up hasn’t given its password again', (await ask('/admin', { as: owner })).text.includes('Unlock changes'));
    const before = world();
    const page = `/admin/accounts/${bobId}`;
    for (const [what, fields] of [['add an email', { intent: 'add', email: 'thief@example.com' }], ['add one with a wrong password', { intent: 'add', email: 'thief@example.com', password: 'guess' }]]) {
      ok(`a phone left signed in can’t ${what}`, (await ask('/account/email', { as: phone, form: fields })).status === 400 && !mails.length);
    }
    ok('or choose a new password without the old one', (await ask('/account', { as: phone, form: { intent: 'password', newPassword: 'thief-password', confirmPassword: 'thief-password' } })).text.includes('over 10 minutes'));
    for (const action of ['resetLink', 'rename', 'removePhoto', 'removeEmail', 'signOut', 'disable', 'enable', 'giveAdmin', 'takeAdmin', 'delete', 'makeHost']) {
      const fields = { action, name: 'Hacked', confirm: 'bob', gameId, userId: String(bobId) };
      const viaForm = await ask(page, { as: phone, form: fields });
      ok(`${action} by form needs the password`, viaForm.status === 400 && viaForm.text.includes('Enter your password again first'), viaForm.status);
      ok(`${action} by form shows no link`, !viaForm.text.includes('/reset/'));
      if (action !== 'makeHost') {
        const viaJson = await ask(`/api${page}`, { as: phone, json: fields });
        ok(`${action} as JSON needs the password`, viaJson.status === 403 && JSON.parse(viaJson.text).needsPassword === true, viaJson.text);
      }
    }
    ok('pausing sign-ups needs the password', (await ask('/admin', { as: phone, form: { intent: 'signups', paused: 'yes' } })).status === 400);
    const cat = await ask('/admin', { as: phone, form: { intent: 'removeAvatar', cat: 'bot-1' } });
    // It has no photo to remove, so the words are what show why it was refused.
    ok('a cat’s photo needs the password', cat.status === 400 && cat.text.includes('Enter your password again first'), cat.status);
    ok('a backup needs the password', (await ask('/admin', { as: phone, form: { intent: 'backup', password: '' } })).status === 400);
    ok('making a host needs the password', (await ask(`/api/admin/games/${gameId}/host`, { as: phone, json: { userId: bobId } })).status === 403);
    ok('the page offers nothing to press', !/name="action"/.test((await ask(page, { as: phone })).text));
    const guesses = await Promise.all(Array.from({ length: 25 }, (_, i) => ask('/api/admin/unlock', { as: phone, json: { password: `guess-${i}` } })));
    // Three of the ten have gone already: on the email address, the new password and the backup. Leaving the password out isn’t a guess.
    ok('25 guesses at once: ten in all are looked at, the rest refused', guesses.filter((g) => g.status === 403).length === 7 && guesses.filter((g) => g.status === 429).length === 18, guesses.map((g) => g.status));
    ok('after that the right password is refused too', (await ask('/api/admin/unlock', { as: phone, json: { password: PW } })).status === 429);
    const change = await ask('/account', { as: phone, form: { intent: 'password', currentPassword: PW, newPassword: 'stolen-phone-pw', confirmPassword: 'stolen-phone-pw' } });
    ok('and the Account page gives no more tries', change.status === 400 && change.text.includes('Too many attempts'), change.status);
    ok('and so is a backup, which shares the limit', (await ask('/api/admin/backup', { as: phone, json: { password: PW } })).status === 429);
    ok('none of it changed anything', world() === before);
  }

  // --- The owner, at last ----------------------------------------------------------------------------------------
  const desk = (await signIn('owner')).cookie; // Signing in counts as giving the password.
  const account = (username) => `/admin/accounts/${idOf(username)}`;
  const act = (username, action, more = {}) => ask(account(username), { as: desk, form: { action, ...more } });
  {
    const list = await ask('/admin?q=' + encodeURIComponent(GAME_XSS), { as: desk });
    const all = await ask('/admin', { as: desk });
    const one = await ask(account('bob'), { as: desk });
    for (const [name, res] of [['the search', list], ['the account list', all], ['an account', one]]) {
      ok(`${name} works`, res.status === 200, res.status);
      ok(`${name} writes names as text`, !planted(res.text).length, planted(res.text));
      ok(`${name} is never cached`, res.headers.get('cache-control') === 'no-store');
      ok(`${name} can’t be framed`, res.headers.get('content-security-policy')?.includes("frame-ancestors 'none'"));
    }
    ok('names do show, escaped', /&quot;&gt;&lt;img src=x&gt;|&#34;&gt;&lt;img src=x&gt;|"&gt;&lt;img src=x&gt;/.test(all.text));
    // From this site, or it wouldn't be looked at at all.
    const here = { 'sec-fetch-site': 'same-origin' };
    const said = await ask(`${account('bob')}?done=${encodeURIComponent('<b>hi</b>')}`, { as: desk, headers: here });
    ok('the address bar can’t put words on the page', !said.text.includes('hi</b>') && !said.text.includes('role="status"'));
    for (const key of ['constructor', '__proto__', 'toString']) {
      ok(`nor can ?done=${key}`, !(await ask(`${account('bob')}?done=${key}`, { as: desk, headers: here })).text.includes('role="status"'));
    }
    // A link somebody else sent can't say a thing was done. Only this site's own redirect can.
    for (const p of [`${account('bob')}?done=disable`, '/admin?cat=bot-1&photo=removed']) {
      const from = async (site) => (await ask(p, { as: desk, headers: { 'sec-fetch-site': site } })).text.includes('role="status"');
      ok(`${p} says nothing when it came from elsewhere`, !(await from('cross-site')) && !(await from('same-site')) && !(await from('none')) && !(await from(undefined)));
      ok(`${p} works from here`, await from('same-origin'));
      const referred = async (referer) => (await ask(p, { as: desk, headers: { referer } })).text.includes('role="status"');
      ok(`${p} goes by the Referer when that’s all there is`, (await referred(`${base}/admin`)) && !(await referred('https://evil.example/admin')) && !(await referred(`http://evil.example/?${base}`)));
    }
    ok('an admin still can’t open somebody’s game', (await ask(`/games/${gameId}`, { as: desk })).status === 302);
    ok('or its cards, chat or stream', (await Promise.all(['state', 'chat', 'events', 'hands/1'].map((w) => ask(`/api/games/${gameId}/${w}`, { as: desk })))).every((r) => r.status === 404));
  }

  // A reset link: right address whatever the request claims, shown once, and dead after one use.
  {
    const forged = await ask(account('dee'), { as: desk, form: { action: 'resetLink' }, headers: { 'x-forwarded-host': 'evil.example', origin: 'http://evil.example' } });
    ok('a forged host gets no link', !forged.text.includes('/reset/') && forged.status >= 300, forged.status);
    const res = await act('dee', 'resetLink');
    const link = res.text.match(/value="([^"]*\/reset\/([\w-]+))"/);
    ok('the link is on the site’s own address', link?.[1].startsWith(`${SITE}/reset/`), link?.[1]);
    ok('the reply with a link is never cached', res.headers.get('cache-control') === 'no-store');
    ok('nor is the page it opens', (await ask(`/reset/${link[2]}`)).headers.get('cache-control') === 'no-store');
    // Everywhere else an admin sees somebody's name.
    const refused = await act('bob', 'removePhoto');
    const record = await ask('/admin', { as: desk });
    for (const [name, page, says] of [['the reply with a link', res, 'Reset link for'], ['a refusal', refused, 'have a photo'], ['the record', record, '@owner (Owner) made a reset link for']]) {
      ok(`${name} says so`, page.text.replace(/\s+/g, ' ').includes(says));
      ok(`${name} writes names as text`, !planted(page.text).length, planted(page.text));
    }
    const { actions } = JSON.parse((await ask('/api/admin/actions', { as: desk })).text);
    ok('the record says who by username, which can’t be changed', actions[0].action === 'resetLink' && actions[0].person.handle === '@dee' && actions[0].admin.handle === '@owner');
    ok('the page never shows it again', !(await ask(account('dee'), { as: desk })).text.includes(link[2]));
    const open = await stream(gameId, dee);
    const use = (password) => ask(`/reset/${link[2]}`, { form: { password, confirmPassword: password } });
    const both = await Promise.all([use('the-first-password'), use('the-second-password')]);
    ok('two people using it at once: one gets in', both.filter((r) => r.cookie).length === 1, both.map((r) => r.status));
    ok('it signs the old device out', (await ask('/account', { as: dee })).status === 302);
    ok('and hangs up its open game', await until(() => open.ended));
    ok('it’s dead afterwards', !(await use('the-third-password')).cookie);
    ok('the token is in neither the log nor the database', !log.includes(link[2]) && !world().includes(link[2]));
  }

  // --- Shut out ----------------------------------------------------------------------------------------------------
  {
    const spare = (await signIn('cal')).cookie;
    const open = [await stream(gameId, cal), await stream(gameId, spare)];
    const watching = await stream(gameId, bob);
    // Requests already on their way, with the last bytes held back.
    const late = [
      ['a chat message', await halfSend(`/api/games/${gameId}/chat`, cal, JSON.stringify({ text: 'from beyond the door' }), 'application/json')],
      ['a new name', await halfSend('/account', cal, 'intent=profile&displayName=StillHere', 'application/x-www-form-urlencoded')],
      ['a photo', await halfSend('/api/account/avatar', cal, 'not really a photo', 'image/jpeg')],
      ['a new game', await halfSend('/games/new', cal, 'name=StillHere', 'application/x-www-form-urlencoded')],
    ];
    ok('switching off works', (await act('cal', 'disable')).to?.endsWith('?done=disable'));
    const before = world();
    ok('both open games are hung up at once', await until(() => open.every((s) => s.ended), 1000));
    ok('the rest of the table isn’t', !watching.ended);
    for (const [what, finish] of late) {
      const res = await finish();
      ok(`${what} held back until after is refused`, res.status === 401 || res.text.includes('/login'), res.text.slice(0, 200));
    }
    for (const as of [cal, spare]) {
      for (const p of ['/games', '/account', `/games/${gameId}`, '/stats']) ok(`${p} sends them to sign in`, (await ask(p, { as })).to?.startsWith('/login'));
      ok('their live stream won’t reopen', (await ask(`/api/games/${gameId}/events`, { as })).status === 401);
      ok('they can’t play', (await ask(`/api/games/${gameId}/action`, { as, json: { type: 'leave' } })).status === 401);
    }
    const tried = await signIn('cal');
    ok('the right password says it’s switched off', !tried.cookie && tried.text.includes('switched off'));
    ok('a wrong one doesn’t', !(await signIn('cal', 'wrong')).text.includes('switched off'));
    ok('none of it changed anything', world() === before);
    watching.close();
    await act('cal', 'enable');
    ok('switched back on, the old password works', !!(await signIn('cal')).cookie);
    ok('the old sign-ins don’t', (await ask('/games', { as: cal })).status === 302);
  }

  // Deleted, with a table still waiting for them.
  {
    const cookie = (await signIn('cal')).cookie;
    const open = await stream(gameId, cookie);
    const late = await halfSend('/account', cookie, 'intent=profile&displayName=StillHere', 'application/x-www-form-urlencoded');
    const table = JSON.stringify(look('SELECT state, version, updated_at FROM games WHERE id = ?', gameId).concat(look('SELECT * FROM game_players WHERE game_id = ?', gameId)));
    ok('the wrong name typed deletes nobody', (await act('cal', 'delete', { confirm: 'bob' })).status === 400 && idOf('cal') > 0);
    const page = account('cal');
    const ten = await Promise.all(Array.from({ length: 10 }, () => ask(page, { as: desk, form: { action: 'delete', confirm: 'cal' } })));
    ok('deleting ten times at once does it once', ten.filter((r) => r.to === '/admin#accounts').length === 1 && look("SELECT COUNT(*) AS n FROM admin_actions WHERE action = 'delete'")[0].n === 1, ten.map((r) => r.status));
    ok('the account is gone from /admin', (await ask(page, { as: desk })).status === 404);
    ok('their open game is hung up', await until(() => open.ended, 1000));
    await late();
    ok('a rename held back until after changes nothing', look("SELECT display_name FROM users WHERE username LIKE 'deleted:%'")[0].display_name === 'Former player');
    ok('the game itself wasn’t touched', table === JSON.stringify(look('SELECT state, version, updated_at FROM games WHERE id = ?', gameId).concat(look('SELECT * FROM game_players WHERE game_id = ?', gameId))));
    ok('the table sees “Former player”', (await ask(`/api/games/${gameId}/state`, { as: ann })).text.includes('Former player'));
    ok('they can’t sign in', !(await signIn('cal')).cookie && !(await signIn(look("SELECT username FROM users WHERE username LIKE 'deleted:%'")[0].username, '')).cookie);
  }

  // --- Hosts ----------------------------------------------------------------------------------------------------------
  {
    const game = () => look('SELECT owner_id FROM games WHERE id = ?', gameId)[0].owner_id;
    const move = (as, userId) => ask(`/api/games/${gameId}/action`, { as, json: { type: 'makeHost', userId } });
    ok('a player can’t make themselves host', (await move(bob, bobId)).status === 403 && game() === annId);
    ok('nor on the settings page', (await ask(`/games/${gameId}/settings`, { as: bob, form: { intent: 'host', userId: String(bobId), confirm: 'on' } })).status === 302 && game() === annId);
    ok('an outsider can’t either', (await move(eve, idOf('eve'))).status === 403 && game() === annId);
    ok('the host can’t hand it to an outsider', (await move(ann, idOf('eve'))).status === 400 && game() === annId);
    ok('or to somebody deleted', (await move(ann, look("SELECT id FROM users WHERE username LIKE 'deleted:%'")[0].id)).status === 400 && game() === annId);
    const settings = await ask(`/games/${gameId}/settings`, { as: ann });
    ok('the settings page writes names as text', settings.status === 200 && !planted(settings.text).length);
    // Two people can go by one name, so the boxes start with a seat or a username, and with nobody chosen.
    const boxes = [settings, await ask(account('ann'), { as: desk })].map((r) => r.text.match(/<select[^>]*name="userId"[^]*?<\/select>/)?.[0].replace(/\s+/g, ' ') ?? '');
    ok('choosing a host goes by username', /> ?Seat 2 · @bob · /.test(boxes[0]) && /> ?Seat 4 · @dee · /.test(boxes[0]) && /> ?@bob · /.test(boxes[1]) && /> ?@dee · /.test(boxes[1]), boxes[0]);
    ok('and starts with nobody chosen', boxes.every((b) => /<option value(="")? selected( disabled)?/.test(b) && b.match(/ selected/g).length === 1), boxes[0]);
    ok('and needs the box ticked', (await ask(`/games/${gameId}/settings`, { as: ann, form: { intent: 'host', userId: String(bobId) } })).status !== 303 && game() === annId);
    ok('the host can hand it on', (await ask(`/games/${gameId}/settings`, { as: ann, form: { intent: 'host', userId: String(bobId), confirm: 'on' } })).status === 303 && game() === bobId);
    const hosted = await ask(account('ann'), { as: desk });
    ok('a host’s name is text on another player’s page', hosted.text.includes('hosts it') && !planted(hosted.text).length, planted(hosted.text));
    ok('and then has no say in it', (await move(ann, annId)).status === 403 && (await ask(`/games/${gameId}/settings`, { as: ann })).status === 302);
    const there = () => look('SELECT id FROM games WHERE id = ?', gameId).length === 1;
    const drop = (as) => ask('/games', { as, form: { intent: 'delete', id: gameId } });
    ok('a player can’t delete the game from their games page', (await drop(ann)).status === 403 && there());
    ok('nor by JSON', (await ask(`/api/games/${gameId}`, { as: ann, method: 'DELETE' })).status === 403 && there());
    const outside = await drop(eve);
    ok('an outsider is told what they’d be told about no game at all', outside.to === '/games?notice=missing' && outside.to === (await ask('/games', { as: eve, form: { intent: 'delete', id: 'nothing' } })).to && there());
    ok('nor can another website do it for the host', (await ask('/games', { as: bob, form: { intent: 'delete', id: gameId }, headers: { origin: 'https://evil.example' } })).status === 403 && there());
    ok('nor the host, from the games page, while it’s being played', (await drop(bob)).status === 409 && there());
    ok('the settings page needs the box ticked', (await ask(`/games/${gameId}/settings`, { as: bob, form: { intent: 'delete' } })).status === 400 && there());
    ok('an admin can move it back', (await ask(`/api/admin/games/${gameId}/host`, { as: desk, json: { userId: annId } })).status === 200 && game() === annId);
    // An admin's own name can be anything too.
    await ask('/account', { as: desk, form: { intent: 'profile', displayName: XSS[0] } });
    const record = await ask('/admin', { as: desk });
    ok('the record says which game', record.text.replace(/\s+/g, ' ').includes('made a new host:') && JSON.parse((await ask('/api/admin/actions', { as: desk })).text).actions[0].game.id === gameId);
    ok('and writes the game’s name, and the admin’s, as text', record.text.includes('in “') && !record.text.includes('(Owner)') && !planted(record.text).length, planted(record.text));
  }

  // --- Email ----------------------------------------------------------------------------------------------------------
  {
    const codeOf = (m) => m?.subject.match(/^(\d{6}) /)?.[1];
    const wrong = (code) => String((Number(code) + 1) % 1_000_000).padStart(6, '0');
    const from = () => ({ 'fly-client-ip': `203.0.113.${ips++}` });
    const jar = (...parts) => parts.filter(Boolean).join('; ');
    const post = (where, form, cookie, headers = {}) => ask(where, { as: cookie, form, headers: { ...from(), ...headers } });

    const [gwen, gwenLaptop, hal] = [(await signIn('gwen')).cookie, (await signIn('gwen')).cookie, (await signIn('hal')).cookie];
    ok('the games page asks for an email', (await ask('/games', { as: gwen })).text.includes('Add your email'));
    const later = await post('/account/email', { intent: 'later' }, gwen);
    ok('“Not now” puts it away', !(await ask('/games', { as: jar(gwen, later.cookies[0].split(';')[0]) })).text.includes('/account/email'));

    // Adding one.
    mails.length = 0;
    const asked = await post('/account/email', { intent: 'add', email: 'Gwen@Example.com', password: PW }, gwen);
    ok('adding an address sends one email, to that address', asked.status === 303 && mails.length === 1 && mails[0].to === 'Gwen@Example.com', JSON.stringify(mails));
    ok('from this site, with its key', mails[0]?.from === 'Cards <hello@mail.cards.example>' && mails[0].key === `Bearer ${MAIL_KEY}`);
    ok('with nothing a player typed and no link in it', !/onx|img|gwen\b|https?:|href/i.test(`${mails[0]?.subject} ${mails[0]?.text} ${mails[0]?.html}`));
    const flags = asked.cookies.find((c) => c.startsWith('hearts_code=')) ?? '';
    ok('scripts and other sites can’t use the code’s cookie', /HttpOnly/i.test(flags) && /SameSite=Lax/i.test(flags) && /Path=\//i.test(flags), flags);
    const box = await ask('/account/email', { as: jar(gwen, asked.code) });
    ok('the page waits for the code, and never says it', box.text.includes('one-time-code') && box.text.includes('Gwen@Example.com') && !box.text.includes(codeOf(mails[0])));
    ok('it isn’t cached', box.headers.get('cache-control') === 'no-store');
    ok('somebody else can’t save it to their own account', (await post('/account/email', { intent: 'verify', code: codeOf(mails[0]) }, jar(hal, asked.code))).status === 400);
    ok('or sign in with it', !(await post('/login/code', { intent: 'verify', code: codeOf(mails[0]) }, asked.code)).cookie);
    ok('nor can another browser of hers', (await post('/account/email', { intent: 'verify', code: codeOf(mails[0]) }, gwenLaptop)).status === 400);
    ok('nothing is saved yet', look('SELECT COUNT(email) AS n FROM users')[0].n === 0);
    const held = await halfSend('/account/email', jar(gwenLaptop, asked.code), `intent=verify&code=${codeOf(mails[0])}`, 'application/x-www-form-urlencoded');
    await ask('/logout', { as: gwenLaptop, method: 'POST' });
    await held();
    ok('or by a request held back until after signing out', look('SELECT COUNT(email) AS n FROM users')[0].n === 0);
    const saved = await post('/account/email', { intent: 'verify', code: codeOf(mails[0]) }, jar(gwen, asked.code));
    ok('the right code saves it', saved.to === '/account?email=saved' && look("SELECT email FROM users WHERE username = 'gwen'")[0].email === 'Gwen@Example.com', saved.status);
    ok('a link from elsewhere can’t say so', !(await ask('/account?email=saved', { as: hal, headers: { 'sec-fetch-site': 'cross-site' } })).text.includes('role="status"'));

    // Who can see it.
    for (const [who, as] of [['hal', hal], ['ann', ann], ['nobody', undefined]]) {
      for (const p of ['/', '/games', '/stats', '/account', '/account/email', `/games/${gameId}`, `/api/games/${gameId}/state`, '/login', '/login/code', '/api/account/email', '/api/admin/accounts']) {
        ok(`${p} doesn’t show ${who} her address`, !/gwen@example/i.test((await ask(p, { as })).text));
      }
    }
    ok('an admin sees it', (await ask(account('gwen'), { as: desk })).text.includes('Gwen@Example.com'));

    // Asking for a code signed out: the same for an address with an account and one without.
    mails.length = 0;
    const plain = (text) => text.replace(/[\w.]+@example\.com/gi, 'ADDRESS').replace(/\d+ (try|tries) left/, 'N left');
    const seen = [];
    for (const email of ['gwen@example.com', 'nobody@example.com']) {
      const sent = await post('/login/code', { intent: 'send', username: email });
      const page = await ask('/login/code', { as: sent.code });
      const miss = await post('/login/code', { intent: 'verify', code: '000000' }, sent.code);
      const viaApi = await ask('/api/auth/code', { json: { email }, headers: from() });
      seen.push(JSON.stringify([sent.status, sent.to, sent.text, sent.cookies.map((c) => c.replace(/=[^;]+/g, '')), page.status, plain(page.text), miss.status, plain(miss.text), viaApi.status, viaApi.text]));
    }
    ok('nobody can find out who has an account', seen[0] === seen[1], [...seen[0]].findIndex((c, i) => c !== seen[1][i]));
    await until(() => mails.length === 2);
    ok('and only the one that has is written to', mails.length === 2 && mails.every((m) => m.to === 'Gwen@Example.com'), JSON.stringify(mails.map((m) => m.to)));

    // Guessing.
    mails.length = 0;
    const target = await post('/login/code', { intent: 'send', username: 'hal' });
    ok('no email on the account, no email sent', target.status === 303 && !mails.length);
    const mine = await post('/login/code', { intent: 'send', username: 'gwen' });
    await until(() => mails.length);
    ok('asking by username doesn’t show the address', !/gwen@example/i.test((await ask('/login/code', { as: mine.code })).text));
    const code = codeOf(mails[0]);
    const burst = await Promise.all([...Array.from({ length: 30 }, () => post('/login/code', { intent: 'verify', code: wrong(code) }, mine.code)), post('/login/code', { intent: 'verify', code }, mine.code)]);
    ok('30 guesses at once and then the right one: too late', !burst.some((r) => r.cookie), burst.map((r) => r.status));
    const once = await post('/login/code', { intent: 'send', username: 'GWEN@example.com' }, undefined);
    await until(() => mails.length === 2);
    const both = await Promise.all(Array.from({ length: 10 }, () => post('/login/code', { intent: 'verify', code: codeOf(mails[1]) }, once.code)));
    ok('one code signs in once, however fast it’s sent', both.filter((r) => r.cookie).length === 1, both.map((r) => r.status));
    const inByCode = both.find((r) => r.cookie)?.cookie;
    ok('as her', (await ask('/account', { as: inByCode })).text.includes('Gwen@Example.com'));

    // A forgotten password.
    ok('just in by code, the old password isn’t asked for', !(await ask('/account', { as: inByCode })).text.includes('name="currentPassword"') && (await ask('/account', { as: gwen })).text.includes('name="currentPassword"'));
    mails.length = 0;
    const chosen = { intent: 'password', newPassword: 'gwens-new-password', confirmPassword: 'gwens-new-password' };
    ok('and the page says whose it is, since two people may share a mailbox', /You’re signed in as [^@]*\(@gwen\)/.test((await ask('/games?notice=code', { as: inByCode })).text) && (await ask('/account', { as: inByCode })).text.replace(/\s+/g, ' ').includes('(@gwen). You’ve just come in'));
    const done = await post('/account', chosen, inByCode);
    ok('a new one can be chosen', done.status === 200);
    ok('and says where codes go, in case that isn’t hers', done.text.includes('Codes for signing in go to Gwen@Example.com'));
    ok('once', (await post('/account', { ...chosen, newPassword: 'again-and-again', confirmPassword: 'again-and-again' }, inByCode)).status === 400);
    ok('which signs out her other devices', (await ask('/games', { as: gwen })).status === 302);
    ok('and the promise of ten minutes is gone with it', !(await ask('/games?notice=code', { as: inByCode })).text.includes('10 minutes'));
    await until(() => mails.length);
    const said = await post('/account/email', { intent: 'remove', password: 'wrong' }, inByCode);
    ok('a wrong password doesn’t take the address off', said.status === 400 && said.text.includes('role="alert"'));
    ok('and tells her', mails.length === 1 && mails[0].to === 'Gwen@Example.com' && mails[0].subject.includes('was changed'));
    ok('the new one works with her address', !!(await signIn('gwen@EXAMPLE.com', 'gwens-new-password')).cookie && !(await signIn('gwen', PW)).cookie);

    // Things typed to cause trouble.
    for (const nasty of [...XSS, GAME_XSS, "a'onx=1@example.com", 'a@example.com\r\nBcc: b@example.com', 'x'.repeat(5000), '']) {
      const res = await post('/login/code', { intent: 'send', username: nasty });
      const page = res.status === 303 ? await ask('/login/code', { as: res.code }) : res;
      ok(`${JSON.stringify(nasty.slice(0, 30))} is only ever text`, !planted(page.text).length && !res.cookies.some((c) => c.includes('Bcc')), planted(page.text));
      const own = await post('/account/email', { intent: 'add', email: nasty, password: PW }, hal);
      // The one with a quote in it is odd, but a real address could look like that, so it's sent to.
      const real = nasty.startsWith("a'");
      ok('on your own account too', own.status === (real ? 303 : 400) && !planted(own.text).length, own.status);
    }
    ok('and nothing else was sent', mails.length === 2 && mails[1].to === "a'onx=1@example.com", JSON.stringify(mails.map((m) => m.to)));
    for (const next of ['//evil.example', 'https://evil.example', '/\\evil.example', '/%0d%0aSet-Cookie: x=1']) {
      const res = await post(`/login/code?next=${encodeURIComponent(next)}`, { intent: 'send', username: `next${ips}@example.com`, next });
      ok(`it never leads to ${next}`, res.to === '/login/code' || (!/evil/.test(next) && res.to?.startsWith('/login/code?next=%2F%25')), res.to);
    }
    for (const [where, form] of [['/login/code', { intent: 'send', username: 'gwen' }], ['/account/email', { intent: 'later' }], ['/account/email', { intent: 'remove', password: PW }]]) {
      ok(`another website can’t post to ${where}`, (await post(where, form, hal, { origin: 'https://evil.example' })).status === 403);
    }
    const crowd = { 'fly-client-ip': '203.0.113.250' };
    const many = await Promise.all(Array.from({ length: 40 }, (_, i) => ask('/api/auth/code', { json: { email: `m${i}@example.com` }, headers: crowd })));
    ok('one place can’t ask for code after code', many.filter((r) => r.status === 200).length === 15 && many.filter((r) => r.status === 429).length === 25);

    {
      // Back from Mail, the app starts again at the sign-in page.
      mails.length = 0;
      const a = await ask('/login/code', { form: { intent: 'send', username: 'nobody-else@example.com' }, headers: { ...from(), 'x-forwarded-proto': 'https' } });
      const cookie = a.cookies.find((c) => c.startsWith('hearts_code='));
      ok('the code’s cookie outlives the app being closed, and stays on https', /; Expires=/i.test(cookie) && /; Secure/i.test(cookie), cookie);
      ok('the sign-in page goes back to the box for the code', (await ask('/login', { as: a.code })).to === '/login/code');
      ok('unless they want to use their password', (await ask('/login?password', { as: a.code })).status === 200);
      ok('and a password still works while a code is waiting', !!(await ask('/login', { as: a.code, form: { username: 'hal', password: PW }, headers: from() })).cookie);
      ok('the page with the address on it isn’t cached', (await ask('/login/code', { as: a.code })).headers.get('cache-control') === 'no-store');
      const soon = await ask('/login/code', { as: a.code, form: { intent: 'again' }, headers: from() });
      ok('a second tap on “Send it again” doesn’t kill the first code', soon.status === 400 && !soon.code, soon.status);
      const again = await ask('/login/code', { form: { intent: 'send', username: 'gwen' }, headers: from() });
      ok('the page never says an email went to somebody who has none', /If <strong[^>]*>gwen<\/strong> has an account/.test((await ask('/login/code', { as: again.code })).text.replace(/\s+/g, ' ')));
      for (const next of ['//evil.example', 'https://evil.example', '/\\evil.example']) {
        ok(`signed in already, it never leads to ${next}`, (await ask(`/login/code?next=${encodeURIComponent(next)}`, { as: hal })).to === '/games');
      }
      // Signed in with a code, straight to somewhere else.
      await until(() => mails.length);
      const code = codeOf(mails.at(-1));
      const evil = await ask('/login/code', { as: again.code, form: { intent: 'verify', code, next: 'https://evil.example/x' }, headers: from() });
      ok('nor after the code', !!evil.cookie && !/evil/.test(evil.to), evil.to);
      ok('a new password has to be typed the same twice', (await post('/account', { intent: 'password', newPassword: 'one-new-password', confirmPassword: 'another-password' }, evil.cookie)).status === 400);
      ok('and the games page offers a new password', (await ask('/games?notice=code', { as: evil.cookie })).text.includes('href="/account#password"'));
      ok('nobody who has an address is asked for one', !(await ask('/games', { as: evil.cookie })).text.includes('Add your email'));
      ok('the password box is there unless you’ve just used a code', /name="password"[^>]*required/.test((await ask('/account/email', { as: hal })).text) && (await ask('/account/email', { as: evil.cookie })).text.match(/name="password"/g).length === 1);
    }
    {
      // An admin who signs in with a code can't change anything until they give the password. By page and by JSON.
      const j = (where, method, json, as) => ask(where, { as, method, json, headers: from() });
      const mailTo = async (to) => {
        const is = (m) => m.to === to && codeOf(m);
        await until(() => mails.some(is));
        return codeOf(mails.findLast(is) ?? { subject: '' });
      };
      await act('kim', 'giveAdmin');
      const kim = (await signIn('kim')).cookie;
      mails.length = 0;
      ok('the wrong password adds nothing by JSON', (await j('/api/account/email', 'POST', { email: 'kim@example.com', password: 'x' }, kim)).status === 400 && !mails.length);
      const add = await j('/api/account/email', 'POST', { email: 'kim@example.com', password: PW }, kim);
      const put = await j('/api/account/email', 'PUT', { code: await mailTo('kim@example.com') }, jar(kim, add.code));
      ok('an address can be added by JSON', put.status === 200 && put.text === '{"email":"kim@example.com"}', put.text);
      const mine = await ask('/api/account/email?id=' + idOf('gwen'), { as: kim });
      ok('and seen, by its owner', mine.text === '{"email":"kim@example.com","on":true}' && mine.headers.get('cache-control') === 'no-store', mine.text);
      for (const way of ['page', 'JSON']) {
        mails.length = 0;
        const sent = way === 'page' ? await post('/login/code', { intent: 'send', username: 'kim' }) : await j('/api/auth/code', 'POST', { email: 'kim@example.com' });
        const code = await mailTo('kim@example.com');
        const inn = way === 'page' ? await post('/login/code', { intent: 'verify', code }, sent.code) : await j('/api/auth/verify', 'POST', { code }, sent.code);
        ok(`a code signs an admin in by ${way}`, !!inn.cookie && (way === 'page' || inn.text === '{"ok":true}'), inn.text.slice(0, 100));
        ok(`with changes locked (${way})`, (await ask('/admin', { as: inn.cookie })).text.includes('Unlock changes'));
        ok(`and a new password on offer (${way})`, !(await ask('/account', { as: inn.cookie })).text.includes('name="currentPassword"'));
      }
      // Changing it by JSON keeps this device signed in, and ends the others.
      const other = (await signIn('kim')).cookie;
      mails.length = 0;
      const move = await j('/api/account/email', 'POST', { email: 'kim2@example.com', password: PW }, kim);
      await j('/api/account/email', 'PUT', { code: await mailTo('kim2@example.com') }, jar(kim, move.code));
      ok('a change by JSON keeps this device, and only it', (await ask('/games', { as: kim })).status === 200 && (await ask('/games', { as: other })).status === 302);
      ok('taking it off by JSON needs the password', (await j('/api/account/email', 'DELETE', { password: 'x' }, kim)).status === 400 && look('SELECT email FROM users WHERE id = ?', idOf('kim'))[0].email === 'kim2@example.com');
      ok('and works with it', (await j('/api/account/email', 'DELETE', { password: PW }, kim)).text === '{"email":null}');
      await act('kim', 'takeAdmin');
    }
    {
      // On the page: changing keeps this device, and removing needs the password.
      const laptop = (await signIn('ivy')).cookie;
      for (const address of ['ivy@example.com', 'ivy2@example.com']) {
        mails.length = 0;
        const a = await post('/account/email', { intent: 'add', email: address, password: PW }, ivy);
        await until(() => mails.some((m) => m.to === address));
        await post('/account/email', { intent: 'verify', code: codeOf(mails.find((m) => m.to === address)) }, jar(ivy, a.code));
      }
      ok('changing it on the page keeps this device, and only it', (await ask('/games', { as: ivy })).status === 200 && (await ask('/games', { as: laptop })).status === 302);
      ok('the wrong password doesn’t take it off, and says so', (await post('/account/email', { intent: 'remove', password: 'x' }, ivy)).status === 400);
      ok('the right one does', (await post('/account/email', { intent: 'remove', password: PW }, ivy)).to === '/account?email=removed' && look("SELECT email FROM users WHERE username = 'ivy'")[0].email === null);
      // Somebody else's address: their name is only text.
      mails.length = 0;
      const a = await post('/account/email', { intent: 'add', email: 'gwen@example.com', password: PW }, ivy);
      await until(() => mails.some((m) => m.to === 'gwen@example.com'));
      const taken = await post('/account/email', { intent: 'verify', code: codeOf(mails.find((m) => m.to === 'gwen@example.com')) }, jar(ivy, a.code));
      ok('“already on …’s account” is only text', taken.text.includes('already on') && !planted(taken.text).length, planted(taken.text));
    }
    {
      ok('the code’s cookie goes to every page', /; Path=\/(;|$)/i.test(flags), flags);
      const login = (await ask('/login')).text;
      ok('the button for a code goes to its own page without a password', /<button[^>]*formaction="\/login\/code"[^>]*formnovalidate/.test(login));
      for (const nasty of XSS) {
        const res = await ask('/login', { form: { username: nasty, password: 'x' }, headers: from() });
        ok(`${nasty} is only text on the sign-in page`, !planted(res.text).length, planted(res.text));
      }
      ok('“Not now” lasts after the app is closed', /Max-Age=\d{7}/i.test(later.cookies[0]), later.cookies[0]);
      // One place, whatever else it says about where it is, and then somewhere else.
      const tries = [];
      for (let i = 0; i < 17; i++) tries.push((await ask('/login/code', { form: { intent: 'send', username: `page${i}@example.com` }, headers: { 'fly-client-ip': '203.0.113.251', 'x-forwarded-for': `192.0.2.${i}` } })).status);
      ok('the page has the same limit for one place', tries.filter((s) => s === 303).length === 15, tries);
      ok('and nobody else is stopped by it', (await post('/login/code', { intent: 'send', username: 'page-else@example.com' })).status === 303);
      const guesses = await Promise.all(Array.from({ length: 45 }, () => ask('/api/auth/verify', { json: { code: '000000' }, headers: { 'fly-client-ip': '203.0.113.252' } })));
      ok('45 guesses from one place: 40 looked at', guesses.filter((r) => r.status === 429).length === 5, guesses.map((r) => r.status));
      ok('and nobody else is stopped by it', (await ask('/api/auth/verify', { json: { code: '000000' }, headers: from() })).status === 400);
      ok('a refusal says why', (await post('/account/email', { intent: 'add', email: 'x@example.com', password: 'no' }, hal)).text.includes('role="alert"'));
      ok('an admin’s page has the button to take an address off', (await ask(account('gwen'), { as: desk })).text.includes('value="removeEmail"'));
    }

    // Joining by email.
    {
      const j = (where, json, as) => ask(where, { as, json, headers: from() });
      const lastTo = async (to) => {
        await until(() => mails.some((m) => m.to === to));
        return codeOf(mails.findLast((m) => m.to === to));
      };
      const people = () => look('SELECT COUNT(*) AS n FROM users')[0].n;
      const byEmail = (address) => look('SELECT * FROM users WHERE email_key = ?', address)[0];
      const start = await ask('/signup');
      ok('the sign-up page asks for an email, and no password', start.text.includes('name="email"') && !start.text.includes('type="password"') && !start.text.includes('name="username"'));
      const before = people();
      const old = await ask('/signup', { form: { username: 'zoe', displayName: 'Zoe', password: PW, confirmPassword: PW, agreeTerms: 'on' }, headers: from() });
      ok('the old form makes nothing any more', !old.cookie && old.status === 400 && people() === before);

      // By JSON, from the start.
      mails.length = 0;
      const api = await j('/api/auth/signup', { email: 'nina@example.com' });
      const step = await j('/api/auth/verify', { code: await lastTo('nina@example.com') }, api.code);
      ok('an app can do it all by JSON', api.text === '{"sent":true}' && step.text === '{"new":true}', step.text);
      ok('but not without agreeing', (await j('/api/auth/create', { name: 'Nina', agree: 'true' }, api.code)).status === 400);
      const nina = await j('/api/auth/create', { name: 'Nina', agree: true, is_admin: 1 }, api.code);
      ok('and be signed in', !!nina.cookie && nina.text === '{"ok":true}' && nina.headers.get('cache-control') === 'no-store' && (await ask('/games', { as: nina.cookie })).status === 200);

      // The same to look at, whether or not the address has an account, and an email to both.
      mails.length = 0;
      const seen = [];
      for (const email of ['nina@example.com', 'nobody2@example.com']) {
        const sent = await post('/signup', { intent: 'send', email });
        const page = await ask('/signup', { as: sent.code });
        const miss = await post('/signup', { intent: 'verify', code: wrong(await lastTo(email)) }, sent.code);
        const viaApi = await j('/api/auth/signup', { email });
        const apiMiss = await j('/api/auth/verify', { code: wrong(codeOf(mails.at(-1))) }, viaApi.code);
        seen.push(JSON.stringify([sent.status, sent.to, sent.text, sent.cookies.map((c) => c.replace(/=[^;]+/g, '')), page.status, plain(page.text), miss.status, plain(miss.text), viaApi.status, viaApi.text, apiMiss.status, apiMiss.text]));
      }
      ok('signing up tells nobody who has an account', seen[0] === seen[1], [...seen[0]].findIndex((c, i) => c !== seen[1][i]));
      ok('everybody is sent the same email', mails.length === 4 && new Set(mails.map((m) => `${m.subject} ${m.text} ${m.html}`.replace(/\d{6}/g, 'N'))).size === 1, mails.length);
      ok('which says the code may sign them in', /signing in if you already have an account/.test(mails[0].text));

      // A new account, on the page, with everything else a thief might send along.
      mails.length = 0;
      const sent = await post('/signup', { intent: 'send', email: 'Dave@Example.com', next: `/join/${joinCode}` });
      ok('the code step keeps the way to the table', sent.to === `/signup?next=${encodeURIComponent(`/join/${joinCode}`)}`, sent.to);
      const code = await lastTo('Dave@Example.com');
      ok('no name without the code', (await post('/signup', { intent: 'create', displayName: 'Dave', agreeTerms: 'on' }, sent.code)).status === 400 && !byEmail('dave@example.com'));
      ok('and not in another browser', (await post('/signup', { intent: 'verify', code })).status === 400 && (await post('/signup', { intent: 'verify', code }, asked.code)).status === 400);
      ok('or as a sign-in', !(await post('/login/code', { intent: 'verify', code }, sent.code)).cookie);
      const right = await post('/signup', { intent: 'verify', code }, sent.code);
      const half = right.cookies.find((c) => c.startsWith('hearts_code=')) ?? '';
      const until30 = (new Date(half.match(/expires=([^;]+)/i)?.[1]).getTime() - Date.now()) / 60_000;
      ok('the right one leaves half an hour, in a cookie scripts can’t read', right.status === 303 && !right.cookie && until30 > 28 && until30 < 31 && /HttpOnly/i.test(half) && /SameSite=Lax/i.test(half), half);
      ok('and makes nothing yet', !byEmail('dave@example.com'));
      const named = await ask('/signup', { as: sent.code });
      ok('the password box is optional, and starts empty', /<input[^>]*name="password"[^>]*>/.test(named.text) && !/<input[^>]*name="password"[^>]*(required|value=)/.test(named.text), named.text.match(/<input[^>]*name="password"[^>]*>/)?.[0]);
      ok('the name step isn’t cached, and says whose it is', named.text.includes('name="displayName"') && named.text.includes('Dave@Example.com') && named.headers.get('cache-control') === 'no-store');
      ok('the sign-in page brings them back to it, but not if they’d rather not', (await ask('/login', { as: sent.code })).to === '/signup' && (await ask('/login?password', { as: sent.code })).status === 200);
      ok('the box has to be ticked', (await post('/signup', { intent: 'create', displayName: 'Dave' }, sent.code)).status === 400 && !byEmail('dave@example.com'));
      const forged = { intent: 'create', displayName: XSS[0], agreeTerms: 'on', next: 'https://evil.example/', is_admin: '1', isAdmin: '1', username: 'dave', email: 'gwen@example.com', user_id: String(bobId) };
      const elsewhere = await ask('/signup', { as: sent.code, form: forged, headers: { ...from(), origin: 'https://evil.example' } });
      ok('another website can’t finish it', elsewhere.status === 403 && !byEmail('dave@example.com'));
      const count = people();
      const rush = await Promise.all(Array.from({ length: 10 }, () => post('/signup', forged, sent.code)));
      ok('ten at once make one account', people() === count + 1 && rush.filter((r) => r.cookie).length === 1, rush.map((r) => r.status));
      const won = rush.find((r) => r.cookie);
      const dave = won.cookie;
      const made = byEmail('dave@example.com');
      ok('with the address its code went to, and nothing else they sent', made.email === 'Dave@Example.com' && made.is_admin === 0 && made.password_hash === null && /^new:[0-9a-f]{16}$/.test(made.username));
      ok('and stay on this site', won.to?.startsWith('/games'), won.to);
      const offered = async (as) => { const t = (await ask('/account', { as })).text; return t.includes('name="newPassword"') && !t.includes('name="currentPassword"'); };
      ok('without a password, they can choose one straight away', (await offered(dave)) && (await offered(nina.cookie)));
      ok('and the welcome says so', (await ask('/games?notice=welcome', { as: dave })).text.includes('a new code. If you’d rather have a password'));
      for (const p of ['/', '/games', '/games?notice=welcome', '/games?notice=code', '/account', '/account/email', '/stats', '/games/new', '/join', '/playtest']) {
        const page = await ask(p, { as: dave });
        ok(`${p}: their made-up username never shows`, !page.text.replace(/(username|seed)(=|&quot;:\[0,&quot;)"?new:[0-9a-f]{16}/g, '').includes('new:'), page.text.match(/.{60}new:.{30}/)?.[0]);
        ok(`${p}: their name is only text`, !planted(page.text).length, planted(page.text));
      }
      ok('the made-up username signs nobody in', !(await signIn(made.username, '')).cookie && !(await signIn(made.username)).cookie && !(await signIn('dave@example.com')).cookie);
      ok('/admin isn’t there for them', (await ask('/admin', { as: dave })).status === 404);
      const kept = await post('/account/email', { intent: 'remove', password: '' }, dave);
      ok('they can’t take off the address they sign in with', kept.status === 400 && byEmail('dave@example.com')?.id === made.id);
      ok('and nor can an admin', (await ask(`/admin/accounts/${made.id}`, { as: desk, form: { action: 'removeEmail' } })).status === 400 && byEmail('dave@example.com')?.id === made.id);
      ok('or give them the role before they have a password', (await ask(`/admin/accounts/${made.id}`, { as: desk, form: { action: 'giveAdmin' } })).status === 400 && byEmail('dave@example.com').is_admin === 0);
      const theirs = await ask(`/admin/accounts/${made.id}`, { as: desk });
      ok('an admin sees a number, with the name as text', theirs.text.includes(`#${made.id}`) && !planted(theirs.text).length && (await ask(`/admin?q=%23${made.id}`, { as: desk })).text.includes(`href="/admin/accounts/${made.id}"`), theirs.status);

      // Signing up with an address that has an account: it says whose, and asks first.
      mails.length = 0;
      const again = await j('/api/auth/signup', { email: 'dave@example.com' });
      const answer = await j('/api/auth/verify', { code: await lastTo('dave@example.com') }, again.code);
      ok('by JSON, it says whose account it is', JSON.stringify({ account: XSS[0] }) === answer.text && !answer.cookie, answer.text);
      const whose = await ask('/signup', { as: again.code });
      ok('on the page too, as text', whose.text.includes('Carry on as') && !planted(whose.text).length, planted(whose.text));
      ok('with a way to the password form, for whoever has a username', /Already play here with a username\? <a href="\/login\?password"/.test(whose.text));
      ok('it never makes a second one', (await j('/api/auth/create', { name: 'Thief', agree: true }, again.code)).status === 400 && people() === count + 1);
      const sly = [await j('/api/auth/create', { name: 'Thief', agree: true, password: 'thief-password' }, again.code), await post('/signup', { intent: 'create', displayName: 'Thief', password: 'thief-password', agreeTerms: 'on' }, again.code)];
      ok('or gives the first one a password', sly.every((r) => r.status === 400 && !r.cookie) && byEmail('dave@example.com').password_hash === null, sly.map((r) => r.status));
      const on = await j('/api/auth/create', { carryOn: true, password: 'thief-password' }, again.code);
      ok('carrying on signs in, once', !!on.cookie && on.text === '{"ok":true}' && !(await j('/api/auth/create', { carryOn: true }, again.code)).cookie);
      ok('and isn’t a password', byEmail('dave@example.com').password_hash === null && !(await ask('/account', { as: on.cookie })).text.includes('name="currentPassword"') && (await ask('/account', { as: on.cookie })).text.includes('name="newPassword"'));

      // With a password, on the page and by JSON.
      for (const how of ['page', 'json']) {
        const email = `locked-${how}@example.com`;
        const begun = await j('/api/auth/signup', { email });
        const make = (password) => (how === 'page' ? post('/signup', { intent: 'create', displayName: 'Lock', password, agreeTerms: 'on' }, begun.code) : j('/api/auth/create', { name: 'Lock', agree: true, password }, begun.code));
        ok(`${how}: no password without the code`, (await make(PW)).status === 400 && !byEmail(email));
        await j('/api/auth/verify', { code: await lastTo(email) }, begun.code);
        const bad = [];
        for (const password of ['7-chars', 'x'.repeat(201), ...(how === 'json' ? [12345678, { a: 1 }, ['long-enough-pw'], null, true] : [])]) bad.push(await make(password));
        ok(`${how}: a bad password makes nothing, and isn’t sent back`, bad.every((r) => r.status === 400 && !r.cookie && !r.text.includes('xxxxxxxx')) && !byEmail(email), bad.map((r) => r.status));
        if (how === 'page') {
          const oops = await post('/signup', { intent: 'create', displayName: 'A name much too long to use', password: PW, agreeTerms: 'on' }, begun.code);
          ok('page: refused for its name, it says to type the password again, and doesn’t show it', oops.status === 400 && oops.text.includes('type your password again') && !oops.text.includes(PW));
        }
        const now = await make(PW);
        const mine = byEmail(email);
        ok(`${how}: a good one is stored scrambled, and signs them in`, !!now.cookie && mine.password_hash.startsWith('scrypt$') && !JSON.stringify(mine).includes(PW) && !!(await signIn(email)).cookie && !(await signIn(email, 'not-the-password')).cookie && !(await signIn(mine.username)).cookie);
        ok(`${how}: the welcome says what they’ll need`, (await ask('/games?notice=welcome', { as: now.cookie })).text.includes('sign in with your email and your password.'));
        const acct = (await ask('/account', { as: now.cookie })).text;
        ok(`${how}: whoever borrows the phone needs it to change it`, acct.includes('name="currentPassword"') && (await ask('/account', { as: now.cookie, form: { intent: 'password', newPassword: 'thief-password', confirmPassword: 'thief-password' } })).status === 400 && !!(await signIn(email)).cookie);
      }

      // Signed out everywhere, while somebody else still has a code for the address.
      const late = await j('/api/auth/signup', { email: 'dave@example.com' });
      const lateCode = await lastTo('dave@example.com');
      await ask(`/admin/accounts/${made.id}`, { as: desk, form: { action: 'signOut' } });
      ok('signing them out everywhere cancels a sign-up code too', (await j('/api/auth/verify', { code: lateCode }, late.code)).status === 400);
      ok('and their sign-ins', (await ask('/games', { as: dave })).status === 302);

      // A shared tablet: somebody stops half-way, signs in with their password, and signs out.
      {
        const left = await j('/api/auth/signup', { email: 'hal@example.com' });
        await j('/api/auth/verify', { code: await lastTo('hal@example.com') }, left.code);
        const inn = (await ask('/login', { as: left.code, form: { username: 'hal', password: PW }, headers: from() })).cookie;
        // The buttons at the top: to the password form, not round in a circle, and keeping the way to the table.
        const top = async (where, as) => [...(await ask(where, { as })).text.matchAll(/<a class="btn btn-(?:ghost|primary) btn-sm" href="([^"]*)"/g)].map((m) => m[1].replace(/&(#38|amp);/g, '&')).join(' ');
        const buttons = await top('/signup?next=/join/ABC123', left.code);
        ok('the buttons at the top lead on from a half-done sign-up', buttons === '/login?password&next=%2Fjoin%2FABC123 /signup?next=%2Fjoin%2FABC123', buttons);
        for (const bad of ['//evil.example', 'https://evil.example', '/\\evil.example', 'javascript:alert(1)', '"onx=1']) {
          const got = await top(`/login?next=${encodeURIComponent(bad)}`);
          ok(`and never to ${bad}`, got === '/login /signup', got);
        }
        const out = await ask('/logout', { as: jar(inn, left.code), method: 'POST' });
        const gone = out.cookies.find((c) => c.startsWith('hearts_code=')) ?? '';
        ok('signing out takes the code’s cookie away', !!inn && /expires=Thu, 01 Jan 1970/i.test(gone), gone);
        const after = await ask('/login', { as: left.code });
        ok('and forgets the half-done sign-up, even for a kept cookie', after.status === 200 && !after.text.includes('hal@example.com'), `${after.status} ${after.to}`);
        ok('so the next person can’t finish it', (await j('/api/auth/create', { name: 'Sis', agree: true }, left.code)).status === 400 && !byEmail('hal@example.com'));
      }

      // Guessing.
      mails.length = 0;
      const target = await post('/signup', { intent: 'send', email: 'gwen@example.com' });
      const real = await lastTo('gwen@example.com');
      const burst = await Promise.all([...Array.from({ length: 30 }, () => post('/signup', { intent: 'verify', code: wrong(real) }, target.code)), post('/signup', { intent: 'verify', code: real }, target.code)]);
      ok('30 guesses at once and then the right one: too late', burst.every((r) => r.status === 400) && (await post('/signup', { intent: 'carryOn' }, target.code)).status === 400, burst.map((r) => r.status));
      const crowd = [];
      for (let i = 0; i < 17; i++) crowd.push((await ask('/signup', { form: { intent: 'send', email: `crowd${i}@example.com` }, headers: { 'fly-client-ip': '203.0.113.253', 'x-forwarded-for': `192.0.2.${i}` } })).status);
      ok('one place can’t send email to a crowd', crowd.filter((s) => s === 303).length === 15, crowd);
      for (const nasty of ['a@example.com,b@example.com', 'a@example.com\nBcc: b@example.com', ...XSS]) {
        const res = await post('/signup', { intent: 'send', email: nasty });
        ok(`${JSON.stringify(nasty)} is no address, and only text`, res.status === 400 && !planted(res.text).length);
      }
    }
    ok('an admin can take an address off', (await act('gwen', 'removeEmail')).to?.endsWith('?done=removeEmail') && look("SELECT email FROM users WHERE username = 'gwen'")[0].email === null);
    ok('no address, code or key is in the log', !/example\.com/i.test(log) && !log.includes(code) && !log.includes(MAIL_KEY));
  }

  // --- The role itself ------------------------------------------------------------------------------------------------
  {
    ok('the owner can’t drop their own role', (await act('owner', 'takeAdmin')).status === 400);
    ok('or be switched off or deleted', (await act('owner', 'disable')).status === 400 && (await act('owner', 'delete', { confirm: 'owner' })).status === 400);
    await act('ann', 'giveAdmin');
    const annDesk = (await signIn('ann')).cookie;
    {
      // Each device by itself: Lock now on either page, then the password on the older one only.
      const [older, newer] = [(await signIn('ann')).cookie, (await signIn('ann')).cookie];
      const locked = async (as) => (await ask('/admin', { as })).text.includes('Unlock changes');
      ok('an admin’s sign-in unlocks changes', !(await locked(older)) && !(await locked(newer)));
      await ask('/admin', { as: older, form: { intent: 'lock' } });
      ok('Lock now works on /admin, for that device only', (await locked(older)) && !(await locked(newer)));
      await ask(account('bob'), { as: newer, form: { intent: 'lock' } });
      ok('and on an account page', await locked(newer));
      ok('the password unlocks', (await ask('/api/admin/unlock', { as: older, json: { password: PW } })).status === 200 && !(await locked(older)));
      ok('that device only', await locked(newer));
    }
    // Each makes a link to the other's account, to keep for later.
    const kept = {};
    for (const [maker, as, target] of [['ann', annDesk, 'owner'], ['owner', desk, 'ann']]) {
      kept[maker] = (await ask(account(target), { as, form: { action: 'resetLink' } })).text.match(/\/reset\/([\w-]+)"/)?.[1];
    }
    ok('both can make links', !!kept.ann && !!kept.owner);
    const [ownerId] = [idOf('owner')];
    const both = await Promise.all([act('ann', 'takeAdmin'), ask(`/admin/accounts/${ownerId}`, { as: annDesk, form: { action: 'takeAdmin' } })]);
    ok('two admins taking it from each other leaves one', look('SELECT COUNT(*) AS n FROM users WHERE is_admin = 1')[0].n === 1, both.map((r) => r.status));
    const [left] = look('SELECT username FROM users WHERE is_admin = 1');
    const loser = left.username === 'owner' ? annDesk : desk;
    ok('whoever lost it is out of /admin at once', (await ask('/admin', { as: loser })).status === 404);
    const old = kept[left.username === 'owner' ? 'ann' : 'owner'];
    const used = await ask(`/reset/${old}`, { form: { password: 'taken-over-pw', confirmPassword: 'taken-over-pw' } });
    const winner = (await signIn(left.username)).cookie;
    const theirPage = await ask(account(left.username === 'owner' ? 'ann' : 'owner'), { as: winner });
    ok('and their page lists whose links they made', theirPage.text.includes('Reset links they made as an admin') && theirPage.text.replace(/\s+/g, ' ').includes(`@${left.username} (`));
    ok('with names as text', !planted(theirPage.text).length, planted(theirPage.text));
    ok('and the links they kept open nobody’s account', !used.cookie && used.text.includes('expired') && !!(await signIn(left.username)).cookie, used.status);
  }

  // --- Things that should only ever be turned away -------------------------------------------------------------------
  {
    const [admin] = look('SELECT username FROM users WHERE is_admin = 1');
    const as = (await signIn(admin.username)).cookie;
    const before = world();
    for (const headers of [{ origin: 'https://evil.example' }, { origin: 'null' }, { origin: undefined, 'sec-fetch-site': 'cross-site' }, { origin: undefined, 'sec-fetch-site': 'same-site' }]) {
      const res = await ask(account('bob'), { as, form: { action: 'delete', confirm: 'bob' }, headers });
      ok(`another website can’t delete anyone (${JSON.stringify(headers)})`, res.status === 403, res.status);
    }
    // On a connection of its own: the server may hang up on it halfway.
    const huge = await (await halfSend(`/api${account('bob')}`, as, JSON.stringify({ action: 'rename', name: 'x'.repeat(200_000) }), 'application/json'))();
    ok('a huge request is refused', !(huge.status < 400), huge.status);
    for (const body of ['{', '[]', '"x"', '{"action":{"$ne":1}}', '\0', '{"action":"rename","name":{"toString":"x"}}']) {
      const res = await ask(`/api${account('bob')}`, { as, body, headers: { 'content-type': 'application/json' } });
      ok(`nonsense is refused (${JSON.stringify(body)})`, res.status === 400, res.status);
    }
    ok('none of it changed anything', world() === before);
    ok('paused sign-ups stay shut whatever is sent', await (async () => {
      await ask('/admin', { as, form: { intent: 'signups', paused: 'yes' } });
      mails.length = 0;
      const res = await ask('/signup', { form: { intent: 'send', email: 'zed@example.com', paused: 'no' }, headers: { 'fly-client-ip': '203.0.113.254' } });
      const api = await ask('/api/auth/signup', { json: { email: 'zed@example.com' }, headers: { 'fly-client-ip': '203.0.113.254' } });
      return !res.code && res.text.includes('paused') && api.status === 400 && !api.code && !mails.length;
    })());
    const shut = (await ask('/signup')).text;
    ok('and the page says so, with no form to fill in', shut.includes('New accounts are paused') && !shut.includes('name="email"'));
    // A reset link on an admin's own account lets them in, and nothing more until the new password is typed.
    const made = await ask(account(admin.username), { as, form: { action: 'resetLink' } });
    const fresh = await ask(`/reset/${made.text.match(/\/reset\/([\w-]+)"/)[1]}`, { form: { password: 'another-password', confirmPassword: 'another-password' } });
    ok('a reset link lands with changes locked', !!fresh.cookie && (await ask('/admin', { as: fresh.cookie })).text.includes('Unlock changes'));
  }

  // --- A site that can't send email ------------------------------------------------------------------------------------
  {
    await restart(NO_MAIL);
    const jo = await signIn('hal');
    const has = async (where, words, as) => (await ask(where, { as })).text.includes(words);
    ok('without a key, nobody is offered a code', !(await has('/login', 'Email me a code')) && (await ask('/login/code')).to === '/login');
    ok('or asked for an address', !!jo.cookie && !(await has('/games', 'Add your email', jo.cookie)) && !(await has('/account', '/account/email', jo.cookie)) && (await ask('/account/email', { as: jo.cookie })).to === '/account');
    ok('the JSON says so', (await ask('/api/auth/code', { json: { email: 'a@example.com' } })).status === 503);
    ok('nor does signing up by JSON work', (await ask('/api/auth/signup', { json: { email: 'a@example.com' } })).status === 400);
  }

  // --- Afterwards ------------------------------------------------------------------------------------------------------
  ok('the server is still up', stopped === null && (await ask('/healthz')).text === 'ok');
  ok('nothing went wrong inside it', !/Error|error|Failed|Couldn/.test(log), log.match(/.*(Error|error|Failed|Couldn).*/)?.[0]);
  ok('no password or sign-in is in its log', !log.includes(PW) && ![owner, ann, bob, cal, dee, desk, phone].some((c) => log.includes(c.split('=')[1])));
} finally {
  resend.close();
  server.kill();
  await until(() => stopped !== null || server.killed);
  await new Promise((r) => setTimeout(r, 200));
  try {
    fs.rmSync(dir, { recursive: true, force: true });
  } catch {
    // Windows can hold on to the file for a moment. It's in the temp folder either way.
  }
}
console.log(failures.length ? `\n${failures.length} of ${checks} security checks failed.` : `All ${checks} security checks passed.`);
process.exit(failures.length ? 1 : 0);
