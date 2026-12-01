import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HandRecord } from '../engine/scoring';

// A throwaway database, set before the server modules open it.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hearts-stats-test-'));
process.env.DATABASE_PATH = path.join(dir, 'test.db');
const { sql } = await import('./db');
const { createGame, createPlaytest, getGameView, getHandRecords, getPlayers, joinGame, loadGame, performAction } = await import('./games');
const { forgetStoredHands, gameStats, handFacts, storedHands, userOverview } = await import('./stats');
const { normalizeSettings } = await import('../engine/rules');
const { seatsToAct } = await import('../engine/game');
const { tableTricksWon } = await import('../engine/scoring');

// Nothing moves on a timer unless a test moves the clock on.
beforeEach(() => {
  vi.useFakeTimers({ now: 1_000_000 });
});
afterEach(() => {
  vi.restoreAllMocks();
});
afterAll(() => {
  vi.useRealTimers();
});

let userCount = 0;
function addUser(): number {
  const name = `stats${++userCount}`;
  const res = sql('INSERT INTO users (username, display_name, password_hash, created_at) VALUES (?, ?, NULL, ?)').run(name, name, Date.now());
  return Number(res.lastInsertRowid);
}

/** Four people and no cats, dealt and waiting on the first pass. `users` is in seat order. */
function startTable(settings: Record<string, unknown> = {}) {
  const users = [addUser(), addUser(), addUser(), addUser()];
  const id = createGame(users[0], 'Season', normalizeSettings(settings));
  for (const user of users.slice(1)) joinGame(id, user);
  performAction(id, users[0], { type: 'start' });
  return { id, users, host: users[0] };
}

const state = (id: string) => loadGame(id)!.state!;

/** Whoever the table is waiting on moves: a person from what their own view shows, a cat on its timer. */
function step(id: string) {
  const seat = seatsToAct(state(id))[0];
  const player = getPlayers(id)[seat];
  if (player.isBot) return void vi.advanceTimersByTime(3_000);
  const table = getGameView(id, player.userId)!.table!;
  if (table.phase === 'passing') performAction(id, player.userId, { type: 'pass', cards: table.myHand.slice(0, 3) });
  else performAction(id, player.userId, { type: 'play', card: table.legal[0] });
}

function playTo(id: string, hands: number) {
  for (let i = 0; loadGame(id)!.status === 'active' && state(id).handsPlayed < hands; i++) {
    if (i > 5_000) throw new Error('The game never got there.');
    step(id);
  }
}

/** Every view's numbers for one game and its players. */
const everything = (id: string, users: number[]) => ({ game: gameStats(id), lifetime: users.map((u) => userOverview(u, 'me')) });

/** The same, worked out from the stored hands with nothing kept from before. */
function fresh<T>(fn: () => T): T {
  forgetStoredHands();
  return fn();
}

/** How many stored hand records were parsed while `fn` ran. */
function recordsRead(fn: () => unknown): number {
  const parse = vi.spyOn(JSON, 'parse');
  fn();
  const n = parse.mock.calls.filter(([text]) => typeof text === 'string' && text.includes('"dealt"')).length;
  parse.mockRestore();
  return n;
}

