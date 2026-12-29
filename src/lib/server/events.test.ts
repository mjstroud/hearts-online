import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { GameView } from '../types';

// A throwaway database, set before the server modules open it.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hearts-test-'));
process.env.DATABASE_PATH = path.join(dir, 'test.db');
const { sql } = await import('./db');
const { createSession, deleteSession, endSessions, getSessionUser } = await import('./auth');
const { deleteAccount, signOutEverywhere } = await import('./admin');
const { createGame, joinGame, performAction } = await import('./games');
const { normalizeSettings } = await import('../engine/rules');
const { GET } = await import('../../pages/api/games/[id]/events');

let userCount = 0;
function addUser(): number {
  const name = `streamer${++userCount}`;
  const res = sql('INSERT INTO users (username, display_name, password_hash, created_at) VALUES (?, ?, NULL, ?)').run(name, name, Date.now());
  return Number(res.lastInsertRowid);
}

const sessionFor = (userId: number, proved = false) => getSessionUser(createSession(userId, { proved }).token)!.id;

/** Opens a player's live stream. close() hangs up and returns every event the stream sent. */
async function openStream(gameId: string, userId: number, session = sessionFor(userId)) {
  const hangUp = new AbortController();
  const request = new Request(`http://localhost/api/games/${gameId}/events`, { signal: hangUp.signal });
  const res = (await GET({ params: { id: gameId }, locals: { user: { id: userId }, session }, request } as never)) as Response;
  const reader = res.body!.getReader();
  /** Hands over each piece as it arrives, until the stream ends. */
  const read = async (each: (text: string) => void) => {
    const decoder = new TextDecoder();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      each(decoder.decode(value, { stream: true }));
    }
  };
  /** Every event sent, once the stream has ended. */
  const drain = async () => {
    let text = '';
    await read((piece) => (text += piece));
    return text
      .split('\n\n')
      .map((block) => /^event: (\w+)\ndata: (.*)$/s.exec(block))
      .filter((m) => m !== null)
      .map((m) => ({ event: m[1], data: JSON.parse(m[2]) }));
  };
  return {
    close() {
      hangUp.abort();
      return drain();
    },
    /** For a stream the server hangs up on itself. */
    drain,
    read,
  };
}

const soon = () => new Promise((r) => setTimeout(r, 15));
const player = (view: GameView, userId: number) => view.players.find((p) => p.userId === userId)!;
/** Reads a stream as it goes, to see what has arrived and whether the server has hung up. */
function watch(stream: Awaited<ReturnType<typeof openStream>>) {
  const seen = { text: '', ended: false, states: () => [...seen.text.matchAll(/^event: state\ndata: (.*)$/gm)].map((m) => JSON.parse(m[1]) as GameView) };
  void stream.read((text) => (seen.text += text)).then(() => (seen.ended = true));
  return seen;
}

