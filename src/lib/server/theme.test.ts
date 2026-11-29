import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { APIContext } from 'astro';
import { describe, expect, it } from 'vitest';
import { DEFAULT_COLORS, type Theme, type ThemeProblem, checkTheme, themeStyle } from '../themes';

// A throwaway database, set before the server modules open it.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hearts-theme-test-'));
process.env.DATABASE_PATH = path.join(dir, 'test.db');
const { sql } = await import('./db');
const { createSession, getSessionUser, getUser, setUserTheme } = await import('./auth');
const themeApi = await import('../../pages/api/account/theme');

const theme = (colors: Theme['colors']): Theme => ({ v: 1, colors });
/** A dark card-room table, which passes every check. */
const CARD_ROOM = theme({ felt: '#0b5d3b', plaque: '#2a1a40', back: '#0b3d91', red: '#c1121f', page: '#101418' });

let userCount = 0;
function addUser(): number {
  const name = `painter${++userCount}`;
  const res = sql('INSERT INTO users (username, display_name, password_hash, created_at) VALUES (?, ?, NULL, ?)').run(name, name, Date.now());
  return Number(res.lastInsertRowid);
}
const themeColumn = (userId: number) => (sql('SELECT theme FROM users WHERE id = ?').get(userId) as { theme: string | null }).theme;
const setColumn = (userId: number, raw: string | null) => sql('UPDATE users SET theme = ? WHERE id = ?').run(raw, userId);

// ---------------------------------------------------------------------------
// The route, called with just the parts of the context it uses. Signed-out requests never reach it: the
// middleware answers them with a 401.

const THEME_URL = 'http://localhost:4321/api/account/theme';
const context = (userId: number, request: Request) => ({ request, locals: { user: getUser(userId) } }) as unknown as APIContext;
const get = (userId: number) => themeApi.GET(context(userId, new Request(THEME_URL)));
/** Objects go as JSON; strings and streams go exactly as they are. */
function put(userId: number, body: unknown, headers: Record<string, string> = {}) {
  const raw = typeof body === 'string' || body instanceof ReadableStream ? body : JSON.stringify(body);
  const init: RequestInit & { duplex?: 'half' } = { method: 'PUT', body: raw, headers: { 'content-type': 'application/json', ...headers } };
  if (raw instanceof ReadableStream) init.duplex = 'half';
  return themeApi.PUT(context(userId, new Request(THEME_URL, init)));
}
const remove = (userId: number) => themeApi.DELETE(context(userId, new Request(THEME_URL, { method: 'DELETE' })));
const noStore = (res: Response) => expect(res.headers.get('cache-control')).toBe('no-store');

/** A body that arrives in pieces, with no Content-Length. */
function streamOf(pieces: number, pieceSize: number, fail = false) {
  let sent = 0;
  return new ReadableStream<Uint8Array>({
    pull(controller) {
      if (sent === pieces) {
        if (fail) controller.error(new Error('Body size limit exceeded'));
        else controller.close();
        return;
      }
      sent++;
      controller.enqueue(new Uint8Array(pieceSize).fill(0x20));
    },
  });
}

describe('the theme column (migration v10)', () => {
  it('is TEXT, and NULL for rows from before it and for new accounts', () => {
    const column = (sql('PRAGMA table_info(users)').all() as { name: string; type: string }[]).find((c) => c.name === 'theme');
    expect(column?.type).toBe('TEXT');
    // The cats are added by migration v5, long before v10 added the column.
    const cats = sql('SELECT theme FROM users WHERE is_bot = 1').all() as { theme: string | null }[];
    expect(cats).toHaveLength(7);
    expect(cats.every((c) => c.theme === null)).toBe(true);
    const user = addUser();
    expect(themeColumn(user)).toBeNull();
    expect(getUser(user)!.theme).toBeNull();
  });

  it('never gives a cat a theme, even one set by hand', () => {
    const cat = (sql('SELECT id FROM users WHERE is_bot = 1 ORDER BY id LIMIT 1').get() as { id: number }).id;
    expect(setUserTheme(cat, CARD_ROOM)).toEqual({ theme: CARD_ROOM });
    expect(themeColumn(cat)).toBeNull();
    try {
      setColumn(cat, JSON.stringify(CARD_ROOM));
      expect(getUser(cat)!.theme).toBeNull();
    } finally {
      setColumn(cat, null);
    }
  });
});

describe('GET /api/account/theme', () => {
  it('says Color Block, and gives the builder Color Block’s colours', async () => {
    const res = await get(addUser());
    expect(res.status).toBe(200);
    noStore(res);
    expect(await res.json()).toEqual({ theme: null, defaults: DEFAULT_COLORS });
  });
});