describe('the facts kept from each hand', () => {
  it('are what the stored record says', () => {
    const { id } = startTable();
    playTo(id, 4);
    const records = getHandRecords(id);
    expect(storedHands(id)).toEqual(records.map(handFacts));
    for (const r of records) {
      const facts = handFacts(r);
      expect(facts.tricks).toEqual(tableTricksWon(r));
      expect(facts.queenInCrib).toBe(r.crib.includes('QS'));
      expect(facts.players).toEqual(getPlayers(id).map((p) => p.userId));
      // None of the cards: they're what makes a record big.
      for (const key of ['dealt', 'passes', 'crib', 'penalty', 'tricksWon', 'autoFrom']) expect(facts).not.toHaveProperty(key);
    }
  });

  it('say who passed the Q♠ to whom', () => {
    const { id } = startTable();
    playTo(id, 1);
    const r = getHandRecords(id)[0];
    const passes = [
      ['2C', '3C', '4C'],
      ['5C', '6C', '7C'],
      ['QS', '8C', '9C'],
      ['TC', 'JC', 'KC'],
    ];
    // Three to the right in a four-seat game: seat 2 passes to seat 1.
    expect(handFacts({ ...r, passOffset: 3, passes } as HandRecord).queenPass).toEqual({ from: 2, to: 1 });
    expect(handFacts({ ...r, passOffset: 1, passes: passes.map((p) => p.filter((c) => c !== 'QS')) } as HandRecord).queenPass).toBeNull();
    expect(handFacts({ ...r, passOffset: 0, passes: null }).queenPass).toBeNull();
    expect(handFacts({ ...r, crib: ['QS', '2D', '3D', '4D'] }).queenInCrib).toBe(true);
  });
});

