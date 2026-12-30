import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { APIContext } from 'astro';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

/** Dominoes and Euchre at a real table: seats, turns, what each player is sent, and everything the host can do. */

// A throwaway database, set before the server modules open it.
process.env.DATABASE_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'hearts-other-games-')), 'test.db');
const { sql } = await import('./db');
const G = await import('./games');
const { createGame, createPlaytest, endGame, getGameView, getPlayers, getRoundRecords, joinGame, listGamesForUser, loadGame, performAction, updateSettings } = G;
const { engineFor } = await import('./engines');
const { roundSheet } = await import('./rounds');
const { userOverview } = await import('./stats');
const { usualSettings } = await import('./new-game');
const { normalizeSettings } = await import('../engine/rules');
const { GAME_NAME_MAX } = await import('../names');
const { KINDS } = await import('../kinds');
const { unpackBoard } = await import('../engine/dominoes/wire');
type OtherKind = 'dominoes' | 'euchre';
type Play = { hand: any; scores: number[]; handsPlayed: number; over: boolean; lastHand: any };

// Nothing happens by itself: each test moves the clock on when it wants the cats (or the drawing) to go.
beforeAll(() => {
  vi.useFakeTimers({ now: 1_000_000 });
});
afterAll(() => {
  vi.useRealTimers();
});
afterEach(() => {
  vi.unstubAllEnvs();
});

let made = 0;
function addUser(name = `Player ${++made}`): number {
  const username = `user${++made}`;
  return Number(
    sql('INSERT INTO users (username, display_name, password_hash, avatar_id, created_at) VALUES (?, ?, NULL, ?, ?)').run(
      username.padEnd(24, 'x'),
      name,
      randomBytes(16).toString('base64url'),
      Date.now(),
    ).lastInsertRowid,
  );
}

/** Everyone a person, seated and dealt. */
function startTable(kind: OtherKind, players: number, opts: { limit?: number | null; rules?: object; name?: string; names?: (i: number) => string; timer?: number } = {}) {
  const users = Array.from({ length: players }, (_, i) => addUser(opts.names?.(i)));
  const settings = normalizeSettings({ ...usualSettings(kind), ...(opts.limit !== undefined && { scoreLimit: opts.limit }), moveTimer: opts.timer ?? null });
  const id = createGame(users[0], opts.name ?? 'Test table', settings, kind, opts.rules);
  for (const user of users.slice(1)) joinGame(id, user);
  performAction(id, users[0], { type: 'start' });
  return { id, users };
}

const play = (id: string) => loadGame(id)!.play as unknown as Play;
const view = (id: string, user: number) => getGameView(id, user)! as any;
/** A board as the browser puts it back together. */
const boardOf = (id: string, user: number) => {
  const { board } = view(id, user);
  return board?.kind === 'dominoes' ? unpackBoard(board) : board;
};

/** Whoever is on turn makes a cat's choice, from nothing but what their own view shows them. */
function step(id: string, users: number[]) {
  const game = loadGame(id)!;
  const engine = engineFor(game.kind)!;
  const seat = engine.seatsToAct(game.play!)[0];
  const board = boardOf(id, users[seat]);
  // The table draws, passes and plays a last trick by itself.
  if (engine.forced(game.play!, game.rules)) vi.advanceTimersByTime(20_000);
  else performAction(id, users[seat], { type: 'move', move: engine.botMove(board, game.rules, (n) => Math.floor(Math.random() * n)) } as never);
}

function playHands(id: string, users: number[], hands: number, each?: () => void) {
  for (let i = 0; play(id).handsPlayed < hands && !play(id).over; i++) {
    if (i > 400 * hands) throw new Error('The hand never finished.');
    step(id, users);
    each?.();
  }
}

const TABLES: [OtherKind, number][] = [
  ['dominoes', 2],
  ['dominoes', 3],
  ['dominoes', 4],
  ['dominoes', 5],
  ['euchre', 4],
];