describe('PUT /api/account/theme', () => {
  it('saves a theme, and every later page load reads it back', async () => {
    const user = addUser();
    const res = await put(user, { colors: { felt: '#0B5D3B', red: '#c1121f', black: DEFAULT_COLORS.black } });
    expect(res.status).toBe(200);
    noStore(res);
    const saved = theme({ felt: '#0b5d3b', red: '#c1121f' });
    expect(await res.json()).toEqual({ theme: saved, style: themeStyle(saved) });
    expect(JSON.parse(themeColumn(user)!)).toEqual(saved);
    expect(getUser(user)!.theme).toEqual(saved);
    // What Layout reads: the signed-in user, from their session.
    const { token } = createSession(user);
    expect(getSessionUser(token)!.user.theme).toEqual(saved);
    expect(await (await get(user)).json()).toEqual({ theme: saved, defaults: DEFAULT_COLORS });

    // A new theme replaces the old one whole.
    const next = await put(user, { colors: { back: '#0b3d91' } });
    expect((await next.json()).theme).toEqual(theme({ back: '#0b3d91' }));
    expect(getUser(user)!.theme).toEqual(theme({ back: '#0b3d91' }));
  });

  it('stores nothing at all for Color Block’s own colours', async () => {
    const user = addUser();
    await put(user, { colors: { red: '#c1121f' } });
    for (const colors of [{ ...DEFAULT_COLORS }, {}, { red: DEFAULT_COLORS.red.toUpperCase() }]) {
      const res = await put(user, { colors });
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ theme: null, style: '' });
      expect(themeColumn(user)).toBeNull();
    }
  });

  it('refuses anything but known colours written #rrggbb, and keeps the theme it had', async () => {
    const user = addUser();
    expect((await put(user, CARD_ROOM)).status).toBe(200);
    const before = themeColumn(user);
    const refusals: [unknown, string][] = [
      [{ colors: { nope: '#123456' } }, 'Invalid request.'],
      [{ colors: { red: 'red' } }, 'Hearts and diamonds needs a colour like #1d1b19.'],
      [{ colors: { red: '#fff' } }, 'Hearts and diamonds needs a colour like #1d1b19.'],
      [{ colors: { red: 0xc1121f } }, 'Hearts and diamonds needs a colour like #1d1b19.'],
      // Anything that could close the style attribute's declaration and start another.
      [{ colors: { felt: '#123456;}' } }, 'Table needs a colour like #1d1b19.'],
      [{ colors: { page: 'red;background:url(x)' } }, 'Page background needs a colour like #1d1b19.'],
      [{ colors: { back: '#0b3d91', plaque: '#2a1a40;background:url(//example.com/x)' } }, 'Seat plates needs a colour like #1d1b19.'],
      [{ colors: { cardInk: '#ffffff" onload="x' } }, 'Card numbers and symbols needs a colour like #1d1b19.'],
      [{ colors: [] }, 'Invalid request.'],
      [{ colours: { red: '#c1121f' } }, 'Invalid request.'],
      [[], 'Invalid request.'],
      [null, 'Invalid request.'],
      ['"#c1121f"', 'Invalid request.'],
    ];
    for (const [body, error] of refusals) {
      const res = await put(user, body);
      noStore(res);
      expect({ body, status: res.status, reply: await res.json() }).toEqual({ body, status: 400, reply: { error } });
    }
    expect(themeColumn(user)).toBe(before);
  });

  it('lists every problem when a theme would be hard to read, and saves none of it', async () => {
    const user = addUser();
    const yellow = await put(user, { colors: { red: '#ffd60a' } });
    expect(yellow.status).toBe(400);
    noStore(yellow);
    const problems = checkTheme(theme({ red: '#ffd60a' })).errors;
    expect(problems.map((p) => p.keys)).toEqual([['cardInk', 'red']]);
    expect(await yellow.json()).toEqual({ error: problems[0].message, problems });

    const grey = await put(user, { colors: { cardInk: '#5a5a5a', plaque: '#9a9a9a' } });
    expect(grey.status).toBe(400);
    const reply = (await grey.json()) as { error: string; problems: ThemeProblem[] };
    expect(reply.problems.map((p) => p.keys)).toEqual([['cardInk', 'red'], ['cardInk', 'black'], ['cardInk', 'fourD'], ['cardInk', 'fourC'], ['plaque']]);
    expect(reply.error).toBe(reply.problems[0].message);
    expect(themeColumn(user)).toBeNull();
  });

  it('saves suits that only look alike: that’s a warning, not a refusal', async () => {
    const user = addUser();
    expect(checkTheme(theme({ red: '#2f6fdf' })).warnings).not.toEqual([]);
    const res = await put(user, { colors: { red: '#2f6fdf' } });
    expect(res.status).toBe(200);
    expect(getUser(user)!.theme).toEqual(theme({ red: '#2f6fdf' }));
  });

  it('turns away a body over 2 KB', async () => {
    const user = addUser();
    const json = JSON.stringify({ colors: { red: '#c1121f' } });
    const padded = (size: number) => json + ' '.repeat(size - json.length);
    expect((await put(user, padded(2048))).status).toBe(200);

    const big = await put(user, padded(2049));
    expect(big.status).toBe(413);
    noStore(big);
    expect((await big.json()).error).toMatch(/too much/);
    expect((await put(user, json, { 'content-length': '4096' })).status).toBe(413);
    expect((await put(user, streamOf(3, 1_000))).status).toBe(413);
    // The server's own request cap ends the stream with an error part way through.
    expect((await put(user, streamOf(1, 100, true))).status).toBe(413);
    expect(themeColumn(user)).toBe(JSON.stringify(theme({ red: '#c1121f' })));
  });

  it('says a body that isn’t JSON is an invalid request', async () => {
    const user = addUser();
    for (const raw of ['', '{', 'colors=red', '{"colors":{"red":"#c1121f"}', '<theme/>']) {
      const res = await put(user, raw);
      noStore(res);
      expect({ raw, status: res.status, reply: await res.json() }).toEqual({ raw, status: 400, reply: { error: 'Invalid request.' } });
    }
    expect(themeColumn(user)).toBeNull();
  });

  it('limits how many changes one person can make, saving and resetting alike', async () => {
    const user = addUser();
    for (let i = 0; i < 30; i++) {
      expect((await put(user, { colors: { red: '#c1121f' } })).status).toBe(200);
      expect((await remove(user)).status).toBe(200);
    }
    const limited = await put(user, { colors: { back: '#0b3d91' } });
    expect(limited.status).toBe(429);
    noStore(limited);
    expect(await limited.json()).toEqual({ error: expect.stringMatching(/wait a few minutes/) });
    const removeLimited = await remove(user);
    expect(removeLimited.status).toBe(429);
    noStore(removeLimited);
    expect(themeColumn(user)).toBeNull();
    // Looking isn't limited, and nobody else is affected.
    expect((await get(user)).status).toBe(200);
    expect((await put(addUser(), { colors: { back: '#0b3d91' } })).status).toBe(200);
  });
});

