import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Card, Rng } from '../engine/cards';
import type { GameState } from '../engine/game';
import { startHand } from '../engine/hand';
import type { TableEvent } from '../engine/table-events';
import { LEFT_MS, MIN_SHOW_MS, SHOT_MS, STAGGER_MS } from '../moments';
import { TAUNTS, type TauntEvent, tauntById } from '../taunts';
import type { CatPersonality } from './cats';

// A throwaway database, set before the server modules open it.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hearts-chatter-test-'));
process.env.DATABASE_PATH = path.join(dir, 'test.db');
const { sql } = await import('./db');
const { createGame, createPlaytest, deleteGame, endGame, getPlayers, joinGame, loadGame, performAction, scheduleBots } = await import('./games');
const { subscribe } = await import('./hub');
const { catHit, catsReact, hitReaction, reactionTo } = await import('./chatter');
const { CATS, DEFAULT_CAT, feelingFor, personalityOf, withTraits } = await import('./cats');
const { normalizeSettings } = await import('../engine/rules');

/** The chatter's dice: whatever a test scripts, in order, then 1, which no chance passes. */
let script: number[] = [];
/** The size of each roll asked for, in order. */
let asked: number[] = [];
const dice: Rng = (max) => {
  asked.push(max);
  return (script.shift() ?? 1) % max;
};

const g = globalThis as {
  __heartsChatter?: { off?: boolean; rng?: Rng; cats?: (username: string) => CatPersonality };
  __heartsCatTimers?: Map<string, unknown>;
  __heartsBotTimers?: Map<string, ReturnType<typeof setTimeout>>;
};
const catTimers = () => g.__heartsCatTimers!;

// vitest.setup.ts turns the chatter off for every other test file; here it's on, with scripted dice.
// Cats sit down at random, so every one is pinned to the Phase 4a cat unless a test says otherwise.
beforeEach(() => {
  vi.useFakeTimers({ now: 1_000_000 });
  script = [];
  asked = [];
  g.__heartsChatter = { rng: dice, cats: () => DEFAULT_CAT };
});
afterEach(() => {
  vi.clearAllTimers();
  catTimers().clear();
});
afterAll(() => {
  vi.useRealTimers();
});

let userCount = 0;
function addUser(): number {
  const name = `chat${++userCount}`;
  const res = sql('INSERT INTO users (username, display_name, password_hash, created_at) VALUES (?, ?, NULL, ?)').run(name, name, Date.now());
  return Number(res.lastInsertRowid);
}

/** A started table with people and cats in the seats asked for. `users` is in seat order; the host is the first person. */
function table(seats: ('person' | 'cat')[], settings: Record<string, unknown> = {}) {
  const people = seats.filter((s) => s === 'person').map(() => addUser());
  const host = people[0];
  const id = createGame(host, 'Chatter', normalizeSettings(settings));
  for (const user of people.slice(1)) joinGame(id, user);
  for (const s of seats) if (s === 'cat') performAction(id, host, { type: 'addBot' });
  const cats = getPlayers(id)
    .filter((p) => p.isBot)
    .map((p) => p.userId);
  const waiting = [...people];
  const users = seats.map((s) => (s === 'person' ? waiting.shift()! : cats.shift()!));
  sql('UPDATE game_players SET seat = -seat - 1 WHERE game_id = ?').run(id);
  users.forEach((user, seat) => sql('UPDATE game_players SET seat = ? WHERE game_id = ? AND user_id = ?').run(seat, id, user));
  performAction(id, host, { type: 'start' });
  return { id, host, users };
}

/**
 * A keep hand, so play starts at once. Seat 0 leads the 2♣; seat 2 has no clubs, so it plays the J♦
 * on trick 1, which seat 3 wins with a club.
 */
const DEAL: Card[][] = [
  ['2C', '3C', '4C', '5C', '6C', '7C', '2D', '3D', '4D', '5D', '6D', '7D'],
  ['8C', '9C', 'TC', '8D', '9D', 'TD', '2S', '3S', '4S', '5S', '6S', '7S'],
  ['JD', 'QD', 'KD', 'AD', '8S', '9S', 'TS', 'JS', '2H', '3H', '4H', '5H'],
  ['JC', 'QC', 'KC', 'AC', 'QS', 'KS', 'AS', '6H', '7H', '8H', '9H', 'TH'],
];
const CRIB: Card[] = ['JH', 'QH', 'KH', 'AH'];

/**
 * Deal `hands` in place of the hand in progress (with any other state given), and plan the cats'
 * next move afresh. A test shortcut: real moves always go through performAction.
 */
function deal(id: string, hands: Card[][] = DEAL, more: Partial<GameState> = {}) {
  const s = loadGame(id)!.state!;
  const hand = startHand(s.hand!.number, 4, hands.map((cards) => cards.slice()), CRIB.slice(), 0);
  sql('UPDATE games SET state = ? WHERE id = ?').run(JSON.stringify({ ...s, ...more, hand }), id);
  clearTimeout(g.__heartsBotTimers!.get(id));
  g.__heartsBotTimers!.delete(id);
  scheduleBots(id);
}

/** Listen in on what one player's open tab is sent, and pick out the taunts. */
function listen(id: string, userId: number) {
  const events: { event: string; data: unknown }[] = [];
  const stop = subscribe(id, { userId, send: (event, data) => events.push({ event, data }) });
  return { events, stop, taunts: () => events.filter((e) => e.event === 'taunt').map((e) => e.data as TauntEvent) };
}

const ev = (kind: 'trick' | 'queen' | 'jack' | 'sun' | 'moon', seat: number, handEnd = false): TableEvent => ({ kind, seat, handEnd });
const broke = (seat: number, card: Card = '2H'): TableEvent => ({ kind: 'hearts', seat, card, handEnd: false });

type Seat = Parameters<typeof reactionTo>[1][number];
/** A seat for reactionTo alone, no table needed: a cat if its username starts "bot-", else a person. User ids are 10 + seat. */
const sitting = (seat: number, username: string): Seat => ({ seat, userId: 10 + seat, username, isBot: username.startsWith('bot-') });