describe('a whole game', () => {
  it.each(TABLES)('%s with %i players plays to its usual score, and the best total wins', (kind, players) => {
    const { id, users } = startTable(kind, players);
    for (let i = 0; loadGame(id)!.status === 'active'; i++) {
      if (i > 20_000) throw new Error('The game never finished.');
      step(id, users);
    }
    const game = loadGame(id)!;
    expect(game.status).toBe('finished');
    expect(play(id).over).toBe(true);
    expect(Math.max(...play(id).scores)).toBeGreaterThanOrEqual(KINDS[kind].limit!);
    // Every hand is on record, says who played it, and adds up to the totals.
    const records = getRoundRecords(id);
    expect(records.map((r) => r.number)).toEqual(records.map((_, i) => i + 1));
    expect(records.length).toBe(play(id).handsPlayed);
    for (const r of records) expect(r.players).toEqual(users);
    expect(users.map((_, seat) => records.reduce((sum, r) => sum + r.scores[seat], 0))).toEqual(play(id).scores);
    // Nothing went into Hearts' own table.
    expect(sql('SELECT COUNT(*) AS n FROM hands WHERE game_id = ?').get(id)).toEqual({ n: 0 });
    // The finished view still has the last hand, and no board.
    const v = view(id, users[0]);
    expect(v.kind).toBe(kind);
    expect(v.board).toBeNull();
    expect(v.table).toBeNull();
    expect(v.round.number).toBe(records.length);
    expect(v.players.map((p: { score: number }) => p.score)).toEqual(play(id).scores);
  });

  it('a Hearts game an older release dealt in another game’s waiting room still counts in lifetime stats', () => {
    const user = addUser();
    const id = createGame(user, 'Hearts', normalizeSettings({}), 'hearts');
    for (let i = 0; i < 3; i++) performAction(id, user, { type: 'addBot' });
    performAction(id, user, { type: 'start' });
    const games = () => userOverview(user, '').games.length;
    expect(games()).toBe(1);
    sql("UPDATE games SET kind = 'dominoes' WHERE id = ?").run(id);
    expect(games()).toBe(1);
  });

  it('Hearts still says nothing about kinds, and keeps its own table', () => {
    const user = addUser();
    const id = createPlaytest(user, 'Hearts', normalizeSettings({}), 4);
    const v = getGameView(id, user)!;
    expect('kind' in v || 'board' in v || 'rules' in v || 'round' in v || 'teams' in v).toBe(false);
    expect(v.table).not.toBeNull();
    expect(listGamesForUser(user)[0]).not.toHaveProperty('kind');
  });
});

describe('what stays hidden', () => {
  /** Everything in a view that looks like a tile or a card. */
  const things = (kind: OtherKind, value: unknown): string[] => {
    const like = kind === 'dominoes' ? /^[0-6]{2}$/ : /^[9TJQKA][CDHS]$/;
    if (typeof value === 'string') return like.test(value) ? [value] : [];
    if (value && typeof value === 'object') return Object.values(value).flatMap((v) => things(kind, v));
    return [];
  };

  it.each(TABLES)('%s with %i players: nobody is ever sent a tile or card they can’t see', (kind, players) => {
    const { id, users } = startTable(kind, players, { limit: null, rules: kind === 'euchre' ? { stickDealer: false } : {} });
    const outsider = addUser();
    let checks = 0;
    playHands(id, users, 6, () => {
      const { hand, lastHand } = play(id);
      users.forEach((user, seat) => {
        const v = view(id, user);
        const seen = new Set(things(kind, v.board));
        const hidden: string[] = hand.hands.flatMap((h: string[], s: number) => (s === seat ? [] : h));
        if (kind === 'dominoes') hidden.push(...hand.boneyard);
        else {
          // The kitty but for its turned-up card, and what the dealer buried (which the dealer needn't be told again).
          hidden.push(...hand.kitty.slice(1), ...(hand.discard && hand.discard !== hand.kitty[0] ? [hand.discard] : []));
        }
        // The turned-up card was seen by everyone, even once it's in the dealer's hand.
        const open = kind === 'euchre' ? hand.kitty[0] : null;
        for (const x of hidden) if (x !== open && seen.has(x)) throw new Error(`Seat ${seat} was sent ${x}, which is hidden from them.`);
        // The rest of the view is the last hand's result, which shows only what was turned face up.
        if (lastHand && kind === 'euchre') {
          const shown = new Set(lastHand.tricks.flatMap((t: any) => t.plays.map((p: any) => p.card)).concat(lastHand.upCard));
          for (const x of things(kind, v.round)) expect(shown.has(x)).toBe(true);
        }
        expect(v.tools).toBeNull();
        expect(v.dev).toBeNull();
        checks++;
      });
    });
    expect(checks).toBeGreaterThan(100);
    expect(getGameView(id, outsider)).toBeNull();
    // What's saved about a hand's face-down cards is on the server only.
    expect(JSON.stringify(view(id, users[0]))).not.toContain('"dealt"');
  });

  it('only the owner of a playtest table sees every hand', () => {
    const user = addUser();
    const id = createPlaytest(user, 'Solo', usualSettings('euchre'), 4, 'euchre');
    expect(view(id, user).tools.hands.map((h: string[]) => h.length)).toEqual([5, 5, 5, 5]);
  });
});