describe('DELETE /api/account/theme', () => {
  it('goes back to Color Block', async () => {
    const user = addUser();
    expect((await put(user, CARD_ROOM)).status).toBe(200);
    expect(getUser(user)!.theme).toEqual(CARD_ROOM);
    const res = await remove(user);
    expect(res.status).toBe(200);
    noStore(res);
    expect(await res.json()).toEqual({ theme: null, style: '' });
    expect(themeColumn(user)).toBeNull();
    expect(getUser(user)!.theme).toBeNull();
    expect(await (await get(user)).json()).toEqual({ theme: null, defaults: DEFAULT_COLORS });
    // Already Color Block is fine too.
    expect(await (await remove(user)).json()).toEqual({ theme: null, style: '' });
  });
});

describe('a theme row edited by hand', () => {
  /** The shapes themeStyle writes, made of nothing but colours. */
  const SAFE_VALUE =
    /^(#[0-9a-f]{6}|rgb\(\d{1,3} \d{1,3} \d{1,3} \/ 0\.\d{1,2}\)|var\(--paper-grain\),radial-gradient\(ellipse at 50% 35%,#[0-9a-f]{6},#[0-9a-f]{6} 70%,#[0-9a-f]{6}\))$/;

  it('shows Color Block for a row that isn’t a theme at all', async () => {
    const user = addUser();
    for (const raw of ['{', '', 'url(x)', 'red;background:url(x)', '[]', '42', '"#c1121f"', '{"colors":"#c1121f"}', '{"colors":["#c1121f"]}', '{"v":1}']) {
      setColumn(user, raw);
      expect({ raw, theme: getUser(user)!.theme }).toEqual({ raw, theme: null });
      expect(await (await get(user)).json()).toEqual({ theme: null, defaults: DEFAULT_COLORS });
      expect(themeStyle(getUser(user)!.theme)).toBe('');
    }
  });

  it('keeps only the good colours of a half-broken row, so its style is nothing but colours', async () => {
    const user = addUser();
    const colors = {
      felt: '#0B5D3B',
      red: 'url(x)',
      black: 'red;background:url(x)',
      fourC: '#123456;}',
      fourD: '#12345',
      back: ' #0b3d91',
      cardInk: 123,
      page: '#101418',
      plaque: '#2a1a40',
      nope: '#123456',
    };
    setColumn(user, JSON.stringify({ v: 1, colors }).replace('{"felt"', '{"__proto__":"#123456","felt"'));
    const kept = theme({ felt: '#0b5d3b', page: '#101418', plaque: '#2a1a40' });
    expect(getUser(user)!.theme).toEqual(kept);
    expect((await (await get(user)).json()).theme).toEqual(kept);

    const style = themeStyle(getUser(user)!.theme);
    expect(style).toBe(themeStyle(kept));
    expect(style).not.toMatch(/url|[{}<>"'\\]/);
    for (const declaration of style.split(';')) {
      const [name, value, ...rest] = declaration.split(':');
      expect({ name, value, rest }).toEqual({ name: expect.stringMatching(/^--[a-z0-9-]+$/), value: expect.stringMatching(SAFE_VALUE), rest: [] });
    }
  });
});
