import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { APIContext, APIRoute } from 'astro';
import { beforeAll, describe, expect, it, vi } from 'vitest';

/**
 * Every API route, asked for by everyone who shouldn't get an answer, through the real middleware. A route
 * that isn't in ROUTES fails the first test, so a new one can't be added without saying who may use it.
 */

// A throwaway database, set before the server modules open it.
process.env.DATABASE_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'hearts-routes-test-')), 'test.db');
vi.mock('astro:middleware', () => ({ defineMiddleware: (handler: unknown) => handler }));
const { sql } = await import('./db');
const { SESSION_COOKIE, createSession, createUser } = await import('./auth');
const { deleteAccount, disable } = await import('./admin');
const { getSessionUser } = await import('./auth');
const games = await import('./games');
const { normalizeSettings } = await import('../engine/rules');
const { onRequest } = (await import('../../middleware')) as unknown as {
  onRequest: (ctx: APIContext, next: () => Promise<Response>) => Promise<Response>;
};

const PAGES = path.resolve('src/pages');
type Method = 'GET' | 'HEAD' | 'POST' | 'PUT' | 'DELETE';
/**
 * admin: site admins only, and a change needs the password lately. backup: needs it in the request itself.
 * unlock: for an admin whose password isn't recent. member: people seated at the game. self: anyone signed in,
 * about themselves. anyone: signed out too, because it's how you sign in.
 */
type Who = 'admin' | 'backup' | 'unlock' | 'member' | 'self' | 'anyone';
const ROUTES: Record<string, Partial<Record<Method, { who: Who; body?: unknown }>>> = {
  'account/avatar.ts': { POST: { who: 'self' }, DELETE: { who: 'self' } },
  'account/email.ts': {
    GET: { who: 'self' },
    POST: { who: 'self', body: { email: 'intruder@example.com', password: 'wrong' } },
    PUT: { who: 'self', body: { code: '123456' } },
    DELETE: { who: 'self', body: { password: 'wrong' } },
  },
  'account/theme.ts': { GET: { who: 'self' }, PUT: { who: 'self', body: { colors: {} } }, DELETE: { who: 'self' } },
  'admin/accounts/index.ts': { GET: { who: 'admin' } },
  'admin/actions.ts': { GET: { who: 'admin' } },
  'admin/accounts/[id].ts': { GET: { who: 'admin' }, POST: { who: 'admin', body: { action: 'rename', name: 'Hacked' } } },
  'admin/backup.ts': { POST: { who: 'backup', body: { password: 'wrong' } } },
  'admin/cats/index.ts': { GET: { who: 'admin' } },
  'admin/cats/[username]/avatar.ts': { POST: { who: 'admin', body: 'not a photo' }, DELETE: { who: 'admin' } },
  'admin/games/[id]/host.ts': { POST: { who: 'admin', body: { userId: 1 } } },
  'admin/signups.ts': { POST: { who: 'admin', body: { paused: true } } },
  'admin/status.ts': { GET: { who: 'admin' } },
  'admin/unlock.ts': { POST: { who: 'unlock', body: { password: 'wrong' } }, DELETE: { who: 'self' } },
  'auth/code.ts': { POST: { who: 'anyone', body: { email: 'nobody@example.com' } } },
  'auth/create.ts': { POST: { who: 'anyone', body: { name: 'Sneaky', agree: true } } },
  'auth/signup.ts': { POST: { who: 'anyone', body: { email: 'nobody@example.com' } } },
  'auth/verify.ts': { POST: { who: 'anyone', body: { code: '123456' } } },
  'games/index.ts': { POST: { who: 'self', body: { name: 'Mine' } } },
  'games/[id]/index.ts': { DELETE: { who: 'member' } },
  'games/[id]/action.ts': { POST: { who: 'member', body: { type: 'shuffleSeats' } } },
  'games/[id]/chat.ts': { GET: { who: 'member' }, POST: { who: 'member', body: { text: 'hello' } } },
  'games/[id]/events.ts': { GET: { who: 'member' }, HEAD: { who: 'self' } },
  'games/[id]/hands/[number].ts': { GET: { who: 'member' } },
  'games/[id]/state.ts': { GET: { who: 'member' } },
  'games/[id]/taunt.ts': { POST: { who: 'member', body: { emote: '😂' } } },
};
const files = (fs.readdirSync(path.join(PAGES, 'api'), { recursive: true }) as string[])
  .map((f) => f.replaceAll('\\', '/'))
  .filter((f) => f.endsWith('.ts'));
const modules = import.meta.glob<Partial<Record<Method, APIRoute>>>('../../pages/api/**/*.ts');
const load = (file: string) => modules[`../../pages/api/${file}`]();