describe('live update size', () => {
  it.each(TABLES)('%s with %i players and 32-character names: every update stays under 4 KB', (kind, players) => {
    // As big as it gets: the longest names, a move timer, a finished hand on show, and everybody passing instead of drawing or not.
    let largest = 0;
    for (const rules of kind === 'dominoes' ? [{ spinner: 'every', tiles: 5 }, { teams: true, tiles: 7 }] : [{}]) {
      const { id, users } = startTable(kind, players, {
        limit: null,
        rules,
        timer: 300,
        name: 'G'.repeat(GAME_NAME_MAX),
        names: (i) => `Longname${i}`.padEnd(32, 'W'),
      });
      // Only once a hand is well under way: a board only grows.
      playHands(id, users, 5, () => {
        const { hand } = play(id);
        if ((hand.line?.length ?? hand.tricks.length * 4) < 10) return;
        for (const user of users) largest = Math.max(largest, Buffer.byteLength(JSON.stringify(getGameView(id, user))));
      });
    }
    console.log(`Largest ${kind} update with ${players} players: ${largest} bytes of 4096`);
    expect(largest).toBeLessThan(4096);
  });
});

describe('the waiting room', () => {
  it('each game has its own number of seats', () => {
    const [a, b, c, d, e, f] = Array.from({ length: 6 }, () => addUser());
    const two = createGame(a, 'Two', usualSettings('dominoes'), 'dominoes');
    expect(() => performAction(two, a, { type: 'start' })).toThrow(/at least 2/);
    joinGame(two, b);
    performAction(two, a, { type: 'start' });
    expect(loadGame(two)!.status).toBe('active');

    const four = createGame(a, 'Four', usualSettings('euchre'), 'euchre');
    joinGame(four, b);
    joinGame(four, c);
    expect(() => performAction(four, a, { type: 'start' })).toThrow(/at least 4/);
    joinGame(four, d);
    expect(() => joinGame(four, e)).toThrow();
    expect(() => performAction(four, a, { type: 'addBot' })).toThrow();

    const five = createGame(a, 'Five', usualSettings('dominoes'), 'dominoes');
    for (const u of [b, c, d, e]) joinGame(five, u);
    expect(() => joinGame(five, f)).toThrow();
  });

  it.each([1, 2, 3])('a scoreboard opened with only %i seated has a line for each person', (seated) => {
    for (const kind of ['euchre', 'dominoes'] as const) {
      const users = Array.from({ length: seated }, () => addUser());
      const id = createGame(users[0], 'Early', usualSettings(kind), kind);
      for (const u of users.slice(1)) joinGame(id, u);
      expect(roundSheet(loadGame(id)!).sides.map((s) => s.seats)).toEqual(users.map((_, seat) => [seat]));
    }
  });

  it('Change partners goes round all three ways to pair four people, for the host only', () => {
    const users = Array.from({ length: 4 }, () => addUser());
    const id = createGame(users[0], 'Pairs', usualSettings('euchre'), 'euchre');
    for (const u of users.slice(1)) joinGame(id, u);
    expect(view(id, users[0]).teams).toEqual([[0, 2], [1, 3]]);
    expect(() => performAction(id, users[1], { type: 'nextPartners' })).toThrow(/owner/);
    const partners = new Set<number>();
    const mate = () => {
      const seats = getPlayers(id);
      return seats[(seats.find((p) => p.userId === users[0])!.seat + 2) % 4].userId;
    };
    for (let i = 0; i < 3; i++) {
      partners.add(mate());
      performAction(id, users[0], { type: 'nextPartners' });
    }
    expect(partners).toEqual(new Set(users.slice(1)));
  });

  it('house rules can change until the first deal, and only to things that make sense', () => {
    const [a, b] = [addUser(), addUser()];
    const id = createGame(a, 'Rules', usualSettings('dominoes'), 'dominoes');
    joinGame(id, b);
    performAction(id, a, { type: 'settings', settings: { scoreLimit: 100 }, rules: { spinner: 'every' } } as never);
    expect(loadGame(id)!.rules).toMatchObject({ spinner: 'every', scoring: 'both' });
    expect(loadGame(id)!.settings.scoreLimit).toBe(100);
    expect(() => performAction(id, a, { type: 'settings', settings: {}, rules: { spinner: 'sideways' } } as never)).toThrow('Invalid request.');
    expect(() => performAction(id, a, { type: 'settings', settings: { shootTheMoon: false } })).toThrow('Invalid request.');
    expect(() => performAction(id, b, { type: 'settings', settings: {}, rules: { spinner: 'none' } } as never)).toThrow(/owner/);
    performAction(id, a, { type: 'start' });
    updateSettings(id, a, '', { scoreLimit: 150 }, { spinner: 'none' });
    expect(loadGame(id)!.rules).toMatchObject({ spinner: 'every' });
    expect(loadGame(id)!.settings.scoreLimit).toBe(150);
  });
});