describe('live stream', () => {
  it('sends a new stream one first state, and tells everyone else it came online', async () => {
    const alice = addUser();
    const bob = addUser();
    const id = createGame(alice, 'Stream table', normalizeSettings({}));
    joinGame(id, bob);

    const bobStream = await openStream(id, bob);
    const aliceStream = await openStream(id, alice);
    const aliceEvents = await aliceStream.close();
    const bobEvents = await bobStream.close();

    const states = (events: { event: string; data: unknown }[]) =>
      events.filter((e) => e.event === 'state').map((e) => e.data as GameView);
    const aliceOnline = (v: GameView) => v.players.find((p) => p.userId === alice)!.online;

    // Alice: the build id, then exactly one state.
    expect(aliceEvents.map((e) => e.event)).toEqual(['build', 'state']);
    expect(typeof aliceEvents[0].data).toBe('string');
    // Bob: his own first state, Alice coming online, then Alice leaving.
    expect(bobEvents.map((e) => e.event)).toEqual(['build', 'state', 'state', 'state']);
    expect(states(bobEvents).map(aliceOnline)).toEqual([false, true, false]);
  });

  it('hangs up on someone the host removes mid-game, after telling them once', async () => {
    // The cat that takes the seat moves on a timer: keep it still.
    vi.useFakeTimers();
    try {
      const [alice, bob, carol, dave] = [addUser(), addUser(), addUser(), addUser()];
      const id = createGame(alice, 'Kick table', normalizeSettings({}));
      for (const user of [bob, carol, dave]) joinGame(id, user);
      performAction(id, alice, { type: 'start' });

      const bobStream = await openStream(id, bob);
      const carolStream = await openStream(id, carol);
      performAction(id, alice, { type: 'removePlayer', userId: bob });
      const bobEvents = await bobStream.drain();
      // His first state, Carol coming online, then the one goodbye.
      expect(bobEvents.map((e) => e.event)).toEqual(['build', 'state', 'state', 'removed']);

      // Everyone else just gets the new seat: nobody is told Bob went offline on top of that.
      const carolEvents = await carolStream.close();
      expect(carolEvents.map((e) => e.event)).toEqual(['build', 'state', 'state']);
      expect((carolEvents[2].data as GameView).players[1].isBot).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('hangs up the moment someone is signed out, and shows the table they’ve gone', async () => {
    const alice = addUser();
    const bob = addUser();
    const id = createGame(alice, 'Signed out', normalizeSettings({}));
    joinGame(id, bob);
    const bobStream = await openStream(id, bob);
    const aliceStream = await openStream(id, alice);
    const early = watch(bobStream);
    endSessions(alice);
    // The table is told by that alone, not by whatever happens next.
    await soon();
    expect(player(early.states().at(-1)!, alice).online).toBe(false);
    // Nothing more reaches her, whatever happens at the table.
    const seen = (await aliceStream.drain()).length;
    performAction(id, alice, { type: 'shuffleSeats' });
    expect(seen).toBe(2);
    await soon();
    expect(player(early.states().at(-1)!, alice).online).toBe(false);
    void bobStream.close();
  });

  it('hangs up on just the device that was signed out, and never on the one an admin is using', async () => {
    const boss = addUser();
    sql('UPDATE users SET is_admin = 1 WHERE id = ?').run(boss);
    const id = createGame(boss, 'Three devices', normalizeSettings({}));
    const phone = createSession(boss).token;
    const desk = sessionFor(boss, true);
    const streams = [await openStream(id, boss, desk), await openStream(id, boss, getSessionUser(phone)!.id), await openStream(id, boss)];
    const watched = streams.map(watch);
    // Looked at within milliseconds, so it can't be the 25-second check that closed one.
    const ended = async () => (await soon(), watched.map((w) => w.ended));
    expect(await ended()).toEqual([false, false, false]);
    deleteSession(phone);
    expect(await ended()).toEqual([false, true, false]);
    signOutEverywhere(desk, boss);
    expect(await ended()).toEqual([false, true, true]);
    endSessions(boss);
    expect(await ended()).toEqual([true, true, true]);
  });

  it('shows the table “Former player” the moment an account is deleted', async () => {
    const [boss, alice, bob] = [addUser(), addUser(), addUser()];
    sql('UPDATE users SET is_admin = 1 WHERE id = ?').run(boss);
    const id = createGame(alice, 'Deleted', normalizeSettings({}));
    joinGame(id, bob);
    const stream = await openStream(id, bob);
    const seen = watch(stream);
    const { username } = sql('SELECT username FROM users WHERE id = ?').get(alice) as { username: string };
    deleteAccount(sessionFor(boss, true), alice, username);
    await soon();
    expect(player(seen.states().at(-1)!, alice).name).toBe('Former player');
    void stream.close();
  });

  it('refuses a sign-in that has ended, and notices within 25 seconds if one ends by itself', async () => {
    vi.useFakeTimers({ now: Date.now() });
    try {
      const alice = addUser();
      const id = createGame(alice, 'Expiring', normalizeSettings({}));
      const stream = await openStream(id, alice);
      vi.advanceTimersByTime(25_000);
      // Gone without anybody calling endSessions: run out, or deleted behind the server's back.
      sql('DELETE FROM sessions WHERE user_id = ?').run(alice);
      vi.advanceTimersByTime(25_000);
      expect((await stream.drain()).map((e) => e.event)).toEqual(['build', 'state']);

      const res = GET({ params: { id }, locals: { user: { id: alice }, session: 'long gone' }, request: new Request('http://localhost/') } as never) as Response;
      expect(res.status).toBe(401);
      expect((GET({ params: { id }, locals: { user: { id: alice } }, request: new Request('http://localhost/') } as never) as Response).status).toBe(401);
    } finally {
      vi.useRealTimers();
    }
  });
});