const PW = 'long-enough-pw';
const tokens: Record<string, string> = {};
let gameId = '';
let victim = 0;

/** Send a request through the middleware to one route, as somebody. */
async function ask(file: string, method: Method, as: string | null, opts: { body?: unknown; headers?: Record<string, string>; id?: string } = {}) {
  const params = {
    id: opts.id ?? (file.startsWith('games/') || file.startsWith('admin/games/') ? gameId : String(victim)),
    number: '1',
    username: 'bot-1',
  };
  const url = new URL(`http://localhost/api/${file.replace(/(\/index)?\.ts$/, '').replace(/\[(\w+)\]/g, (_, key: keyof typeof params) => params[key])}`);
  const body = opts.body === undefined ? undefined : typeof opts.body === 'string' ? opts.body : JSON.stringify(opts.body);
  const request = new Request(url, {
    method,
    headers: { host: 'localhost', ...(method === 'GET' || method === 'HEAD' ? {} : { origin: 'http://localhost' }), ...opts.headers },
    body,
  });
  const jar = new Map(as === null ? [] : [[SESSION_COOKIE, { value: tokens[as] ?? as }]]);
  const ctx = {
    request,
    url,
    params,
    clientAddress: '192.0.2.1',
    locals: {},
    cookies: { get: (name: string) => jar.get(name), set: () => {}, delete: (name: string) => jar.delete(name) },
    redirect: (to: string, status = 302) => new Response(null, { status, headers: { Location: to } }),
  } as unknown as APIContext;
  const handler = (await load(file))[method]!;
  const res = await onRequest(ctx, async () => (await handler(ctx)) as Response);
  const type = res.headers.get('content-type') ?? '';
  const text = type.startsWith('text/event-stream') ? '' : await res.text();
  if (type.startsWith('text/event-stream')) await res.body?.cancel();
  return { status: res.status, text, headers: res.headers };
}
const world = () =>
  JSON.stringify(
    ['users', 'games', 'game_players', 'removed_players', 'chat_messages', 'password_resets', 'email_codes', 'email_log', 'site_settings', 'admin_actions', 'avatars'].map((t) =>
      sql(`SELECT * FROM ${t}`).all(),
    ),
  );

beforeAll(async () => {
  const make = async (name: string) => {
    const user = (await createUser(name, name, PW))!;
    tokens[name] = createSession(user.id).token;
    return user;
  };
  const [host, guest] = [await make('host'), await make('guest')];
  await make('stranger');
  const [off, gone, boss] = [await make('off'), await make('gone'), await make('boss')];
  victim = guest.id;
  gameId = games.createGame(host.id, 'Private game', normalizeSettings({}));
  for (const u of [guest, off, gone]) games.joinGame(gameId, u.id);
  sql('UPDATE users SET is_admin = 1 WHERE id = ?').run(boss.id);
  const proved = createSession(boss.id, { proved: true });
  tokens['boss, unlocked'] = proved.token;
  const session = getSessionUser(proved.token)!.id;
  disable(session, off.id);
  deleteAccount(session, gone.id, 'gone');
});