describe('at the table', () => {
  it.each(['dominoes', 'euchre'] as const)('%s: only the player on turn can move, and only a move that’s allowed', (kind) => {
    const { id, users } = startTable(kind, 4);
    const seat = play(id).hand.turn as number;
    const other = users[(seat + 1) % 4];
    const move = engineFor(kind)!.botMove(boardOf(id, users[seat]), loadGame(id)!.rules, () => 0);
    const before = JSON.stringify(play(id));
    expect(() => performAction(id, other, { type: 'move', move } as never)).toThrow(/turn/);
    expect(() => performAction(id, addUser(), { type: 'move', move } as never)).toThrow(/not in this game/);
    for (const bad of [null, 'play', { type: 'play' }, { type: 'play', card: '2C' }, { type: '__proto__' }, []]) {
      expect(() => performAction(id, users[seat], { type: 'move', move: bad } as never)).toThrow();
    }
    // Hearts' own moves don't do anything here, and this game's don't work at a Hearts table.
    expect(() => performAction(id, users[seat], { type: 'play', card: '2C' })).toThrow();
    expect(() => performAction(id, users[seat], { type: 'pass', cards: [] })).toThrow();
    expect(JSON.stringify(play(id))).toBe(before);
    const hearts = createPlaytest(users[0], 'Hearts', normalizeSettings({}), 4);
    expect(() => performAction(hearts, users[0], { type: 'move', move } as never)).toThrow();
  });

  it.each(['dominoes', 'euchre'] as const)('%s: someone removed mid-game keeps their hands, and a cat plays on', (kind) => {
    const { id, users } = startTable(kind, 4, { limit: null });
    playHands(id, users, 2);
    performAction(id, users[0], { type: 'removePlayer', userId: users[2] });
    const seats = getPlayers(id);
    expect(seats[2].isBot).toBe(true);
    expect(getGameView(id, users[2])).toBeNull();
    // The cat's own turns come from the clock now.
    for (let i = 0; play(id).handsPlayed < 4; i++) {
      if (i > 1000) throw new Error('The hand never finished.');
      if (play(id).hand.turn === 2) vi.advanceTimersByTime(20_000);
      else step(id, users);
    }
    const records = getRoundRecords(id);
    expect(records[1].players![2]).toBe(users[2]);
    expect(records[3].players![2]).toBe(seats[2].userId);
    // The scoreboard says whose hands were whose.
    const sheet = roundSheet(loadGame(id)!);
    const side = sheet.sides.find((s) => s.seats.includes(2))!;
    expect(side.earlier).toEqual([{ name: expect.any(String), throughHand: 2 }]);
    expect(side.totals.at(-1)).toBe(play(id).scores[2]);
  });

  it('the move timer sits a cat in, and "I’m back" takes the seat again', () => {
    const { id, users } = startTable('euchre', 4, { timer: 30 });
    const seat = play(id).hand.turn as number;
    vi.advanceTimersByTime(29_000);
    expect(view(id, users[seat]).players[seat].autopilot).toBe(false);
    vi.advanceTimersByTime(5_000);
    expect(view(id, users[seat]).players[seat].autopilot).toBe(true);
    performAction(id, users[seat], { type: 'resume' });
    expect(view(id, users[seat]).players[seat].autopilot).toBe(false);
  });

  it.each(['dominoes', 'euchre'] as const)('%s: a tap on something already down counts, and brings back a player a cat sat in for', (kind) => {
    const { id, users } = startTable(kind, 4, { timer: 30, limit: null });
    // Each seat's latest card or tile, tapped again right after it went down.
    const again = (seat: number) => {
      const { hand, lastHand } = play(id);
      const plays = kind === 'euchre' ? [...(lastHand?.tricks ?? []), ...hand.tricks, hand.current].flatMap((t) => t?.plays ?? []) : [...(lastHand?.acts ?? []), ...hand.acts].filter((a) => a.type === 'play');
      const last = plays.filter((p) => p.seat === seat && !hand.hands[seat].includes(p.card ?? p.tile)).at(-1);
      return last && (kind === 'euchre' ? { type: 'play', card: last.card } : { type: 'play', tile: last.tile, on: last.on, exit: last.exit });
    };
    let taps = 0;
    playHands(id, users, 2, () => {
      for (const seat of [0, 1, 2, 3]) {
        const move = again(seat);
        if (!move) continue;
        const before = JSON.stringify(play(id));
        performAction(id, users[seat], { type: 'move', move } as never);
        expect(JSON.stringify(play(id))).toBe(before);
        taps++;
      }
    });
    expect(taps).toBeGreaterThan(20);
    // Out of time: the cat plays, and the late tap says they're back.
    while (!again(engineFor(kind)!.seatsToAct(play(id) as never)[0])) step(id, users);
    const seat = engineFor(kind)!.seatsToAct(play(id) as never)[0];
    vi.advanceTimersByTime(31_000);
    expect(view(id, users[seat]).players[seat].autopilot).toBe(true);
    performAction(id, users[seat], { type: 'move', move: again(seat) } as never);
    expect(view(id, users[seat]).players[seat].autopilot).toBe(false);
  });

  it('ends after the hand when the host asks, can be kept going, and a rematch is the same game with the same rules', () => {
    const { id, users } = startTable('dominoes', 3, { limit: 500, rules: { spinner: 'none', scoring: 'fives' } });
    playHands(id, users, 1);
    endGame(id, users[0], 'after-hand', play(id).hand.number);
    playHands(id, users, 2);
    expect(loadGame(id)!.status).toBe('finished');
    performAction(id, users[0], { type: 'extend', scoreLimit: null } as never);
    expect(loadGame(id)!.status).toBe('active');
    playHands(id, users, 3);
    expect(play(id).handsPlayed).toBe(3);
    endGame(id, users[0], 'now', play(id).hand.number);
    expect(loadGame(id)!.status).toBe('finished');
    performAction(id, users[0], { type: 'rematch' });
    const next = loadGame(view(id, users[0]).rematchId)!;
    expect(next).toMatchObject({ kind: 'dominoes', status: 'lobby', rules: { spinner: 'none', scoring: 'fives' } });
    expect(next.play).toBeNull();
  });

  it('a playtest table can step, finish a hand and take it back', () => {
    const user = addUser();
    const id = createPlaytest(user, 'Solo', { ...usualSettings('euchre'), scoreLimit: null }, 4, 'euchre');
    performAction(id, user, { type: 'dev:bots', botMode: 'manual' });
    const start = JSON.stringify(play(id).hand);
    performAction(id, user, { type: 'dev:ai', scope: 'move' });
    expect(JSON.stringify(play(id).hand)).not.toBe(start);
    performAction(id, user, { type: 'dev:ai', scope: 'hand' });
    expect(play(id).handsPlayed).toBe(1);
    expect(getRoundRecords(id)).toHaveLength(1);
    performAction(id, user, { type: 'dev:undo' });
    expect(play(id).handsPlayed).toBe(0);
    expect(getRoundRecords(id)).toHaveLength(0);
    performAction(id, user, { type: 'dev:undo' });
    expect(JSON.stringify(play(id).hand)).toBe(start);
  });

  it('a cat with the first turn at a new playtest table gets going by itself', () => {
    const user = addUser();
    for (let i = 0; i < 12; i++) {
      const id = createPlaytest(user, 'Solo', usualSettings('dominoes'), 5, 'dominoes');
      vi.advanceTimersByTime(60_000);
      expect(play(id).hand.turn).toBe(0);
    }
  });
});