describe('a cat at the table reacts, lightly', () => {
  it('when the moment is its own and the dice say so, once the card has landed, and every seated person hears it', () => {
    const { id, users } = table(['person', 'cat', 'person', 'cat']);
    deal(id);
    const tabs = [listen(id, users[0]), listen(id, users[2])];
    // The 1 in 4 passes, then "shock" of sob and shock, then the shortest wait.
    script = [0, 1, 0];
    catsReact(id, [ev('queen', 1)]);
    expect(asked).toEqual([4, 2, 801]);
    vi.advanceTimersByTime(699);
    expect(tabs[0].taunts()).toEqual([]);
    vi.advanceTimersByTime(1);
    for (const tab of tabs) expect(tab.taunts()).toEqual([{ taunt: 'shock', from: users[1], to: null }]);
  });

  it('and not otherwise: nothing is even scheduled', () => {
    const { id, users } = table(['person', 'cat', 'person', 'cat']);
    deal(id);
    const tab = listen(id, users[0]);
    script = [1];
    catsReact(id, [ev('queen', 1)]);
    expect(asked).toEqual([4]);
    expect(catTimers().has(id)).toBe(false);
    vi.advanceTimersByTime(30_000);
    expect(tab.taunts()).toEqual([]);
  });

  it('rarely for a plain trick, and waits between 700 and 1500ms', () => {
    const { id, users } = table(['person', 'cat', 'person', 'cat']);
    deal(id);
    const tab = listen(id, users[0]);
    script = [0, 800];
    catsReact(id, [ev('trick', 3)]);
    expect(asked).toEqual([20, 801]);
    vi.advanceTimersByTime(1_499);
    expect(tab.taunts()).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(tab.taunts()).toEqual([{ taunt: 'cool', from: users[3], to: null }]);
  });

  it('only to the biggest moment of a change, and only one cat', () => {
    const { id, users } = table(['person', 'cat', 'person', 'cat']);
    deal(id);
    const tab = listen(id, users[0]);
    // A person's Q♠ beats a cat's hearts, J♦ and trick: some other cat (here the second) may laugh.
    script = [0, 1, 0];
    catsReact(id, [ev('trick', 1), ev('jack', 3), broke(3), ev('queen', 0)]);
    expect(asked).toEqual([8, 2, 801]);
    vi.advanceTimersByTime(30_000);
    expect(tab.taunts()).toEqual([{ taunt: 'laugh', from: users[3], to: null }]);

    // Hearts broken beats a J♦ and a trick.
    asked = [];
    script = [0, 0];
    catsReact(id, [ev('trick', 3), ev('jack', 3), broke(1, 'QS')]);
    expect(asked).toEqual([4, 801]);
    vi.advanceTimersByTime(30_000);
    expect(tab.taunts().at(-1)).toEqual({ taunt: 'devil', from: users[1], to: null });
  });

  it('keeps one reaction waiting at a time per game', () => {
    const { id, users } = table(['person', 'cat', 'person', 'cat']);
    deal(id);
    const tab = listen(id, users[0]);
    script = [0, 0, 0, 0, 0, 0];
    catsReact(id, [ev('queen', 1)]);
    catsReact(id, [ev('queen', 3)]);
    catHit(id, users[3], users[0], 'rose');
    // The later ones didn't even roll.
    expect(asked).toEqual([4, 2, 801]);
    vi.advanceTimersByTime(30_000);
    expect(tab.taunts()).toEqual([{ taunt: 'sob', from: users[1], to: null }]);
    // Once it's sent, the next can be planned.
    catsReact(id, [ev('queen', 3)]);
    vi.advanceTimersByTime(30_000);
    expect(tab.taunts()).toHaveLength(2);
  });

  it('under its own 15s cooldown, kept per table: a cat at two tables isn’t held up by the other', () => {
    const a = table(['person', 'cat', 'person', 'person']);
    const b = table(['person', 'cat', 'person', 'person']);
    const cat = a.users[1];
    sql('UPDATE game_players SET user_id = ? WHERE game_id = ? AND seat = 1').run(cat, b.id);
    deal(a.id);
    deal(b.id);
    const tabs = [listen(a.id, a.host), listen(b.id, b.host)];
    const react = (id: string) => {
      asked = [];
      script = [0, 0, 0];
      catsReact(id, [ev('queen', 1)]);
    };
    react(a.id);
    react(b.id);
    vi.advanceTimersByTime(700);
    for (const tab of tabs) expect(tab.taunts()).toEqual([{ taunt: 'sob', from: cat, to: null }]);

    // Again at the first table, too soon: the cat is passed over before any dice roll, so nothing waits.
    react(a.id);
    expect(asked).toEqual([]);
    expect(catTimers().has(a.id)).toBe(false);
    // The cooldown began when the first went out (+0.7s), not when it was planned, so it lasts until
    // +15.7s: a moment at exactly +15.7s is still passed over, one after it isn't.
    vi.advanceTimersByTime(15_000);
    react(a.id);
    expect(asked).toEqual([]);
    vi.advanceTimersByTime(1);
    react(a.id);
    expect(asked).toEqual([4, 2, 801]);
    vi.advanceTimersByTime(700);
    expect(tabs[0].taunts()).toHaveLength(2);
    expect(tabs[1].taunts()).toHaveLength(1);
  });

  it('passes over a cat still cooling down, so another cat can still have its say', () => {
    const { id, host, users } = table(['person', 'cat', 'person', 'cat']);
    deal(id);
    const tab = listen(id, host);
    script = [0, 0, 0];
    catsReact(id, [ev('queen', 1)]);
    vi.advanceTimersByTime(700);
    expect(tab.taunts()).toEqual([{ taunt: 'sob', from: users[1], to: null }]);

    // Cooling down, it says nothing about its own moment or a throw, and takes up no slot...
    asked = [];
    script = [0, 0, 0];
    catsReact(id, [ev('jack', 1)]);
    catHit(id, users[1], host, 'tomato');
    expect(asked).toEqual([]);
    expect(catTimers().has(id)).toBe(false);
    // ...so the other cat can answer the next one. At a person's Q♠ it's the only cat looking on: no roll to choose.
    catsReact(id, [ev('queen', 0)]);
    expect(asked).toEqual([8, 801]);
    vi.advanceTimersByTime(700);
    expect(tab.taunts().at(-1)).toEqual({ taunt: 'laugh', from: users[3], to: null });

    // With both cooling down, there's nobody left to look on.
    asked = [];
    catsReact(id, [ev('queen', 2)]);
    expect(asked).toEqual([]);
  });

  it('never from a seat on autopilot, which is a person’s; a cat may still laugh at its Q♠', () => {
    const { id, users } = table(['person', 'person', 'cat', 'cat']);
    deal(id, DEAL, { autopilot: [false, true, false, false] });
    // The forced 2♣ stays put, or it would set the cats playing.
    clearTimeout(g.__heartsBotTimers!.get(id));
    const tab = listen(id, users[0]);
    script = [0, 0, 0, 0, 0, 0];
    catsReact(id, [ev('jack', 1)]);
    catsReact(id, [broke(1)]);
    catsReact(id, [ev('trick', 1)]);
    expect(asked).toEqual([]);
    catsReact(id, [ev('queen', 1)]);
    expect(asked).toEqual([8, 2, 801]);
    vi.advanceTimersByTime(30_000);
    expect(tab.taunts()).toEqual([{ taunt: 'laugh', from: users[2], to: null }]);
  });

  it('a person’s shot gets a cat’s shock or clap, a cat’s own a cool or a devil', () => {
    const { id, users } = table(['person', 'cat', 'person', 'cat']);
    deal(id);
    const tab = listen(id, users[0]);
    script = [0, 0, 1, 0];
    catsReact(id, [ev('trick', 0), ev('sun', 0)]);
    vi.advanceTimersByTime(30_000);
    script = [0, 1, 0];
    catsReact(id, [ev('queen', 3), ev('moon', 3)]);
    vi.advanceTimersByTime(30_000);
    expect(tab.taunts()).toEqual([
      { taunt: 'clap', from: users[1], to: null },
      { taunt: 'devil', from: users[3], to: null },
    ]);
  });

  describe('depends on the moment alone: other hidden hands, the same reaction', () => {
    const swapped = [DEAL[0], DEAL[2], DEAL[1], DEAL[3]];
    const catId = (username: string) => (sql('SELECT id FROM users WHERE username = ? AND is_bot = 1').get(username) as { id: number }).id;

    /**
     * One face-up moment at two tables alike but for who holds which hidden cards: the cats `at` seats
     * 1 and 3 (by username, or whichever sit down), each the personality `cats` gives it. Seats are
     * compared, not user ids, which differ between the tables.
     */
    const twice = (cats: (username: string) => CatPersonality, event: TableEvent, roll: readonly number[], at?: [string, string]) => {
      g.__heartsChatter = { rng: dice, cats };
      return [DEAL, swapped].map((hands) => {
        const { id, users } = table(['person', 'cat', 'person', 'cat']);
        if (at) {
          sql('DELETE FROM game_players WHERE game_id = ? AND seat IN (1, 3)').run(id);
          for (const [i, seat] of [1, 3].entries()) {
            users[seat] = catId(at[i]);
            sql('INSERT INTO game_players (game_id, user_id, seat, joined_at) VALUES (?, ?, ?, ?)').run(id, users[seat], seat, Date.now());
          }
        }
        deal(id, hands);
        const tab = listen(id, users[0]);
        asked = [];
        script = [...roll];
        catsReact(id, [event]);
        vi.advanceTimersByTime(999);
        const early = tab.taunts().length;
        vi.advanceTimersByTime(30_000);
        const seatOf = (user: number | null) => (user === null ? null : users.indexOf(user));
        return { asked, early, taunts: tab.taunts().map((t) => ({ ...t, from: seatOf(t.from), to: seatOf(t.to) })) };
      });
    };

    it('for the Phase 4a cat', () => {
      const sent = twice(() => DEFAULT_CAT, ev('queen', 1), [0, 1, 300]);
      expect(sent[0]).toEqual({ asked: [4, 2, 801], early: 0, taunts: [{ taunt: 'shock', from: 1, to: null }] });
      expect(sent[1]).toEqual(sent[0]);
    });

    it.each(Object.entries(CATS))('for %s, about its own moment', (_, who) => {
      const sent = twice(() => who, ev('queen', 1), [0, 1, 300]);
      expect(sent[1]).toEqual(sent[0]);
    });

    it.each(Object.keys(CATS))('for %s, about another cat’s moment or a person’s, from its feelings', (username) => {
      const who = CATS[username];
      // A cat it feels something about (every real cat has one), at seat 1.
      const other = Object.keys(CATS).find((u) => u !== username && feelingFor(who.rivals, { username: u, isBot: true }) + feelingFor(who.friends, { username: u, isBot: true }) > 0)!;
      const at: [string, string] = [other, username];
      // The other cat's Q♠: the dice say no to its own word, then yes to this cat's feeling about it.
      const sent = twice(personalityOf, ev('queen', 1), [1, 0, 0, 0, 300], at);
      expect(sent[0].taunts).toEqual([expect.objectContaining({ from: 3 })]);
      expect(sent[1]).toEqual(sent[0]);
      // A person's Q♠ (the onlookers' chance says no) and a person's trick, which only feelings answer.
      for (const [event, roll] of [
        [ev('queen', 0), [1, 0, 0, 0, 300]],
        [ev('trick', 2), [0, 0, 0, 300]],
        [broke(1), [1, 0, 0, 0, 300]],
      ] as const) {
        const again = twice(personalityOf, event, roll, at);
        expect(again[1]).toEqual(again[0]);
      }
    });
  });
});