describe('stats kept between views', () => {
  it('read no stored hands when nothing has changed', () => {
    const { id, users } = startTable();
    playTo(id, 3);
    const first = everything(id, users);
    expect(recordsRead(() => expect(everything(id, users)).toEqual(first))).toBe(0);
  });

  it('are the same as working everything out afresh', () => {
    const { id, users, host } = startTable();
    playTo(id, 2);
    // Someone removed, a cat in their seat, and a hand the cat played.
    performAction(id, host, { type: 'removePlayer', userId: users[2] });
    playTo(id, 3);
    const kept = everything(id, users);
    expect(kept.game.removed.map((r) => r.userId)).toEqual([users[2]]);
    expect(kept).toEqual(fresh(() => everything(id, users)));
    // A second time, from what's kept.
    expect(everything(id, users)).toEqual(kept);
  });

  it('show a new hand straight away, reading only that hand', () => {
    const { id, users } = startTable();
    playTo(id, 3);
    everything(id, users);
    playTo(id, 4);
    let now!: ReturnType<typeof everything>;
    // The first view after hand 4 reads that hand alone, and the next one nothing at all.
    expect(recordsRead(() => (now = everything(id, users)))).toBe(1);
    expect(recordsRead(() => everything(id, users))).toBe(0);
    expect(now.game.hands.map((h) => h.number)).toEqual([1, 2, 3, 4]);
    expect(now.game.series.map((s) => s.totals.at(-1))).toEqual(state(id).scores);
    expect(now.game.players.every((p) => p.hands === 4)).toBe(true);
    expect(now.lifetime.map((o) => o.me.hands)).toEqual([4, 4, 4, 4]);
    expect(now.lifetime.map((o) => o.me.total)).toEqual(state(id).scores);
    expect(now).toEqual(fresh(() => everything(id, users)));
  });

  it('show a player the host removed, and the cat in their seat after', () => {
    const { id, users, host } = startTable();
    playTo(id, 1);
    const before = everything(id, users);
    expect(before.game.removed).toEqual([]);
    performAction(id, host, { type: 'removePlayer', userId: users[1] });
    const cat = getPlayers(id)[1].userId;
    let now = everything(id, users);
    expect(now.game.removed.map((r) => [r.userId, r.throughHand])).toEqual([[users[1], 1]]);
    // Their hand is still theirs; the cat has none yet.
    expect(now.game.players.map((p) => [p.userId, p.hands])).toEqual([
      [users[0], 1],
      [cat, 0],
      [users[2], 1],
      [users[3], 1],
      [users[1], 1],
    ]);
    expect(now.lifetime[1].games).toEqual([expect.objectContaining({ id, removed: true, myHands: 1 })]);

    playTo(id, 2);
    now = everything(id, users);
    expect(now.game.players.find((p) => p.userId === cat)!.hands).toBe(1);
    expect(now.game.players.find((p) => p.userId === users[1])!.hands).toBe(1);
    expect(now.lifetime[1].me.hands).toBe(1);
    expect(now.lifetime[0].everyone.find((p) => p.userId === cat)!.hands).toBe(1);
    expect(now).toEqual(fresh(() => everything(id, users)));
  });

  it('run straight on after Keep playing', () => {
    const { id, users, host } = startTable({ scoreLimit: 1 });
    playTo(id, Infinity);
    const finished = everything(id, users);
    expect(finished.lifetime[2]).toMatchObject({ gamesFinished: 1, games: [{ status: 'finished', handsPlayed: 1 }] });

    performAction(id, host, { type: 'extend', scoreLimit: null, handsPlayed: 1 });
    let now = everything(id, users);
    expect(now.lifetime[2]).toMatchObject({ gamesFinished: 0, games: [{ status: 'active', handsPlayed: 1 }] });
    expect(now.game.hands).toBe(finished.game.hands);

    playTo(id, 2);
    now = everything(id, users);
    expect(now.game.hands.map((h) => h.number)).toEqual([1, 2]);
    expect(now.game.series.map((s) => s.totals.at(-1))).toEqual(state(id).scores);
    expect(now.lifetime[2]).toMatchObject({ me: { hands: 2 }, games: [{ handsPlayed: 2 }] });
    expect(now).toEqual(fresh(() => everything(id, users)));
  });

  it('notice an undo that swaps the newest hand for another', () => {
    const owner = addUser();
    const id = createPlaytest(owner, 'Sandbox', normalizeSettings({ scoreLimit: null }), 4);
    performAction(id, owner, { type: 'dev:ai', scope: 'hand' });
    performAction(id, owner, { type: 'dev:ai', scope: 'hand' });
    const old = getHandRecords(id)[1];
    expect(gameStats(id).hands.map((h) => h.number)).toEqual([1, 2]);
    // Hand 2 taken back, dealt again and played: same number, same count, another hand.
    performAction(id, owner, { type: 'dev:undo' });
    performAction(id, owner, { type: 'dev:deal', preset: 'queen-crib' });
    performAction(id, owner, { type: 'dev:ai', scope: 'hand' });
    const swapped = getHandRecords(id);
    expect(swapped[1]).not.toEqual(old);
    expect(gameStats(id).hands).toEqual(swapped.map(handFacts));
    expect(gameStats(id).hands[1].queenInCrib).toBe(true);
    // Taken back to before any hand finished: nothing.
    for (let i = 0; getHandRecords(id).length; i++) {
      if (i > 10) throw new Error('The undo never got there.');
      performAction(id, owner, { type: 'dev:undo' });
    }
    expect(gameStats(id).hands).toEqual([]);
  });

  it('notice an undo of several hands that replays the newest one word for word', () => {
    const owner = addUser();
    const id = createPlaytest(owner, 'Sandbox', normalizeSettings({ scoreLimit: null }), 4);
    performAction(id, owner, { type: 'dev:ai', scope: 'hand' });
    performAction(id, owner, { type: 'dev:ai', scope: 'hand' });
    expect(gameStats(id).hands.map((h) => h.number)).toEqual([1, 2]);
    // As an undo back past hand 1 and a replay would leave it: hand 1 different, hand 2 the same text, both newer.
    const rows = sql('SELECT number, record FROM hands WHERE game_id = ? ORDER BY number').all(id) as { number: number; record: string }[];
    const first = JSON.parse(rows[0].record) as HandRecord;
    const replayedFirst = JSON.stringify({ ...first, scores: first.scores.map((s, i) => (i === 0 ? s + 13 : s)) });
    vi.advanceTimersByTime(60_000);
    sql('DELETE FROM hands WHERE game_id = ?').run(id);
    for (const [number, record] of [
      [1, replayedFirst],
      [2, rows[1].record],
    ] as const)
      sql('INSERT INTO hands (game_id, number, record, completed_at) VALUES (?, ?, ?, ?)').run(id, number, record, Date.now());
    expect(gameStats(id).hands).toEqual(getHandRecords(id).map(handFacts));
    expect(gameStats(id).hands[0].scores[0]).toBe(first.scores[0] + 13);
  });
});