describe('a game this build doesn’t know', () => {
  it('stays listed and can be opened, but not played', () => {
    const { id, users } = startTable('euchre', 4);
    sql("UPDATE games SET kind = 'bridge' WHERE id = ?").run(id);
    expect(view(id, users[0])).toMatchObject({ kind: null, table: null });
    expect(listGamesForUser(users[0]).find((g) => g.id === id)).toBeDefined();
    expect(() => performAction(id, users[0], { type: 'move', move: { type: 'pass' } } as never)).toThrow(/newer version/);
  });
});

describe('POST /api/games', () => {
  const ask = async (user: number, body: unknown) => {
    const { POST } = await import('../../pages/api/games/index');
    const request = new Request('http://localhost/api/games', { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) });
    const { getUser } = { getUser: (id: number) => ({ ...(sql('SELECT id, username, display_name AS displayName FROM users WHERE id = ?').get(id) as object) }) };
    const res = (await POST({ request, locals: { user: getUser(user) } } as unknown as APIContext)) as Response;
    return { status: res.status, body: await res.json() };
  };

  it('starts any open game with its usual score and rules', async () => {
    const user = addUser();
    const made = await ask(user, { game: 'dominoes', name: 'By app', rules: { spinner: 'every' } });
    expect(made.status).toBe(201);
    expect(loadGame(made.body.id)).toMatchObject({ kind: 'dominoes', status: 'lobby', joinCode: made.body.joinCode, settings: { scoreLimit: 250 }, rules: { spinner: 'every', draw: false } });
    const solo = await ask(user, { game: 'euchre', playtest: true, settings: { scoreLimit: 5 } });
    expect(loadGame(solo.body.id)).toMatchObject({ kind: 'euchre', mode: 'playtest', status: 'active', settings: { scoreLimit: 5 } });
    const hearts = await ask(user, { name: 'Plain' });
    expect(loadGame(hearts.body.id)).toMatchObject({ kind: 'hearts', settings: { scoreLimit: null } });
  });

  it('turns away anything that isn’t right', async () => {
    const user = addUser();
    for (const bad of [
      'not json',
      '[]',
      'null',
      { game: 'bridge', name: 'x' },
      { game: '__proto__', name: 'x' },
      { game: 'dominoes', name: '' },
      { game: 'dominoes', name: 'x', rules: { spinner: 'sideways' } },
      { game: 'dominoes', name: 'x', rules: { nope: true } },
      { game: 'dominoes', name: 'x', settings: { shootTheMoon: true } },
      { game: 'hearts', name: 'x', rules: { spinner: 'every' } },
      { game: 'euchre', playtest: true, players: 5 },
      { game: 'dominoes', playtest: true, players: 1 },
      { game: 'dominoes', name: 'x', playtest: 'yes' },
    ]) {
      expect((await ask(user, bad)).status, JSON.stringify(bad)).toBe(400);
    }
    expect(listGamesForUser(user)).toHaveLength(0);
  });

  it('a game that’s only open where the dev tools are can’t be started on the real site', async () => {
    vi.stubEnv('DEV', false);
    vi.stubEnv('SITE_ENV', '');
    const user = addUser();
    const { askedKind, openKinds } = await import('./new-game');
    expect(openKinds().map((k) => k.kind)).toEqual(Object.values(KINDS).filter((k) => k.open === 'live').map((k) => k.kind));
    if (KINDS.dominoes.open === 'dev') {
      expect(askedKind('dominoes')).toBe('hearts');
      expect((await ask(user, { game: 'dominoes', name: 'x' })).body.error).toMatch(/isn’t open yet/);
    }
    vi.stubEnv('SITE_ENV', 'dev');
    expect(askedKind('dominoes')).toBe('dominoes');
  });
});