describe('a cat says nothing', () => {
  it('when nobody seated has the table open, and it costs nothing', () => {
    const { id, users } = table(['person', 'cat', 'person', 'cat']);
    deal(id);
    script = [0, 0, 0];
    catsReact(id, [ev('queen', 1)]);
    catHit(id, users[1], users[0], 'tomato');
    expect(asked).toEqual([]);
    expect(catTimers().has(id)).toBe(false);
  });

  it('when the tab closed before its moment came, and that doesn’t use up its cooldown', () => {
    const { id, users } = table(['person', 'cat', 'person', 'cat']);
    deal(id);
    const first = listen(id, users[0]);
    script = [0, 0, 0];
    catsReact(id, [ev('queen', 1)]);
    first.stop();
    vi.advanceTimersByTime(700);
    expect(first.taunts()).toEqual([]);
    const again = listen(id, users[0]);
    script = [0, 0, 0];
    catsReact(id, [ev('queen', 1)]);
    vi.advanceTimersByTime(700);
    expect(again.taunts()).toEqual([{ taunt: 'sob', from: users[1], to: null }]);
  });

  it('when it has left its seat by then', () => {
    const { id, users } = table(['person', 'cat', 'person', 'cat']);
    deal(id);
    const tab = listen(id, users[0]);
    script = [0, 0, 0];
    catsReact(id, [ev('queen', 1)]);
    const other = (sql('SELECT id FROM users WHERE is_bot = 1').all() as { id: number }[]).find((r) => !users.includes(r.id))!.id;
    sql('UPDATE game_players SET user_id = ? WHERE game_id = ? AND seat = 1').run(other, id);
    vi.advanceTimersByTime(30_000);
    expect(tab.taunts()).toEqual([]);
  });

  it('when whoever it would throw back at has been removed by then', () => {
    const { id, host, users } = table(['person', 'cat', 'person', 'cat']);
    deal(id);
    const tab = listen(id, host);
    script = [0, 0, 0];
    catHit(id, users[1], users[2], 'tomato');
    expect(catTimers().has(id)).toBe(true);
    performAction(id, host, { type: 'removePlayer', userId: users[2] });
    vi.advanceTimersByTime(30_000);
    expect(tab.taunts()).toEqual([]);
  });

  it('when the game has ended by then', () => {
    const { id, host } = table(['person', 'cat', 'person', 'cat']);
    deal(id);
    const tab = listen(id, host);
    script = [0, 0, 0];
    catsReact(id, [ev('queen', 1)]);
    endGame(id, host, 'now');
    vi.advanceTimersByTime(30_000);
    expect(tab.taunts()).toEqual([]);
  });

  it('when the game is deleted, which drops the reaction waiting', () => {
    const { id, host } = table(['person', 'cat', 'person', 'cat']);
    deal(id);
    const tab = listen(id, host);
    script = [0, 0, 0];
    catsReact(id, [ev('queen', 1)]);
    expect(catTimers().has(id)).toBe(true);
    const before = tab.events.length;
    deleteGame(id, host);
    expect(catTimers().has(id)).toBe(false);
    vi.advanceTimersByTime(30_000);
    expect(tab.events.slice(before).map((e) => e.event)).toEqual(['deleted']);
  });

  /** A playtest table on manual, dealt DEAL with trick 1 on the felt: seat 3, a cat, takes it and the J♦ with the A♣. */
  function panel() {
    const owner = addUser();
    const id = createPlaytest(owner, 'Undo', normalizeSettings({}), 4);
    performAction(id, owner, { type: 'dev:bots', botMode: 'manual' });
    const custom = { hands: DEAL.map((h) => h.join(' ')), crib: CRIB.join(' ') };
    performAction(id, owner, { type: 'dev:deal', preset: 'custom', custom, passOffset: 0 });
    const tab = listen(id, owner);
    const act = (seat: number, card: Card) => performAction(id, owner, { type: 'dev:act', seat, move: { type: 'play', card } });
    for (const [seat, card] of [[0, '2C'], [1, '8C'], [2, 'JD']] as const) act(seat, card);
    const tricks = () => loadGame(id)!.state!.hand!.tricks.length;
    return { id, owner, tab, custom, act, tricks };
  }

  it('when the playtest panel takes the move back before its moment came', () => {
    const { id, owner, tab, act, tricks } = panel();
    script = [0, 0];
    act(3, 'AC');
    expect(catTimers().has(id)).toBe(true);
    asked = [];
    performAction(id, owner, { type: 'dev:undo' });
    expect(tricks()).toBe(0);
    expect(catTimers().has(id)).toBe(false);
    expect(asked).toEqual([]);
    vi.advanceTimersByTime(30_000);
    expect(tab.taunts()).toEqual([]);
  });

  it('about tricks an undo brings back from before a redeal, or a redeal throwing them away', () => {
    const { id, owner, tab, custom, act, tricks } = panel();
    // The dice say no to the cat's J♦ this time.
    act(3, 'AC');
    expect(tricks()).toBe(1);
    script = [0, 0, 0];
    asked = [];
    performAction(id, owner, { type: 'dev:deal', preset: 'custom', custom, passOffset: 0 });
    expect(tricks()).toBe(0);
    // Back to before the redeal: the same hand number with its trick again, which the table already saw.
    performAction(id, owner, { type: 'dev:undo' });
    expect(tricks()).toBe(1);
    expect(asked).toEqual([]);
    expect(catTimers().has(id)).toBe(false);
    vi.advanceTimersByTime(30_000);
    expect(tab.taunts()).toEqual([]);
  });

  it('about a card from a deal the playtest panel has since thrown away', () => {
    const { id, owner, tab, custom, act } = panel();
    script = [0, 0];
    act(3, 'AC');
    expect(catTimers().has(id)).toBe(true);
    performAction(id, owner, { type: 'dev:deal', preset: 'custom', custom, passOffset: 0 });
    expect(catTimers().has(id)).toBe(false);
    vi.advanceTimersByTime(30_000);
    expect(tab.taunts()).toEqual([]);
  });

  it('when the chatter is switched off', () => {
    const { id, users } = table(['person', 'cat', 'person', 'cat']);
    deal(id);
    listen(id, users[0]);
    g.__heartsChatter = { off: true, rng: dice };
    catsReact(id, [ev('queen', 1)]);
    catHit(id, users[1], users[0], 'tomato');
    expect(asked).toEqual([]);
    expect(catTimers().has(id)).toBe(false);
  });
});

