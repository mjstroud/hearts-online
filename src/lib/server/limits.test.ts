import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// A throwaway database, set before the server modules open it.
process.env.DATABASE_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'hearts-test-')), 'test.db');
const { createSession, createUser, getSessionUser, getUser } = await import('./auth');
const { sql } = await import('./db');
const { createGame, createPlaytest, endGame, joinGame, makeHost, rematchGame } = await import('./games');
const { streamsOpen, subscribe } = await import('./hub');
const { HOSTED_LIMIT, NEW_TABLES_A_DAY, PLAYTEST_LIMIT, STREAM_LIMIT, newTableProblem } = await import('./limits');
const { normalizeSettings } = await import('../engine/rules');
const { GET, HEAD } = await import('../../pages/api/games/[id]/events');

const rules = normalizeSettings({});
let made = 0;
const person = async (username = `person${++made}`) => (await createUser(username, 'Person', 'long-enough-pw'))!;

describe('new tables', () => {
  it('stops at ten unfinished games of your own, and starts again once one is over', async () => {
    const host = await person();
    const guest = await person();
    const ids = Array.from({ length: HOSTED_LIMIT }, () => {
      expect(newTableProblem(host, 'normal')).toBeNull();
      return createGame(host.id, 'Table', rules);
    });
    expect(newTableProblem(host, 'normal')).toMatch(/started 10 games/);
    // Playtests have a limit of their own, and sitting at someone else's games costs nothing.
    expect(newTableProblem(host, 'playtest')).toBeNull();
    for (const id of ids) joinGame(id, guest.id);
    expect(newTableProblem(guest, 'normal')).toBeNull();

    sql("UPDATE games SET status = 'finished' WHERE id = ?").run(ids[0]);
    expect(newTableProblem(host, 'normal')).toBeNull();
  });

  it('stops at five playtest tables, except for a site admin', async () => {
    const tester = await person();
    const { id } = await person();
    sql('UPDATE users SET is_admin = 1 WHERE id = ?').run(id);
    const boss = getUser(id)!;
    for (const user of [tester, boss]) for (let i = 0; i < PLAYTEST_LIMIT; i++) createPlaytest(user.id, 'Playtest', rules, 4);
    expect(newTableProblem(tester, 'playtest')).toMatch(/5 playtest tables/);
    expect(newTableProblem(boss, 'playtest')).toBeNull();
  });

  it('stops at twenty in a day, finished or not', async () => {
    const host = await person();
    for (let i = 0; i < NEW_TABLES_A_DAY; i++) createGame(host.id, 'Table', rules);
    sql("UPDATE games SET status = 'finished' WHERE owner_id = ?").run(host.id);
    expect(newTableProblem(host, 'normal')).toMatch(/one day/);
    sql('UPDATE games SET created_at = created_at - 86400001 WHERE owner_id = ?').run(host.id);
    expect(newTableProblem(host, 'normal')).toBeNull();
  });
});

describe('handing on a game', () => {
  it('still counts for whoever made it, so two accounts can’t pass tables back and forth', async () => {
    const [maker, friend] = [await person(), await person()];
    for (let i = 0; i < HOSTED_LIMIT; i++) {
      const id = createGame(maker.id, 'Table', rules);
      joinGame(id, friend.id);
      makeHost(id, maker.id, friend.id);
    }
    expect(newTableProblem(maker, 'normal')).toMatch(/started 10 games/);
    // Being handed ten games doesn't stop someone starting their own.
    expect(newTableProblem(friend, 'normal')).toBeNull();
    // A game from before v11 doesn't say who made it, until it's handed on.
    sql('UPDATE games SET created_by = NULL, owner_id = ? WHERE owner_id = ?').run(maker.id, friend.id);
    expect(newTableProblem(maker, 'normal')).toMatch(/started 10 games/);
    const { id } = sql('SELECT id FROM games WHERE owner_id = ?').get(maker.id) as { id: string };
    makeHost(id, maker.id, friend.id);
    expect(sql('SELECT owner_id, created_by FROM games WHERE id = ?').get(id)).toEqual({ owner_id: friend.id, created_by: maker.id });
    expect(newTableProblem(maker, 'normal')).toMatch(/started 10 games/);
  });
});

describe('twenty tables in a day', () => {
  it('counts them for whoever made them too, once they’re handed on', async () => {
    const [maker, friend] = [await person(), await person()];
    for (let i = 0; i < NEW_TABLES_A_DAY; i++) {
      const id = createGame(maker.id, 'Table', rules);
      joinGame(id, friend.id);
      makeHost(id, maker.id, friend.id);
      sql("UPDATE games SET status = 'finished' WHERE id = ?").run(id);
    }
    expect(newTableProblem(maker, 'normal')).toMatch(/one day/);
    expect(newTableProblem(friend, 'normal')).toBeNull();
  });
});

describe('rematches', () => {
  it('count as new tables for the day, and a second click still finds the first one', async () => {
    const host = await person();
    let id = createPlaytest(host.id, 'Again', rules, 4);
    for (let i = 1; i < NEW_TABLES_A_DAY; i++) {
      endGame(id, host.id, 'now');
      const next = rematchGame(id, host.id);
      expect(rematchGame(id, host.id)).toBe(next);
      id = next;
    }
    endGame(id, host.id, 'now');
    expect(() => rematchGame(id, host.id)).toThrow(/one day/);
  });
});

describe('live streams', () => {
  it('refuses one person’s 21st, and nobody else’s first', async () => {
    const [busy, other] = [await person(), await person()];
    const id = createGame(busy.id, 'Table', rules);
    joinGame(id, other.id);
    const leave = Array.from({ length: STREAM_LIMIT }, () => subscribe(id, { userId: busy.id, send: () => {} }));
    const open = (userId: number, signal?: AbortSignal) =>
      GET({
        params: { id },
        locals: { user: { id: userId }, session: getSessionUser(createSession(userId).token)!.id },
        request: new Request(`http://localhost/api/games/${id}/events`, { signal }),
      } as never) as Response;
    expect(open(busy.id).status).toBe(429);

    const hangUp = new AbortController();
    expect(open(other.id, hangUp.signal).status).toBe(200);
    leave[0]();
    expect(open(busy.id, hangUp.signal).status).toBe(200);
    hangUp.abort();
    leave.forEach((go) => go());
    // A HEAD request has no body to close, so it must never start a stream.
    expect((HEAD({} as never) as Response).body).toBeNull();
    expect(streamsOpen(busy.id)).toBe(0);
  });
});