describe('every API route', () => {
  it('is in the list here, with every method it answers', async () => {
    expect(files.sort()).toEqual(Object.keys(ROUTES).sort());
    for (const file of files) {
      const methods = Object.keys(await load(file)).filter((k) => /^[A-Z]+$/.test(k));
      expect(methods.sort(), file).toEqual(Object.keys(ROUTES[file]).sort());
    }
  });

  const each = Object.entries(ROUTES).flatMap(([file, methods]) =>
    (Object.entries(methods) as [Method, { who: Who; body?: unknown }][]).map(([method, rule]) => ({ file, method, ...rule })),
  );

  it.each(each.filter((r) => r.who !== 'anyone'))('$method $file turns away anyone signed out, switched off or deleted', async ({ file, method, body }) => {
    const before = world();
    for (const as of [null, 'made-up-cookie', 'off', 'gone']) {
      const res = await ask(file, method, as, { body });
      expect(res.status, String(as)).toBe(401);
      expect(res.text).toBe(JSON.stringify({ error: 'Please sign in.' }));
    }
    expect(world()).toBe(before);
  });

  it.each(each.filter((r) => r.who !== 'self' && r.who !== 'anyone'))('$method $file turns away people it isn’t for', async ({ file, method, who, body }) => {
    const before = world();
    const outsiders = who === 'member' ? ['stranger', 'boss, unlocked'] : ['stranger', 'guest', 'host'];
    for (const as of outsiders) {
      const res = await ask(file, method, as, { body });
      expect(file.endsWith('action.ts') ? [403] : [404], as).toContain(res.status);
      expect(res.text).not.toMatch(/Private game|guest|host/);
    }
    if (who === 'admin' || who === 'backup' || who === 'unlock') {
      // Word for word what an address that doesn't exist says, and never kept by a browser.
      const res = await ask(file, method, 'stranger', { body });
      expect(res.text).toBe(JSON.stringify({ error: 'Not found.' }));
      expect(res.headers.get('cache-control')).toBe('no-store');
    }
    expect(world()).toBe(before);
  });

  it.each(each.filter((r) => (r.who === 'admin' && r.method !== 'GET') || r.who === 'backup' || r.who === 'unlock'))(
    '$method $file does nothing for an admin whose password isn’t recent',
    async ({ file, method, body }) => {
      const before = world();
      const res = await ask(file, method, 'boss', { body });
      expect(res.status).toBe(403);
      expect(res.headers.get('cache-control')).toBe('no-store');
      expect(world()).toBe(before);
    },
  );

  it.each(each.filter((r) => r.method !== 'GET' && r.method !== 'HEAD'))('$method $file refuses another website', async ({ file, method, body }) => {
    const before = world();
    const elsewhere: Record<string, string>[] = [
      { origin: 'https://evil.example' },
      { origin: 'null' },
      { origin: 'http://dev.localhost' },
      { origin: 'http://localhost.evil.example' },
      { origin: '', 'sec-fetch-site': 'cross-site' },
      { origin: '', 'sec-fetch-site': 'same-site' },
    ];
    for (const headers of elsewhere) {
      const res = await ask(file, method, 'boss, unlocked', { body, headers });
      expect(res.status, JSON.stringify(headers)).toBe(403);
      expect(res.text).toBe('Cross-site request blocked.');
    }
    expect(world()).toBe(before);
  });
});

describe('the calls that work signed out', () => {
  it('are the only ones, by their whole address, and give nothing away', async () => {
    const signedOut = Object.keys(ROUTES).filter((file) => ROUTES[file].POST?.who === 'anyone');
    expect(signedOut).toEqual(['auth/code.ts', 'auth/create.ts', 'auth/signup.ts', 'auth/verify.ts']);
    for (const where of ['/api/auth', '/api/auth/', '/api/auth/code/', '/api/auth/code/x', '/api/auth/CODE', '/api/authx', '/api/auth/codes']) {
      const url = new URL(`http://localhost${where}`);
      const request = new Request(url, { method: 'POST', headers: { host: 'localhost', origin: 'http://localhost' } });
      const res = await onRequest({ request, url, params: {}, locals: {}, cookies: { get: () => undefined, delete: () => {} } } as unknown as APIContext, async () => new Response('let in'));
      expect(res.status, where).toBe(401);
    }
    const res = await ask('auth/code.ts', 'POST', null, { body: { email: 'nobody@example.com' } });
    expect([res.status, res.text, res.headers.get('cache-control')]).toEqual([200, '{"sent":true}', 'no-store']);
    expect((await ask('auth/verify.ts', 'POST', null, { body: { code: '123456' } })).status).toBe(400);
    // Making an account takes a code first, whatever is sent.
    const people = sql('SELECT COUNT(*) AS n FROM users').get();
    for (const body of [{ name: 'Sneaky', agree: true }, { carryOn: true }, { name: 'Sneaky', agree: true, email: 'nobody@example.com', code: '' }]) {
      expect((await ask('auth/create.ts', 'POST', null, { body })).status).toBe(400);
    }
    expect(sql('SELECT COUNT(*) AS n FROM users').get()).toEqual(people);
    for (const body of ['', '[]', '{"email":1}', '{"email":["a@example.com"]}', '{"email":{"a":1}}', '{"code":123456}']) {
      for (const file of signedOut) expect((await ask(file, 'POST', null, { body })).status, body).toBe(400);
    }
  });
});