describe('hit by a throw', () => {
  /** A cat at seat 1, hit by the host. */
  function hit(thrown: string, roll: number[]) {
    const { id, host, users } = table(['person', 'cat', 'person', 'cat']);
    deal(id);
    const tab = listen(id, host);
    script = roll;
    catHit(id, users[1], host, thrown);
    return { tab, host, cat: users[1] };
  }

  it('a tomato or a pie: a sob or a shock, once it has landed (1.2–1.9s)', () => {
    const { tab, cat } = hit('tomato', [0, 1, 0, 0]);
    expect(asked).toEqual([4, 3, 2, 701]);
    vi.advanceTimersByTime(1_199);
    expect(tab.taunts()).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(tab.taunts()).toEqual([{ taunt: 'sob', from: cat, to: null }]);

    asked = [];
    const pie = hit('pie', [0, 2, 1, 700]);
    expect(asked).toEqual([4, 3, 2, 701]);
    vi.advanceTimersByTime(1_899);
    expect(pie.tab.taunts()).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(pie.tab.taunts()).toEqual([{ taunt: 'shock', from: pie.cat, to: null }]);
  });

  it('or, about 1 time in 3, the same thing straight back at the thrower', () => {
    const { tab, host, cat } = hit('tomato', [0, 0, 0]);
    expect(asked).toEqual([4, 3, 701]);
    vi.advanceTimersByTime(1_200);
    expect(tab.taunts()).toEqual([{ taunt: 'tomato', from: cat, to: host }]);
  });

  it('a rose or a fish: a heart', () => {
    for (const thrown of ['rose', 'fish']) {
      asked = [];
      const { tab, cat } = hit(thrown, [0, 0]);
      expect(asked).toEqual([4, 701]);
      vi.advanceTimersByTime(1_200);
      expect(tab.taunts()).toEqual([{ taunt: 'heart', from: cat, to: null }]);
    }
  });

  it('nothing when the dice say no, for an emote, or for a person who was hit', () => {
    const { tab } = hit('rose', [1]);
    expect(asked).toEqual([4]);
    const { id, host, users } = table(['person', 'cat', 'person', 'cat']);
    deal(id);
    const other = listen(id, host);
    asked = [];
    script = [0, 0, 0];
    catHit(id, users[1], host, 'laugh');
    catHit(id, users[2], host, 'tomato');
    catHit(id, users[1], host, 'brick');
    expect(asked).toEqual([]);
    vi.advanceTimersByTime(30_000);
    expect([...tab.taunts(), ...other.taunts()]).toEqual([]);
  });
});

describe('the moves that set it off', () => {
  it('a cat’s own card, through its turn: it took the J♦ with the trick', () => {
    const { id, users } = table(['person', 'person', 'person', 'cat']);
    deal(id);
    const tab = listen(id, users[0]);
    performAction(id, users[0], { type: 'play', card: '2C' });
    performAction(id, users[1], { type: 'play', card: '8C' });
    performAction(id, users[2], { type: 'play', card: 'JD' });
    expect(asked).toEqual([]);
    script = [0, 0];
    // The cat plays after its usual pause, and wins the trick: the J♦ beats the trick itself.
    vi.advanceTimersByTime(900);
    expect(loadGame(id)!.state!.hand!.tricks).toHaveLength(1);
    expect(asked).toEqual([4, 801]);
    vi.advanceTimersByTime(700);
    expect(tab.taunts()).toEqual([{ taunt: 'cool', from: users[3], to: null }]);
  });

  it('a person’s move: here, the playtest panel playing for every seat', () => {
    const owner = addUser();
    const id = createPlaytest(owner, 'Panel', normalizeSettings({}), 4);
    performAction(id, owner, { type: 'dev:bots', botMode: 'manual' });
    performAction(id, owner, { type: 'dev:deal', preset: 'custom', custom: { hands: DEAL.map((h) => h.join(' ')), crib: CRIB.join(' ') }, passOffset: 0 });
    const tab = listen(id, owner);
    const cat = getPlayers(id)[3].userId;
    for (const [seat, card] of [[0, '2C'], [1, '8C'], [2, 'JD']] as const) performAction(id, owner, { type: 'dev:act', seat, move: { type: 'play', card } });
    expect(asked).toEqual([]);
    script = [0, 0];
    performAction(id, owner, { type: 'dev:act', seat: 3, move: { type: 'play', card: 'AC' } });
    expect(asked).toEqual([4, 801]);
    vi.advanceTimersByTime(700);
    expect(tab.taunts()).toEqual([{ taunt: 'cool', from: cat, to: null }]);
  });

  // Seat 0 holds every club but the 3♣ and wins every trick; the others have no clubs and dump every
  // point card by trick 6, when the rest is played out (the deal from the auto-finish tests in pace.test.ts).
  const AUTO = {
    hands: [
      '2C 4C 5C 6C 7C 8C 9C TC JC QC KC AC',
      '2H 3H 4H 5H 6H 4D 5D 6D 7D 8D 9D TD',
      '7H 8H 9H TH JH 3S 4S 5S 6S 7S 8S 9S',
      'QH KH AH QS JD QD KD AD TS JS KS AS',
    ],
    crib: '3C 2D 3D 2S',
  };
  const AUTO_TRICKS: Card[][] = [
    ['2C', '4D', '3S', 'QD'],
    ['AC', '2H', '7H', 'QH'],
    ['KC', '3H', '8H', 'KH'],
    ['QC', '4H', '9H', 'AH'],
    ['JC', '5H', 'TH', 'QS'],
    ['TC', '6H', 'JH', 'JD'],
  ];

  /** Seat 0 (the owner) plays every card but the last, which ends the hand with the Moon shot. */
  function toMoon(settings: Record<string, unknown> = {}) {
    const owner = addUser();
    const id = createPlaytest(owner, 'Moon', normalizeSettings({ shootTheSun: false, ...settings }), 4);
    performAction(id, owner, { type: 'dev:bots', botMode: 'manual' });
    performAction(id, owner, { type: 'dev:deal', preset: 'custom', custom: AUTO, passOffset: 0 });
    const tab = listen(id, owner);
    const cards = AUTO_TRICKS.flat();
    // The dice say no to everything on the way (the cat breaking hearts, the owner eating the Q♠).
    cards.slice(0, -1).forEach((card, i) => performAction(id, owner, { type: 'dev:act', seat: i % 4, move: { type: 'play', card } }));
    expect(tab.taunts()).toEqual([]);
    const last = () => performAction(id, owner, { type: 'dev:act', seat: 3, move: { type: 'play', card: 'JD' } });
    return { id, owner, tab, last };
  }

  it('the end of a hand waits until every screen has shown the result', () => {
    const { id, tab, last } = toMoon();
    asked = [];
    // The owner's Moon beats the trick and the J♦: the onlooker's 1 in 8, the first of three cats, "shock".
    script = [0, 0, 0];
    last();
    expect(loadGame(id)!.state!.lastHand).toMatchObject({ moon: 0, autoFrom: 7 });
    expect(asked).toEqual([8, 3, 2]);
    // The final trick's four cards land one after another, then its two messages (played out, the
    // J♦) take their turns, then everyone's last cards, then the Moon banner, then a second's margin.
    const wait = 3 * STAGGER_MS + 2 * MIN_SHOW_MS + LEFT_MS + SHOT_MS + 1_000;
    vi.advanceTimersByTime(wait - 1);
    expect(tab.taunts()).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(tab.taunts()).toEqual([{ taunt: 'shock', from: getPlayers(id)[1].userId, to: null }]);
  });

  it('but not when that hand ended the game', () => {
    const { id, tab, last } = toMoon({ scoreLimit: 1 });
    script = [0, 0, 0];
    last();
    expect(loadGame(id)!.status).toBe('finished');
    expect(catTimers().has(id)).toBe(false);
    vi.advanceTimersByTime(30_000);
    expect(tab.taunts()).toEqual([]);
  });
});