describe('an admin’s own requests', () => {
  it('turn down anything that isn’t an account, whatever it looks like', async () => {
    const cat = String((sql("SELECT id FROM users WHERE username = 'bot-1'").get() as { id: number }).id);
    const gone = String((sql("SELECT id FROM users WHERE username LIKE 'deleted:%'").get() as { id: number }).id);
    const before = world();
    for (const id of [cat, gone, '0', '-1', '01', '1.0', '1e1', ' 1', '99999999', '99999999999999999999', 'abc', '', '1;DROP TABLE users', '__proto__']) {
      for (const action of ['rename', 'disable', 'delete', 'giveAdmin', 'resetLink', 'signOut']) {
        const res = await ask('admin/accounts/[id].ts', 'POST', 'boss, unlocked', { id, body: { action, name: 'X', confirm: 'bot-1' } });
        expect(res.status, `${action} ${id}`).toBe(404);
      }
    }
    expect(world()).toBe(before);
  });

  it('turn down a body that isn’t what they expect', async () => {
    const before = world();
    for (const body of ['', 'nonsense', '[]', '"rename"', '1', 'null', '{}', '{"action":"constructor"}', '{"action":["rename"]}', '{"action":"makeHost"}']) {
      expect((await ask('admin/accounts/[id].ts', 'POST', 'boss, unlocked', { body })).status, body).toBe(400);
    }
    for (const paused of ['true', 1, null, undefined]) {
      expect((await ask('admin/signups.ts', 'POST', 'boss, unlocked', { body: { paused } })).status).toBe(400);
    }
    // A name has to be text: an object or a number is an empty name, which is refused.
    for (const name of [{ a: 1 }, 12, null, ['x']]) {
      expect((await ask('admin/accounts/[id].ts', 'POST', 'boss, unlocked', { body: { action: 'rename', name } })).status).toBe(400);
    }
    expect(world()).toBe(before);
  });

  it('hand out a reset link once, on this site’s own address, and nowhere else', async () => {
    process.env.SITE_URL = 'https://cards.example';
    try {
      const res = await ask('admin/accounts/[id].ts', 'POST', 'boss, unlocked', {
        body: { action: 'resetLink' },
        headers: { host: 'cards.example', origin: 'https://cards.example', 'x-forwarded-proto': 'https' },
      });
      expect(res.status).toBe(200);
      expect(res.headers.get('cache-control')).toBe('no-store');
      const { link } = JSON.parse(res.text) as { link: string };
      expect(link).toMatch(/^https:\/\/cards\.example\/reset\/[\w-]{43}$/);
      expect(world()).not.toContain(link.split('/').at(-1));
      expect((await ask('admin/accounts/[id].ts', 'GET', 'boss, unlocked', { headers: { host: 'cards.example' } })).text).not.toContain('/reset/');
    } finally {
      delete process.env.SITE_URL;
    }
  });
});

describe('the middleware', () => {
  it('gives the owner the admin role on the first request after a deploy, before anyone has it', async () => {
    const p = (await createUser('the-owner', 'Owner', PW))!;
    const admins = sql('SELECT id FROM users WHERE is_admin = 1').all() as { id: number }[];
    sql('UPDATE users SET is_admin = 0').run();
    process.env.ADMIN_USERNAMES = 'the-owner';
    delete (globalThis as { __heartsBooted?: boolean }).__heartsBooted;
    try {
      await ask('games/[id]/state.ts', 'GET', null);
      expect(sql('SELECT id FROM users WHERE is_admin = 1').all()).toEqual([{ id: p.id }]);
    } finally {
      delete process.env.ADMIN_USERNAMES;
      sql('UPDATE users SET is_admin = 0').run();
      for (const { id } of admins) sql('UPDATE users SET is_admin = 1 WHERE id = ?').run(id);
    }
  });

  it('waits for the whole request before deciding who’s asking', async () => {
    // Someone starts a rename, holds the last bytes back, and is switched off before sending them.
    const late = (await createUser('latecomer', 'Late', PW))!;
    tokens.late = createSession(late.id).token;
    let finish!: () => void;
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('{"colors":'));
        finish = () => {
          controller.enqueue(new TextEncoder().encode('{}}'));
          controller.close();
        };
      },
    });
    const url = new URL('http://localhost/api/account/theme');
    const request = new Request(url, { method: 'PUT', body, headers: { host: 'localhost', origin: 'http://localhost' }, duplex: 'half' } as RequestInit);
    let reached = false;
    const ctx = {
      request,
      url,
      params: {},
      locals: {},
      cookies: { get: () => ({ value: tokens.late }), set: () => {}, delete: () => {} },
    } as unknown as APIContext;
    const answer = onRequest(ctx, async () => {
      reached = true;
      return new Response('too late');
    });
    await new Promise((r) => setTimeout(r, 20));
    disable(getSessionUser(tokens['boss, unlocked'])!.id, late.id);
    finish();
    expect((await answer).status).toBe(401);
    expect(reached).toBe(false);
  });

  it('leaves the body whole for the route', async () => {
    expect((await ask('account/theme.ts', 'PUT', 'guest', { body: { colors: {} } })).status).toBe(200);
    expect((await ask('account/theme.ts', 'PUT', 'guest', { body: '{"colors":{' })).status).toBe(400);
  });
});