describe('what a cat can say', () => {
  const THREE = [sitting(0, 'chat-person'), sitting(1, 'bot-1'), sitting(2, 'bot-2')];

  /**
   * Everything the cats at `players` say, each the personality `cats` gives it, checked as it goes:
   * an emote to nobody, a throw back at whoever threw, or a throw at whoever the moment is about.
   * Never a throw at anyone else, or at the cat itself.
   */
  function sayings(players: readonly Seat[], cats: (username: string) => CatPersonality) {
    const said = new Set<string>();
    let atSubject = 0;
    for (const roll of [0, 1, 2]) {
      // Every chance passes unless `no` says the first roll fails, so the next step gets its turn; the choices go through each option.
      for (const no of [false, true]) {
        for (const subject of players) {
          const events = [...(['trick', 'queen', 'jack', 'sun', 'moon'] as const).map((kind) => ev(kind, subject.seat)), broke(subject.seat)];
          for (const event of events) {
            for (const cooling of [() => false, (user: number) => user === subject.userId]) {
              let first = no;
              const always: Rng = (max) => {
                if (!first) return max <= 3 ? roll % max : 0;
                first = false;
                return max - 1;
              };
              const r = reactionTo(event, players, always, { cats, cooling });
              if (!r) continue;
              expect(players.find((p) => p.userId === r.cat)?.isBot).toBe(true);
              if (r.to === null) expect(tauntById(r.taunt)?.kind).toBe('emote');
              else {
                expect(tauntById(r.taunt)?.kind).toBe('throw');
                expect(r.to).toBe(subject.userId);
                expect(r.to).not.toBe(r.cat);
                atSubject++;
              }
              said.add(r.taunt);
            }
          }
        }
      }
      const always: Rng = (max) => (max <= 3 ? roll % max : 0);
      for (const cat of players.filter((p) => p.isBot)) {
        for (const thrown of TAUNTS.filter((t) => t.kind === 'throw').map((t) => t.id)) {
          const r = hitReaction(cat.userId, 10, thrown, always, cats(cat.username));
          if (!r) continue;
          expect(r.cat).toBe(cat.userId);
          if (r.to !== null) expect(r).toEqual({ cat: cat.userId, taunt: thrown, to: 10 });
          else expect(tauntById(r.taunt)?.kind).toBe('emote');
          said.add(r.taunt);
        }
      }
    }
    expect([...said].every((id) => tauntById(id))).toBe(true);
    return { said, atSubject };
  }

  it('is always on the taunt list: an emote to nobody, a throw back at whoever threw, or a throw at whoever the moment is about', () => {
    // The Phase 4a cat never throws at anyone about a moment: it has no feelings.
    const plain = sayings(THREE, () => DEFAULT_CAT);
    expect(plain.said.size).toBeGreaterThanOrEqual(8);
    expect(plain.atSubject).toBe(0);
    for (const who of Object.values(CATS)) sayings(THREE, () => who);
    // The real cats as themselves, every one of them at one table or another.
    let atSubject = 0;
    for (const cats of [
      ['bot-1', 'bot-2', 'bot-3', 'bot-4'],
      ['bot-4', 'bot-5', 'bot-6', 'bot-7'],
      ['bot-7', 'bot-3', 'bot-1', 'bot-5'],
    ]) {
      atSubject += sayings([sitting(0, 'chat-person'), ...cats.map((u, i) => sitting(i + 1, u))], personalityOf).atSubject;
    }
    expect(atSubject).toBeGreaterThan(0);
  });
});

describe('each cat’s personality', () => {
  /** Made up for these tests, nothing like the owner's cats: chattier, with picks of its own. */
  const CHATTY = withTraits({
    oneIn: { involved: 2, throwBack: 2 },
    onlooker: 3,
    says: { queen: { own: ['laugh', 'laugh', 'devil'], other: ['clap'] } },
    hit: { rose: ['sleepy'] },
    throwsBack: ['tomato', 'fish'],
  });

  /** A table where the cat at seat 1 is CHATTY and the one at seat 3 the Phase 4a cat. */
  function pinned() {
    const t = table(['person', 'cat', 'person', 'cat']);
    const chatty = getPlayers(t.id)[1].username;
    g.__heartsChatter = { rng: dice, cats: (username) => (username === chatty ? CHATTY : DEFAULT_CAT) };
    deal(t.id);
    return { ...t, tab: listen(t.id, t.host) };
  }

  it('sets how often a cat speaks up about its own moment, and what it says', () => {
    const { id, users, tab } = pinned();
    // A 1 in 2, then three to choose from (two of them a laugh).
    script = [0, 2, 0];
    catsReact(id, [ev('queen', 1)]);
    expect(asked).toEqual([2, 3, 801]);
    vi.advanceTimersByTime(700);
    // The other cat is still the Phase 4a cat.
    asked = [];
    script = [0, 0, 0];
    catsReact(id, [ev('queen', 3)]);
    expect(asked).toEqual([4, 2, 801]);
    vi.advanceTimersByTime(700);
    expect(tab.taunts()).toEqual([
      { taunt: 'devil', from: users[1], to: null },
      { taunt: 'sob', from: users[3], to: null },
    ]);
  });

  it('weights which cat looks on at a person’s Q♠, and what it says', () => {
    const { id, users, tab } = pinned();
    // The table's 1 in 8, then four shares: the chatty cat's three, then the other's one.
    script = [0, 2, 0];
    catsReact(id, [ev('queen', 0)]);
    expect(asked).toEqual([8, 4, 801]);
    // Once its cooldown is over, the same again with the last share.
    vi.advanceTimersByTime(700 + 15_001);
    asked = [];
    script = [0, 3, 0];
    catsReact(id, [ev('queen', 0)]);
    expect(asked).toEqual([8, 4, 801]);
    vi.advanceTimersByTime(700);
    expect(tab.taunts()).toEqual([
      { taunt: 'clap', from: users[1], to: null },
      { taunt: 'laugh', from: users[3], to: null },
    ]);
  });

  it('sets how a cat takes a hit', () => {
    const { id, host, users, tab } = pinned();
    // A rose: a 1 in 2, then its one answer. (How long a reply waits is the hit tests' business.)
    script = [0, 0];
    catHit(id, users[1], host, 'rose');
    expect(asked).toEqual([2, expect.any(Number)]);
    vi.advanceTimersByTime(30_000);
    // A fish, which this cat throws back: a 1 in 2, then a 1 in 2 to throw it.
    asked = [];
    script = [0, 0, 0];
    catHit(id, users[1], host, 'fish');
    expect(asked).toEqual([2, 2, expect.any(Number)]);
    vi.advanceTimersByTime(30_000);
    expect(tab.taunts()).toEqual([
      { taunt: 'sleepy', from: users[1], to: null },
      { taunt: 'fish', from: users[1], to: host },
    ]);
  });

  it('leaves out of the onlookers a cat with no word for that moment, or no share', () => {
    const seats = [
      { seat: 0, userId: 10, username: 'chat-person', isBot: false },
      { seat: 1, userId: 11, username: 'shy', isBot: true },
      { seat: 2, userId: 12, username: 'mum', isBot: true },
      { seat: 3, userId: 13, username: 'plain', isBot: true },
    ];
    const kinds: Record<string, CatPersonality> = {
      shy: withTraits({ onlooker: 0 }),
      mum: withTraits({ says: { queen: { other: [] } } }),
    };
    const cats = (username: string) => kinds[username] ?? DEFAULT_CAT;
    // At a person's Q♠ only the plain cat is left: the table's 1 in 8, and no roll to choose.
    script = [0];
    expect(reactionTo(ev('queen', 0), seats, dice, { cats })).toEqual({ cat: 13, taunt: 'laugh', to: null });
    expect(asked).toEqual([8]);
    // At a shot, the second cat has its word again.
    asked = [];
    script = [0, 0, 0];
    expect(reactionTo(ev('sun', 0), seats, dice, { cats })).toEqual({ cat: 12, taunt: 'shock', to: null });
    expect(asked).toEqual([8, 2, 2]);
  });
});

describe('a cat’s feelings about the others', () => {
  /** Made up for these tests: one cat who can't stand anyone, and one who throws back whatever it answers. */
  const SPITE = withTraits({ rivals: { cats: 8, people: 8 } });
  const PRICKLY = withTraits({ oneIn: { involved: 2, throwBack: 1 }, throwsBack: ['tomato', 'pie'] });

  it('speak up only once the cat whose moment it is has said nothing, and roll nothing when nobody feels anything', () => {
    const players = [sitting(0, 'chat-person'), sitting(1, 'bot-spite'), sitting(2, 'bot-plain')];
    const cats = (username: string) => (username === 'bot-spite' ? SPITE : DEFAULT_CAT);
    // The plain cat's own Q♠ comes first...
    script = [0, 0];
    expect(reactionTo(ev('queen', 2), players, dice, { cats })).toEqual({ cat: 12, taunt: 'sob', to: null });
    expect(asked).toEqual([4, 2]);
    // ...and when it says nothing, the spiteful cat's 8 in 8 always does: "tomato" of laugh, laugh, tomato, at the plain cat.
    asked = [];
    script = [1, 7, 2];
    expect(reactionTo(ev('queen', 2), players, dice, { cats })).toEqual({ cat: 11, taunt: 'tomato', to: 12 });
    expect(asked).toEqual([4, 8, 3]);
    // Cooling down, the plain cat rolls nothing of its own.
    asked = [];
    script = [0, 0];
    expect(reactionTo(ev('queen', 2), players, dice, { cats, cooling: (u) => u === 12 })).toEqual({ cat: 11, taunt: 'laugh', to: null });
    expect(asked).toEqual([8, 3]);
    // About the spiteful cat, nobody feels anything: only its own chance is rolled.
    asked = [];
    script = [1];
    expect(reactionTo(ev('queen', 1), players, dice, { cats })).toBeNull();
    expect(asked).toEqual([4]);
  });

  it('come after the onlookers at a person’s moment, and answer the moments they never do', () => {
    const players = [sitting(0, 'chat-person'), sitting(1, 'bot-spite')];
    const cats = () => SPITE;
    // A person's Q♠: the onlookers' 1 in 8 says no, then the spiteful cat's feeling: a laugh.
    script = [1, 0, 0];
    expect(reactionTo(ev('queen', 0), players, dice, { cats })).toEqual({ cat: 11, taunt: 'laugh', to: null });
    expect(asked).toEqual([8, 8, 3]);
    // A person's trick: no onlooker has a word for it, so straight to the feelings, 8 in 96. "fish" of fish, tomato.
    asked = [];
    script = [7, 0];
    expect(reactionTo(ev('trick', 0), players, dice, { cats })).toEqual({ cat: 11, taunt: 'fish', to: 10 });
    expect(asked).toEqual([96, 2]);
    asked = [];
    script = [8];
    expect(reactionTo(ev('trick', 0), players, dice, { cats })).toBeNull();
    expect(asked).toEqual([96]);
  });

  it('send a throw at the cat whose moment it was, which it never answers: only a person’s throw gets one', () => {
    const { id, users, host } = table(['person', 'cat', 'person', 'cat']);
    const [spite, prickly] = [users[1], users[3]].map((u) => getPlayers(id).find((p) => p.userId === u)!.username);
    g.__heartsChatter = { rng: dice, cats: (username) => (username === spite ? SPITE : username === prickly ? PRICKLY : DEFAULT_CAT) };
    deal(id);
    const tab = listen(id, host);
    // The prickly cat's Q♠: its 1 in 2 says no, the spiteful cat's 8 in 8 yes, "tomato", the shortest wait.
    script = [1, 0, 2, 0];
    catsReact(id, [ev('queen', 3)]);
    expect(asked).toEqual([2, 8, 3, 801]);
    asked = [];
    script = [0, 0, 0, 0];
    vi.advanceTimersByTime(30_000);
    expect(tab.taunts()).toEqual([{ taunt: 'tomato', from: users[1], to: users[3] }]);
    expect(asked).toEqual([]);
    expect(catTimers().has(id)).toBe(false);
    // The same tomato from a person does get thrown straight back.
    catHit(id, users[3], host, 'tomato');
    vi.advanceTimersByTime(30_000);
    expect(tab.taunts().at(-1)).toEqual({ taunt: 'tomato', from: users[3], to: host });
  });
});

describe('the real cats', () => {
  const pippi = CATS['bot-3'];

  it('Pippi goes for Carlito when he eats the Q♠, and leaves Raul alone', () => {
    const players = [sitting(0, 'chat-person'), sitting(1, 'bot-3'), sitting(2, 'bot-5'), sitting(3, 'another-person')];
    // Carlito's own 1 in 8 says no; Pippi's 5 in 8 says yes; "tomato" of laugh, laugh, tomato, at him.
    script = [1, 4, 2];
    expect(reactionTo(ev('queen', 2), players, dice)).toEqual({ cat: 11, taunt: 'tomato', to: 12 });
    expect(asked).toEqual([8, 8, 3]);
    asked = [];
    script = [1, 5];
    expect(reactionTo(ev('queen', 2), players, dice)).toBeNull();
    expect(asked).toEqual([8, 8]);

    // With Raul in his place, whatever his moment, only his own chance is rolled: Pippi's rivalry with him is 0.
    const calm = [sitting(0, 'chat-person'), sitting(1, 'bot-3'), sitting(2, 'bot-2'), sitting(3, 'another-person')];
    for (const event of [ev('queen', 2), ev('jack', 2), ev('trick', 2), ev('sun', 2), broke(2)]) {
      asked = [];
      script = [1];
      expect(reactionTo(event, calm, dice)).toBeNull();
      expect(asked).toEqual([event.kind === 'trick' ? 40 : 6]);
    }
    // Answering a fish, she always throws it straight back.
    asked = [];
    script = [0];
    expect(hitReaction(11, 10, 'fish', dice, pippi)).toEqual({ cat: 11, taunt: 'fish', to: 10 });
    expect(asked).toEqual([3]);
  });

  it('Rosie goes for Serena, and Serena still claps for her', () => {
    const players = [sitting(0, 'chat-person'), sitting(1, 'bot-1'), sitting(2, 'bot-6'), sitting(3, 'another-person')];
    // Serena's trick: her own 1 in 40 says no, Rosie's 6 in 96 says yes, "tomato" of fish, tomato.
    script = [1, 5, 1];
    expect(reactionTo(ev('trick', 2), players, dice)).toEqual({ cat: 11, taunt: 'tomato', to: 12 });
    expect(asked).toEqual([40, 96, 2]);
    // Rosie's 6 is a sure thing at Serena's shot: a roll of 3 out of 4 still throws.
    asked = [];
    script = [1, 3, 1];
    expect(reactionTo(ev('moon', 2), players, dice)).toEqual({ cat: 11, taunt: 'pie', to: 12 });
    expect(asked).toEqual([5, 4, 2]);
    // Rosie's trick: Serena's 1 in 96 says yes, with her one word for it.
    asked = [];
    script = [1, 0];
    expect(reactionTo(ev('trick', 1), players, dice)).toEqual({ cat: 12, taunt: 'clap', to: null });
    expect(asked).toEqual([20, 96]);
  });

  it('Rosie gets her own moments a bit muddled', () => {
    const rosie = CATS['bot-1'];
    const players = [sitting(0, 'chat-person'), sitting(1, 'bot-1'), sitting(2, 'another-person')];
    // Her Q♠ gets a heart, her trick a yawn, and the J♦ a fright.
    script = [0, 1];
    expect(reactionTo(ev('queen', 1), players, dice)).toEqual({ cat: 11, taunt: 'heart', to: null });
    expect(asked).toEqual([4, 3]);
    asked = [];
    script = [0, 1];
    expect(reactionTo(ev('trick', 1), players, dice)).toEqual({ cat: 11, taunt: 'sleepy', to: null });
    expect(asked).toEqual([20, 2]);
    asked = [];
    script = [0];
    expect(reactionTo(ev('jack', 1), players, dice)).toEqual({ cat: 11, taunt: 'shock', to: null });
    expect(asked).toEqual([4]);
    // A tomato: her 1 in 4, not throwing it back (1 in 3), then a heart for it.
    asked = [];
    script = [0, 1, 0];
    expect(hitReaction(11, 10, 'tomato', dice, rosie)).toEqual({ cat: 11, taunt: 'heart', to: null });
    expect(asked).toEqual([4, 3, 3]);
  });

  it('Carlito sends Dash a rose when Dash eats the Q♠, and Dash claps for Carlito', () => {
    const players = [sitting(0, 'chat-person'), sitting(1, 'bot-5'), sitting(2, 'bot-4'), sitting(3, 'another-person')];
    // Dash's own 1 in 3 says no; Carlito's 6 in 8 yes; "rose" of rose and sob, at Dash.
    script = [1, 5, 0];
    expect(reactionTo(ev('queen', 2), players, dice)).toEqual({ cat: 11, taunt: 'rose', to: 12 });
    expect(asked).toEqual([3, 8, 2]);
    // Carlito's trick: his own 1 in 60 says no; Dash's 2 in 96 yes.
    asked = [];
    script = [1, 1];
    expect(reactionTo(ev('trick', 1), players, dice)).toEqual({ cat: 12, taunt: 'clap', to: null });
    expect(asked).toEqual([60, 96]);
  });

  it('Dash claps at a person’s shot and is sorry about a person’s Q♠', () => {
    const players = [sitting(0, 'chat-person'), sitting(1, 'bot-4'), sitting(2, 'another-person'), sitting(3, 'a-third-person')];
    // As the onlooker: the table's 1 in 8, then clap, clap or shock.
    script = [0, 1];
    expect(reactionTo(ev('sun', 0), players, dice)).toEqual({ cat: 11, taunt: 'clap', to: null });
    expect(asked).toEqual([8, 3]);
    // And when the onlookers' chance says no, his liking for people: 1 in 4 at a shot, with one word.
    asked = [];
    script = [1, 0];
    expect(reactionTo(ev('moon', 0), players, dice)).toEqual({ cat: 11, taunt: 'clap', to: null });
    expect(asked).toEqual([8, 4]);
    // A person's Q♠ gets a sob or a shock, never a laugh.
    asked = [];
    script = [0, 0];
    expect(reactionTo(ev('queen', 0), players, dice)).toEqual({ cat: 11, taunt: 'sob', to: null });
    expect(asked).toEqual([8, 2]);
  });

  it('Dash feels both ways about Pippi: a tomato one time, a rose the next', () => {
    const players = [sitting(0, 'chat-person'), sitting(1, 'bot-4'), sitting(2, 'bot-3')];
    // Pippi's Q♠: her own 1 in 3 says no; Dash's 1 + 2 in 8 yes; then his rivalry (the first 1 of 3), "tomato".
    script = [1, 2, 0, 2];
    expect(reactionTo(ev('queen', 2), players, dice)).toEqual({ cat: 11, taunt: 'tomato', to: 12 });
    expect(asked).toEqual([3, 8, 3, 3]);
    // Or his liking (the last 2 of 3), twice as likely: "rose".
    asked = [];
    script = [1, 2, 1, 0];
    expect(reactionTo(ev('queen', 2), players, dice)).toEqual({ cat: 11, taunt: 'rose', to: 12 });
    expect(asked).toEqual([3, 8, 3, 2]);
  });

  it('Cali throws at a person who takes the J♦, sends throws straight back, and answers a rose with nothing', () => {
    const cali = CATS['bot-7'];
    const players = [sitting(0, 'chat-person'), sitting(1, 'bot-7'), sitting(2, 'another-person'), sitting(3, 'a-third-person')];
    // No onlooker has a word for a person's J♦, so straight to Cali's dislike of people: 2 in 8, "fish" of tomato, fish.
    script = [1, 1];
    expect(reactionTo(ev('jack', 0), players, dice)).toEqual({ cat: 11, taunt: 'fish', to: 10 });
    expect(asked).toEqual([8, 2]);
    // A tomato she answers goes straight back, with nothing more to roll.
    asked = [];
    script = [0];
    expect(hitReaction(11, 10, 'tomato', dice, cali)).toEqual({ cat: 11, taunt: 'tomato', to: 10 });
    expect(asked).toEqual([4]);
    // A rose: nothing, not even a roll.
    asked = [];
    expect(hitReaction(11, 10, 'rose', dice, cali)).toBeNull();
    expect(asked).toEqual([]);
  });

  it('Serena and Carlito never throw back, and Carlito never speaks up about a person', () => {
    const always: Rng = () => 0;
    for (const username of ['bot-6', 'bot-5']) {
      for (const thrown of TAUNTS.filter((t) => t.kind === 'throw').map((t) => t.id)) {
        const r = hitReaction(11, 10, thrown, always, CATS[username]);
        expect(r?.to ?? null, `${username} ${thrown}`).toBeNull();
      }
    }
    // Alone with people, Carlito says nothing about their moments, and rolls nothing for them.
    const players = [sitting(0, 'chat-person'), sitting(1, 'bot-5'), sitting(2, 'another-person')];
    for (const event of [ev('queen', 0), ev('sun', 0), ev('jack', 0), ev('trick', 0), broke(0)]) {
      expect(reactionTo(event, players, dice)).toBeNull();
    }
    expect(asked).toEqual([]);
  });
});
