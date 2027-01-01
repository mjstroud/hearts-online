import { describe, expect, it } from 'vitest';
import { type Rng, shuffle } from '../cards';
import { RuleError } from '../hand';
import type { MoveContext } from '../table';
import { dominoes } from './engine';
import { openPlaces, payout, tilePips, tilesEach } from './line';
import {
  DEFAULT_DOMINO_RULES,
  type DominoAct,
  type DominoBoard,
  type DominoHand,
  type DominoMove,
  type DominoRecord,
  type DominoRules,
  type DominoState,
  type Tile,
} from './types';

/** Deterministic RNG for reproducible tests. */
function seeded(seed: number): Rng {
  let x = seed >>> 0 || 1;
  return (max) => {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    return (x >>> 0) % max;
  };
}

const R = DEFAULT_DOMINO_RULES;
const rulesWith = (some: Partial<DominoRules>): DominoRules => ({ ...R, ...some });
/** A table that draws, which the family's doesn't. */
const DRAW = rulesWith({ draw: true });
const ctx = (rules: DominoRules = R, scoreLimit: number | null = null, seed = 1): MoveContext<DominoRules> => ({
  rules,
  scoreLimit,
  rng: seeded(seed),
});
const play = (tile: Tile, on = -1, exit = 0): DominoMove => ({ type: 'play', tile, on, exit });
const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const SET: Tile[] = Array.from({ length: 7 }, (_, a) => Array.from({ length: 7 - a }, (_, i) => `${a}${a + i}`)).flat();

/** Plain checks, not expect(): a few hundred thousand of them have to be quick. */
function must(ok: boolean, what: string) {
  if (!ok) throw new Error(what);
}

/** A game whose first hand is exactly this one, seat 0 to lead. */
function table(hands: Tile[][], boneyard: Tile[] = [], rules: DominoRules = R): DominoState {
  const state = dominoes.newGame(hands.length, rules, seeded(1));
  Object.assign(state.hand!, { leader: 0, turn: 0, hands: copy(hands), dealt: copy(hands), boneyard: boneyard.slice() });
  return state;
}

/** The place where a tile goes against another, for tests that don't care which way out it takes. */
function against(state: DominoState, tile: Tile, other: Tile, rules: DominoRules = R): DominoMove {
  const board = dominoes.board(state, state.hand!.turn, rules)!;
  const place = board.legal.find((l) => l.tile === tile)?.places.find((p) => board.line[p.on]?.tile === other);
  if (!place) throw new Error(`${tile} can’t go on ${other}`);
  return play(tile, place.on, place.exit);
}

describe('the deal', () => {
  it('gives the tiles each table asks for, cut to what the set can deal', () => {
    const each = (rules: Partial<DominoRules>) => [2, 3, 4, 5].map((n) => tilesEach(rulesWith(rules), n));
    // Four players with 7 have the whole set out, so nobody can draw.
    expect(each({})).toEqual([7, 7, 7, 5]);
    expect(each({ draw: true })).toEqual([7, 7, 7, 5]);
    expect(each({ tiles: 5 })).toEqual([5, 5, 5, 5]);
    expect(each({ tiles: 6 })).toEqual([6, 6, 6, 5]);
    expect(each({ tiles: 7 })).toEqual([7, 7, 7, 5]);
  });

  it('deals the whole set once, and starts with a random leader', () => {
    const leaders = new Set<number>();
    for (let seed = 1; seed <= 60; seed++) {
      const { hand, scores, over } = dominoes.newGame(5, R, seeded(seed));
      expect([...hand!.hands.flat(), ...hand!.boneyard].sort()).toEqual(SET);
      expect(hand!.dealt).toEqual(hand!.hands);
      expect(hand!.leader).toBe(hand!.turn);
      expect([scores, over, hand!.number]).toEqual([[0, 0, 0, 0, 0], false, 1]);
      leaders.add(hand!.leader);
    }
    expect([...leaders].sort()).toEqual([0, 1, 2, 3, 4]);
  });
});

describe('house rules', () => {
  it('start as the family plays: the first double only, no drawing, and the pips left over count', () => {
    expect(dominoes.normalizeRules(null)).toEqual({ scoring: 'both', spinner: 'first', draw: false, tiles: 'auto', leftovers: true, teams: false });
  });

  it('keeps what makes sense and puts the default for the rest', () => {
    const all: DominoRules = { scoring: 'fives', spinner: 'every', draw: true, tiles: 6, leftovers: false, teams: true };
    expect(dominoes.normalizeRules(all)).toEqual(all);
    const half = { scoring: 'threes', draw: 'yes', tiles: 9, spinner: null, extra: 1 };
    expect(dominoes.normalizeRules(half)).toEqual(rulesWith({ scoring: 'threes' }));
    for (const odd of [null, undefined, 'both', 7, [], [1], JSON.parse('{"__proto__":{"scoring":"none"}}'), { constructor: 1 }]) {
      expect(dominoes.normalizeRules(odd)).toEqual(R);
    }
    expect(dominoes.normalizeRules(Object.create({ scoring: 'none' }))).toEqual(R);
  });

  it('always scores something, or a game would never end', () => {
    expect(dominoes.normalizeRules({ scoring: 'none', leftovers: false })).toEqual(rulesWith({ scoring: 'none' }));
  });

  it('refuses unknown names and values', () => {
    for (const good of [{}, R, { tiles: 5 }, { tiles: 'auto' }, { teams: true, draw: false }]) expect(dominoes.checkRules(good)).toBe(true);
    for (const odd of [null, undefined, [], 'both', 1]) expect(dominoes.checkRules(odd)).toBe(false);
    const bad = [{ tiles: '5' }, { tiles: 8 }, { tiles: NaN }, { tiles: [5] }, { draw: 1 }, { scoring: 'BOTH' }, { spinner: undefined }];
    for (const odd of bad) expect(dominoes.checkRules(odd)).toBe(false);
    for (const key of ['spinners', 'constructor', 'toString', '__proto__']) {
      expect(dominoes.checkRules(JSON.parse(`{"${key}":"first"}`))).toBe(false);
    }
  });

  it('pairs off only four players', () => {
    const teams = rulesWith({ teams: true });
    expect(dominoes.teams(teams, 4)).toEqual([[0, 2], [1, 3]]);
    expect([2, 3, 5].map((n) => dominoes.teams(teams, n))).toEqual([null, null, null]);
    expect(dominoes.teams(R, 4)).toBeNull();
  });
});

describe('playing', () => {
  it('scores the opening tile and passes the turn clockwise', () => {
    const state = table([['55', '01'], ['35', '02'], ['66', '03']], ['04']);
    const { completed, gameOver, events } = dominoes.move(state, 0, play('55'), ctx());
    expect([completed, gameOver]).toEqual([null, false]);
    expect(events).toEqual([{ kind: 'trick', seat: 0, handEnd: false }]);
    expect(state.hand).toMatchObject({ turn: 1, points: [10, 0, 0], hands: [['01'], ['35', '02'], ['66', '03']] });
    expect(state.hand!.acts).toEqual([{ type: 'play', seat: 0, tile: '55', on: -1, exit: 0, points: 10, total: 10 }]);
    expect(dominoes.totals(state)).toEqual([10, 0, 0]);
    expect(state.scores).toEqual([0, 0, 0]);
  });

  it('pays 15 double, and says so', () => {
    const state = table([['36', '13'], ['66', '02']], ['34']);
    dominoes.move(state, 0, play('36'), ctx());
    const { events } = dominoes.move(state, 1, against(state, '66', '36'), ctx());
    expect(state.hand!.points).toEqual([9, 30]);
    expect(events).toEqual([
      { kind: 'trick', seat: 1, handEnd: false },
      { kind: 'jack', seat: 1, handEnd: false },
    ]);
    const fives = rulesWith({ scoring: 'fives' });
    const plain = table([['36', '13'], ['66', '02']], ['34'], fives);
    expect(dominoes.move(plain, 0, play('36'), ctx(fives)).events).toEqual([]);
    expect(dominoes.move(plain, 1, play('66', 0, 1), ctx(fives)).events).toEqual([{ kind: 'trick', seat: 1, handEnd: false }]);
    expect(plain.hand!.points).toEqual([0, 15]);
  });

  it('draws until something fits, and leaves the turn there', () => {
    const state = table([['55', '01'], ['12', '02'], ['66', '03']], ['04', '35', '34', '33'], DRAW);
    dominoes.move(state, 0, play('55'), ctx(DRAW));
    expect(dominoes.forced(state, DRAW)).toEqual({ type: 'draw' });
    expect(dominoes.board(state, 1, DRAW)).toMatchObject({ legal: [], stuck: 'draw', drew: [] });
    expect(() => dominoes.move(state, 1, { type: 'pass' }, ctx(DRAW))).toThrow('Draw before you pass.');
    const key = dominoes.turnKey(state);
    expect(dominoes.move(state, 1, { type: 'draw' }, ctx(DRAW))).toEqual({ completed: null, gameOver: false, events: [] });
    expect(state.hand).toMatchObject({ turn: 1, boneyard: ['04'], hands: [['01'], ['12', '02', '33', '34', '35'], ['66', '03']] });
    expect(state.hand!.acts.at(-1)).toEqual({ type: 'draw', seat: 1, count: 3 });
    expect(dominoes.turnKey(state)).not.toBe(key);
    expect(dominoes.forced(state, DRAW)).toBeNull();

    // Only the seat that drew learns which.
    expect(dominoes.board(state, 1, DRAW)).toMatchObject({ drew: ['33', '34', '35'], stuck: null, legal: [{ tile: '35' }] });
    for (const seat of [0, 2, null]) {
      expect(dominoes.board(state, seat, DRAW)).toMatchObject({ drew: [], legal: [], stuck: null, counts: [1, 5, 2] });
    }
    dominoes.move(state, 1, against(state, '35', '55', DRAW), ctx(DRAW));
    expect(dominoes.board(state, 1, DRAW)!.drew).toEqual([]);
  });

  it('passes when the boneyard runs out', () => {
    const state = table([['55', '01'], ['12', '02'], ['56', '03']], ['33', '34'], DRAW);
    dominoes.move(state, 0, play('55'), ctx(DRAW));
    dominoes.move(state, 1, { type: 'draw' }, ctx(DRAW));
    expect(state.hand).toMatchObject({ turn: 1, boneyard: [] });
    expect(dominoes.board(state, 1, DRAW)).toMatchObject({ stuck: 'pass', drew: ['34', '33'] });
    expect(dominoes.forced(state, DRAW)).toEqual({ type: 'pass' });
    expect(() => dominoes.move(state, 1, { type: 'draw' }, ctx(DRAW))).toThrow(RuleError);
    dominoes.move(state, 1, { type: 'pass' }, ctx(DRAW));
    expect(state.hand!.turn).toBe(2);
    expect(state.hand!.acts.at(-1)).toEqual({ type: 'pass', seat: 1 });
  });

  it('just passes when the family plays, whatever nobody was dealt', () => {
    const state = table([['55', '01'], ['12', '02'], ['56', '03']], ['35', '45']);
    dominoes.move(state, 0, play('55'), ctx());
    expect(dominoes.forced(state, R)).toEqual({ type: 'pass' });
    expect(() => dominoes.move(state, 1, { type: 'draw' }, ctx())).toThrow(RuleError);
    dominoes.move(state, 1, { type: 'pass' }, ctx());
    expect(state.hand).toMatchObject({ turn: 2, boneyard: ['35', '45'], acts: [{ type: 'play' }, { type: 'pass', seat: 1 }] });
  });

  it('makes a seat that can play do it, but never plays its only tile for it', () => {
    const state = table([['55', '01'], ['35', '02'], ['66', '03']], ['04']);
    expect(dominoes.forced(state, R)).toBeNull();
    for (const type of ['draw', 'pass']) expect(() => dominoes.move(state, 0, { type }, ctx())).toThrow('You have a tile that fits');
    dominoes.move(state, 0, play('55'), ctx());
    for (const type of ['draw', 'pass']) expect(() => dominoes.move(state, 1, { type }, ctx())).toThrow('You have a tile that fits');
    expect(dominoes.forced(state, R)).toBeNull();
  });

  it('refuses anything odd in plain words, and changes nothing', () => {
    const state = table([['36', '01', '56'], ['66', '02'], ['33', '03']], ['04']);
    const odd: unknown[] = [
      null, undefined, 'play', 7, NaN, true, [], ['play'], {}, { type: 'PLAY' }, { type: ['pass'] }, { type: null }, { type: 'constructor' },
      { type: '__proto__' }, JSON.parse('{"__proto__":{"type":"pass"}}'), Object.create({ type: 'pass' }),
      { type: 'play' }, { type: 'play', tile: '36' }, { type: 'play', tile: '36', on: -1 },
      ...['63', '3', '', '367', 36, null, ['36'], { 0: '3', 1: '6' }, '__proto__', 'constructor'].map((tile) => ({ ...play('36'), tile })),
      ...['-1', null, NaN, Infinity, 0.5, [-1], {}, true, '__proto__', 'length'].map((on) => ({ type: 'play', tile: '36', on, exit: 0 })),
      ...['0', null, NaN, -0.5, [0], {}, false, 'constructor'].map((exit) => ({ type: 'play', tile: '36', on: -1, exit })),
      // Well formed, but not here: a place on an empty table, a tile somebody else holds.
      play('36', 0, 0), play('36', -1, 1), play('36', -2, 0), play('66'), play('04'),
    ];
    const refuse = (seat: number, moves: unknown[]) => {
      const before = JSON.stringify(state);
      for (const move of moves) {
        let error: unknown;
        try {
          dominoes.move(state, seat, move, ctx());
        } catch (err) {
          error = err;
        }
        expect(error, JSON.stringify(move)).toBeInstanceOf(RuleError);
        expect((error as Error).message).toMatch(/^[A-Z][^{}[\]_]{8,70}\.$/);
        expect(JSON.stringify(state)).toBe(before);
      }
    };
    refuse(0, odd);
    for (const seat of [1, 2, 3, -1, NaN, 0.5, '0', null, undefined]) refuse(seat as number, [play('36'), play('66'), { type: 'pass' }]);
    expect(Object.prototype).not.toHaveProperty('type');

    dominoes.move(state, 0, play('36'), ctx());
    // Now 66 fits only on the six: not the three, a used or missing way out, or a tile that isn't there.
    refuse(1, [...odd, play('66'), play('66', 0, 0), play('66', 0, 2), play('66', 0, 32)]);
    refuse(1, [play('66', 1, 0), play('66', 99, 0), play('02', 0, 0)]);
    expect(() => dominoes.move(state, 1, play('66', 0, 0), ctx())).toThrow('That tile doesn’t fit there.');
    // Anything extra sent along is dropped.
    dominoes.move(state, 1, { ...play('66', 0, 1), seat: 0, points: 500 }, ctx());
    expect(state.hand!.line[1]).toEqual({ tile: '66', seat: 1, on: 0, exit: 1, entry: 0, points: 30 });
    dominoes.move(state, 2, play('33', 0, 0), ctx());
    refuse(0, [play('56', 1, 0), play('56', 1, 4)]);
    // The spinner's tip, with its far side still open.
    dominoes.move(state, 0, play('56', 1, 2), ctx());
  });

  it('refuses moves once the game is over', () => {
    const state = table([['55'], ['35', '02']]);
    expect(dominoes.move(state, 0, play('55'), ctx(R, 10)).gameOver).toBe(true);
    expect(() => dominoes.move(state, 0, play('55'), ctx(R, 10))).toThrow('The game is over.');
    expect([dominoes.seatsToAct(state), dominoes.turnKey(state)]).toEqual([[], '']);
    expect([dominoes.board(state, 0, R), dominoes.reveal(state)]).toEqual([null, []]);
    expect([dominoes.started(state), dominoes.pace(state), dominoes.forced(state, R)]).toEqual([false, 'move', null]);
    expect(dominoes.totals(state)).toEqual(state.scores);
  });
});

describe('the end of a hand', () => {
  it('scores the last tile, then everyone else’s pips', () => {
    const state = table([['55'], ['35', '02'], ['66', '06']], ['11']);
    const { completed, events } = dominoes.move(state, 0, play('55'), ctx());
    expect(completed).toEqual({
      number: 1,
      numPlayers: 3,
      scores: [38, 0, 0],
      leader: 0,
      how: 'out',
      winner: 0,
      played: [10, 0, 0],
      bonus: 28,
      left: [[], ['35', '02'], ['66', '06']],
      dealt: [['55'], ['35', '02'], ['66', '06']],
      acts: [{ type: 'play', seat: 0, tile: '55', on: -1, exit: 0, points: 10, total: 10 }],
    });
    expect(events).toEqual([
      { kind: 'trick', seat: 0, handEnd: true },
      { kind: 'sun', seat: 0, handEnd: true },
      { kind: 'queen', seat: 2, handEnd: true },
    ]);
    expect(dominoes.summary(completed!)).toEqual({
      number: 1,
      scores: [38, 0, 0],
      how: 'out',
      winner: 0,
      played: [10, 0, 0],
      bonus: 28,
      left: [[], ['35', '02'], ['66', '06']],
      pips: [0, 10, 18],
      last: { seat: 0, tile: '55', on: -1, exit: 0, points: 10, total: 10 },
    });
    // The winner leads the next hand, dealt in the same call.
    expect(state).toMatchObject({ scores: [38, 0, 0], handsPlayed: 1, over: false, hand: { number: 2, leader: 0, turn: 0, acts: [] } });
    expect([dominoes.pace(state), dominoes.started(state), dominoes.totals(state)]).toEqual(['dealt', false, [38, 0, 0]]);
    expect(dominoes.board(state, 1, R)).toMatchObject({ recent: [], drew: [], line: [], open: [], total: 0 });
  });

  it('gives no leftover points when the table plays without', () => {
    const bare = rulesWith({ leftovers: false });
    const { completed } = dominoes.move(table([['55'], ['35', '02']], [], bare), 0, play('55'), ctx(bare));
    expect(completed).toMatchObject({ winner: 0, bonus: 0, scores: [10, 0] });
  });

  it('ends a blocked hand at once and pays the fewest pips everyone else’s, all of them', () => {
    const state = table([['55', '01'], ['12', '02'], ['66', '03']]);
    const { completed, events } = dominoes.move(state, 0, play('55'), ctx());
    expect(completed).toMatchObject({ how: 'blocked', winner: 0, played: [10, 0, 0], bonus: 3 + 2 + 15, scores: [30, 0, 0] });
    expect(events).toEqual([
      { kind: 'trick', seat: 0, handEnd: true },
      { kind: 'bold', seat: 0, handEnd: true },
      { kind: 'queen', seat: 2, handEnd: true },
    ]);
  });

  it('pays nobody for a tie, and draws lots for the next lead', () => {
    const leaders = new Set<number>();
    for (let seed = 1; seed <= 40; seed++) {
      const state = table([['55', '03'], ['12', '66'], ['01', '02']]);
      const { completed } = dominoes.move(state, 0, play('55'), ctx(R, null, seed));
      expect(completed).toMatchObject({ how: 'blocked', winner: null, bonus: 0, scores: [10, 0, 0] });
      leaders.add(state.hand!.leader);
    }
    expect([...leaders].sort()).toEqual([0, 1, 2]);
  });

  it('gives the blocked hand to somebody other than the last to play', () => {
    const state = table([['55', '66'], ['12', '02'], ['01', '04']]);
    const { completed, events } = dominoes.move(state, 0, play('55'), ctx());
    expect(completed).toMatchObject({ winner: null, bonus: 0 });
    expect(events.map((e) => e.kind)).toEqual(['trick', 'bold']);
    const other = table([['55', '66'], ['12', '02'], ['01', '03']]);
    expect(dominoes.move(other, 0, play('55'), ctx()).completed).toMatchObject({ winner: 2, bonus: 12 + 5, scores: [10, 0, 17] });
    expect(other.hand!.leader).toBe(2);
  });

  it('is blocked when a draw empties the boneyard and nobody can go on', () => {
    const state = table([['55', '01'], ['12', '02'], ['66', '03']], ['33', '34'], DRAW);
    dominoes.move(state, 0, play('55'), ctx(DRAW));
    const { completed, events } = dominoes.move(state, 1, { type: 'draw' }, ctx(DRAW));
    expect(completed).toMatchObject({ how: 'blocked', winner: 0, left: [['01'], ['12', '02', '34', '33'], ['66', '03']] });
    // Nobody's play did it, so nobody gets the credit.
    expect(events).toEqual([{ kind: 'queen', seat: 1, handEnd: true }]);
    expect(dominoes.summary(completed!).last).toBeNull();
  });

  it('is blocked when every open number has run out, even with tiles left to draw', () => {
    // Six sixes down with a six at both ends; the last one closes it.
    const flat = rulesWith({ spinner: 'none', draw: true });
    const state = table([['06', '01', '26', '56', '36', '46', '11'], ['00', '16', '25', '66', '34', '22']], ['33', '44'], flat);
    const steps: Tile[] = ['06', '00', '01', '16', '26', '25', '56', '66', '36', '34'];
    steps.forEach((tile, i) => {
      const move = i ? against(state, tile, steps[i - 1], flat) : play(tile);
      expect(dominoes.move(state, state.hand!.turn, move, ctx(flat)).completed).toBeNull();
    });
    const { completed, events } = dominoes.move(state, 0, against(state, '46', '34', flat), ctx(flat));
    expect(completed).toMatchObject({ how: 'blocked', winner: 0, left: [['11'], ['22']], bonus: 4 });
    expect(events.at(-1)).toEqual({ kind: 'bold', seat: 0, handEnd: true });
  });

  it('says nothing about who is left with most when it’s level, light or in pairs', () => {
    const kinds = (hands: Tile[][], rules = R) => dominoes.move(table(hands, [], rules), 0, play('55'), ctx(rules)).events.map((e) => e.kind);
    expect(kinds([['55'], ['66', '03'], ['12']])).toContain('queen');
    expect(kinds([['55'], ['66', '03'], ['56', '04']])).not.toContain('queen');
    expect(kinds([['55'], ['66', '02'], ['12']])).not.toContain('queen');
    expect(kinds([['55'], ['66', '03'], ['12'], ['01']], rulesWith({ teams: true }))).not.toContain('queen');
  });
});

describe('partners', () => {
  const pairs = rulesWith({ teams: true });

  it('share what they make as it’s made', () => {
    const state = table([['55', '01'], ['35', '02'], ['36', '04'], ['66', '03']], ['11'], pairs);
    dominoes.move(state, 0, play('55'), ctx(pairs));
    dominoes.move(state, 1, against(state, '35', '55', pairs), ctx(pairs));
    // 55 and a six, 16. Then the double six, 22. Neither pays.
    dominoes.move(state, 2, against(state, '36', '35', pairs), ctx(pairs));
    expect(state.hand!.points).toEqual([10, 0, 0, 0]);
    expect(dominoes.totals(state)).toEqual([10, 0, 10, 0]);
    expect(dominoes.totals(copy(state))).toEqual([10, 0, 10, 0]);
    expect(dominoes.board(state, 0, pairs)!.points).toEqual([10, 0, 0, 0]);
  });

  it('take all the other pair’s pips, whatever a partner still holds', () => {
    const { completed } = dominoes.move(table([['55'], ['35', '02'], ['12', '01'], ['66', '06']], [], pairs), 0, play('55'), ctx(pairs));
    expect(completed).toMatchObject({ how: 'out', winner: 0, played: [10, 0, 0, 0], bonus: 28, scores: [38, 0, 38, 0] });
  });

  it('score for going out beside a heavy hand too', () => {
    const { completed } = dominoes.move(table([['55'], ['01'], ['66', '56'], ['02']], [], pairs), 0, play('55'), ctx(pairs));
    expect(completed).toMatchObject({ winner: 0, bonus: 3, scores: [13, 0, 13, 0] });
  });

  it('win a blocked hand on the pair’s total, and the lighter of the two leads', () => {
    // 1 + 12 against 3 + 9: the odd seats win, though seat 0 holds least.
    const state = table([['55', '01'], ['12'], ['66'], ['36']], [], pairs);
    const { completed } = dominoes.move(state, 0, play('55'), ctx(pairs));
    expect(completed).toMatchObject({ how: 'blocked', winner: 1, bonus: 13, scores: [10, 13, 10, 13] });
    expect(state.hand!.leader).toBe(1);
    const level = dominoes.move(table([['55', '01'], ['12'], ['66'], ['46']], [], pairs), 0, play('55'), ctx(pairs));
    expect(level.completed).toMatchObject({ winner: null, bonus: 0, scores: [10, 0, 10, 0] });
  });

  it('level with each other after winning a blocked hand, let the one whose turn was next lead', () => {
    const state = table([['55', '12'], ['66'], ['03'], ['46']], [], pairs);
    expect(dominoes.move(state, 0, play('55'), ctx(pairs)).completed).toMatchObject({ how: 'blocked', winner: 2, bonus: 22, scores: [32, 0, 32, 0] });
    expect(state.hand!.leader).toBe(2);
  });
});

describe('the game', () => {
  it('is over the moment somebody reaches the limit, in the middle of a hand', () => {
    const state = table([['36', '01', '02'], ['66', '05', '04'], ['11', '12']], ['33']);
    state.scores = [120, 115, 139];
    expect(dominoes.move(state, 0, play('36'), ctx(R, 145))).toMatchObject({ completed: null, gameOver: false });
    const { completed, gameOver, events } = dominoes.move(state, 1, against(state, '66', '36'), ctx(R, 145));
    // 115 and the 30 that 15 pays, exactly the limit. Nobody scores for the tiles still held.
    expect(completed).toMatchObject({ how: 'limit', winner: 1, played: [9, 30, 0], bonus: 0, scores: [9, 30, 0], left: [['01', '02'], ['05', '04'], ['11', '12']] });
    expect(gameOver).toBe(true);
    expect(state).toMatchObject({ over: true, hand: null, scores: [129, 145, 139], handsPlayed: 1 });
    expect(events).toEqual([
      { kind: 'trick', seat: 1, handEnd: true },
      { kind: 'jack', seat: 1, handEnd: true },
      { kind: 'sun', seat: 1, handEnd: true },
    ]);
    expect(dominoes.summary(completed!)).toMatchObject({ how: 'limit', winner: 1, last: { seat: 1, tile: '66', points: 30 } });
    // Kept going, a new hand is dealt and whoever got there leads it.
    dominoes.dealOn(state, R, seeded(4));
    expect(state).toMatchObject({ over: false, scores: [129, 145, 139], hand: { number: 2, leader: 1, acts: [] } });
  });

  it('a hand that ends as it does still pays for the tiles left, but only to whoever got there', () => {
    // Going out takes the pips too.
    const out = table([['55'], ['35', '02']]);
    expect(dominoes.move(out, 0, play('55'), ctx(R, 10))).toMatchObject({ gameOver: true, completed: { how: 'out', winner: 0, bonus: 10, scores: [20, 0] } });
    // Nobody can go on either, and the lighter hand would have overtaken: too late.
    const blocked = table([['55', '66'], ['01', '02']]);
    blocked.scores = [0, 5];
    expect(dominoes.move(blocked, 0, play('55'), ctx(R, 10))).toMatchObject({ gameOver: true, completed: { how: 'limit', winner: 0, scores: [10, 0] } });
    // Not at the limit yet: the blocked hand's pips take somebody there.
    const late = table([['55', '66'], ['01', '02']]);
    expect(dominoes.move(late, 0, play('55'), ctx(R, 12))).toMatchObject({ gameOver: true, completed: { how: 'blocked', winner: 1, bonus: 12, scores: [10, 12] } });
  });

  it('reaches it as a pair, on what both have made', () => {
    const pairs = rulesWith({ teams: true });
    const state = table([['55', '01'], ['45', '02'], ['04', '03'], ['11', '66']], [], pairs);
    dominoes.move(state, 0, play('55'), ctx(pairs, 20));
    dominoes.move(state, 1, against(state, '45', '55', pairs), ctx(pairs, 20));
    // 10 from the double five, and the 04 leaves 10 again: 20 for the pair.
    expect(dominoes.move(state, 2, against(state, '04', '45', pairs), ctx(pairs, 20))).toMatchObject({
      gameOver: true,
      completed: { how: 'limit', winner: 2, played: [10, 0, 10, 0], scores: [20, 0, 20, 0] },
    });
  });

  it('ends at the next move if the host brings the limit below a total', () => {
    const state = table([['55', '01'], ['12', '02'], ['56', '03']]);
    state.scores = [0, 30, 0];
    dominoes.move(state, 0, play('55'), ctx(R, 100));
    // Not a tile scoring, just a pass, and the one who's past it isn't the one who made it.
    state.scores = [40, 0, 0];
    expect(dominoes.move(state, 1, { type: 'pass' }, ctx(R, 50))).toMatchObject({
      gameOver: true,
      completed: { how: 'limit', winner: 0, bonus: 0, scores: [10, 0, 0] },
      events: [{ kind: 'sun', seat: 0, handEnd: true }],
    });
  });

  it('ends after the hand when the host asks', () => {
    const last = table([['55'], ['35', '02']]);
    last.endAfterHand = true;
    expect(dominoes.move(last, 0, play('55'), ctx())).toMatchObject({ gameOver: true, completed: { winner: 0 } });
    expect(last).toMatchObject({ over: true, hand: null, scores: [20, 0], handsPlayed: 1 });

    // Keep playing: totals and numbers carry on, and the last winner leads.
    dominoes.dealOn(last, R, seeded(4));
    expect(last).toMatchObject({ over: false, scores: [20, 0], hand: { number: 2, leader: 0, turn: 0 } });
    expect(last.endAfterHand).toBeUndefined();
    expect(dominoes.pace(last)).toBe('dealt');
    expect(() => dominoes.dealOn(last, R, seeded(4))).toThrow(RuleError);
  });

  it('knows whose turn it is and whether anything has happened', () => {
    const state = table([['55', '01'], ['35', '02']], ['04']);
    const now = () => [dominoes.seatsToAct(state), dominoes.turnKey(state), dominoes.started(state), dominoes.pace(state)];
    expect(now()).toEqual([[0], '1:0', false, 'move']);
    dominoes.move(state, 0, play('55'), ctx());
    expect(now()).toEqual([[1], '1:1', true, 'move']);
    expect(dominoes.reveal(state)).toEqual([['01'], ['35', '02']]);
  });
});

/** Every tile written anywhere in a value, as a string or a key. */
function tilesIn(value: unknown): Tile[] {
  if (typeof value === 'string') return value.match(/(?<!\d)[0-6]{2}(?!\d)/g) ?? [];
  if (typeof value !== 'object' || value === null) return [];
  return Object.entries(value).flatMap(([key, v]) => [...(Array.isArray(value) ? [] : tilesIn(key)), ...tilesIn(v)]);
}

const cat = (state: DominoState, rules: DominoRules, rng: Rng) =>
  dominoes.forced(state, rules) ?? dominoes.botMove(dominoes.board(state, state.hand!.turn, rules)!, rules, rng);

const TABLES = [[2, false], [3, false], [4, false], [4, true], [5, false]] as const;
const SPINNERS = ['first', 'every', 'none'] as const;

describe('hidden tiles', () => {
  it.each(TABLES)('never reach a board, by name or by any difference they make (%i players, teams %s)', (numPlayers, teams) => {
    let draws = 0;
    for (const spinner of SPINNERS) {
      for (const draw of [true, false]) {
        // Drawing needs tiles left over at every table, so five each. Otherwise the usual deal.
        const rules = rulesWith({ spinner, teams, draw, tiles: draw ? 5 : 'auto' });
        const rng = seeded(numPlayers * 31 + 7);
        const shuffling = seeded(99);
        const state = dominoes.newGame(numPlayers, rules, rng);
        for (let i = 0; i < 60; i++) {
          const hand = state.hand!;
          const onTable = new Set(hand.line.map((p) => p.tile));
          for (const seat of [null, ...hand.hands.keys()]) {
            const board = copy(dominoes.board(state, seat, rules)!);
            const mine = seat === null ? [] : hand.hands[seat];
            const shown = tilesIn(board);
            must(shown.every((t) => onTable.has(t) || mine.includes(t)), 'a hidden tile was shown');
            must(mine.every((t) => shown.includes(t)), 'the search missed a tile it should have found');
            must(board.recent.every((act) => act.type === 'play' || !tilesIn(act).length), 'a draw or a pass named a tile');
            must(board.recent.length <= numPlayers, 'more than a round of the table');
            must(seat === hand.turn || (!board.legal.length && !board.stuck), 'told what it can play out of turn');
            if (board.drew.length) draws += 1;

            // Deal everything this seat can't see again: its board must not change at all.
            const other = copy(state);
            const unseen = other.hand!.hands.flatMap((h, s) => (s === seat ? [] : h));
            const hidden = shuffle([...unseen, ...other.hand!.boneyard], shuffling);
            const redeal = (tiles: Tile[]) => tiles.map(() => hidden.pop()!);
            other.hand!.hands = other.hand!.hands.map((h, s) => (s === seat ? h : redeal(h)));
            other.hand!.boneyard = redeal(other.hand!.boneyard);
            must(JSON.stringify(dominoes.board(other, seat, rules)) === JSON.stringify(board), 'a hidden tile made a difference');
          }
          dominoes.move(state, hand.turn, cat(state, rules, rng), { rules, scoreLimit: null, rng });
        }
      }
    }
    expect(draws).toBeGreaterThan(0);
  });

  it('gives a seat that isn’t at the table a watcher’s board', () => {
    const state = table([['55', '01'], ['35', '02']], ['04']);
    const watching = dominoes.board(state, null, R);
    expect(watching).toMatchObject({ seat: null, myHand: [], legal: [], stuck: null, counts: [2, 2], boneyard: 1 });
    for (const odd of [-1, 2, 9, NaN, 0.5]) expect(dominoes.board(state, odd, R)).toEqual(watching);
  });

  it('hands out copies, so nothing done to a board touches the game', () => {
    const state = table([['55', '01'], ['35', '02']], ['04']);
    dominoes.move(state, 0, play('55'), ctx());
    const before = JSON.stringify(state);
    const board = dominoes.board(state, 1, R)!;
    board.myHand.pop();
    board.line[0].tile = '66';
    board.points[0] = board.counts[0] = 99;
    Object.assign(board.recent[0], { seat: 9 });
    dominoes.reveal(state)[0].pop();
    dominoes.totals(state)[0] = 99;
    expect(JSON.stringify(state)).toBe(before);
  });
});

describe('the bot', () => {
  const boardOf = (hands: Tile[][], moves: DominoMove[], rules = R): DominoBoard => {
    const state = table(hands, ['04'], rules);
    for (const move of moves) dominoes.move(state, state.hand!.turn, move, ctx(rules));
    return dominoes.board(state, state.hand!.turn, rules)!;
  };

  it('plays what scores most', () => {
    expect(dominoes.botMove(boardOf([['01', '55', '34'], ['35', '02']], []), R, seeded(1))).toEqual(play('55'));
    // 66 on 36 makes 15, which pays 30. 33 makes 12.
    expect(dominoes.botMove(boardOf([['36', '01'], ['33', '66', '02']], [play('36')]), R, seeded(1))).toEqual(play('66', 0, 1));
  });

  it('sheds the heavier tile when neither scores', () => {
    const none = rulesWith({ scoring: 'none' });
    expect(dominoes.botMove(boardOf([['01', '06'], ['12', '66', '05']], [play('06')], none), none, seeded(1))).toMatchObject({ tile: '66' });
  });

  it('says what it must when stuck, and won’t play out of turn', () => {
    const state = table([['55', '01'], ['12', '02']], ['33', '35'], DRAW);
    dominoes.move(state, 0, play('55'), ctx(DRAW));
    expect(dominoes.botMove(dominoes.board(state, 1, DRAW)!, DRAW, seeded(1))).toEqual({ type: 'draw' });
    expect(() => dominoes.botMove(dominoes.board(state, 0, DRAW)!, DRAW, seeded(1))).toThrow();
  });

  it('makes the same move for the same board and dice, always a legal one that scores most', () => {
    const rng = seeded(5);
    const state = dominoes.newGame(3, R, rng);
    for (let i = 0; i < 200; i++) {
      const board = dominoes.board(state, state.hand!.turn, R)!;
      const before = JSON.stringify(board);
      const move = dominoes.botMove(board, R, seeded(i));
      expect(JSON.stringify(board)).toBe(before);
      expect(dominoes.botMove(copy(board), R, seeded(i))).toEqual(move);
      if (move.type === 'play') {
        const places = board.legal.find((l) => l.tile === move.tile)!.places;
        expect(places.some((p) => p.on === move.on && p.exit === move.exit)).toBe(true);
        const most = Math.max(...board.legal.flatMap((l) => l.places.map((p) => scoreOf(state, play(l.tile, p.on, p.exit)))));
        expect(scoreOf(state, move)).toBe(most);
      }
      dominoes.move(state, state.hand!.turn, move, { rules: R, scoreLimit: null, rng });
    }
  });

  /** What a move would score, by making it on a copy. */
  function scoreOf(state: DominoState, move: DominoMove): number {
    const trial = copy(state);
    const { hand } = trial;
    dominoes.move(trial, hand!.turn, move, ctx());
    const act = hand!.acts.at(-1)!;
    return act.type === 'play' ? act.points : 0;
  }
});

describe('saving', () => {
  it('plays on the same after going through JSON at any point', () => {
    for (const [numPlayers, teams] of TABLES) {
      const rules = rulesWith({ teams });
      const [rngA, rngB] = [seeded(numPlayers + 40), seeded(numPlayers + 40)];
      const kept = dominoes.newGame(numPlayers, rules, rngA);
      let saved = copy(dominoes.newGame(numPlayers, rules, rngB));
      for (let i = 0; i < 400 && !kept.over; i++) {
        expect(copy(kept)).toEqual(kept);
        const a = dominoes.move(kept, kept.hand!.turn, cat(kept, rules, rngA), { rules, scoreLimit: 150, rng: rngA });
        const b = dominoes.move(saved, saved.hand!.turn, cat(saved, rules, rngB), { rules, scoreLimit: 150, rng: rngB });
        saved = copy(saved);
        expect(b).toEqual(a);
        expect(saved).toEqual(kept);
        expect(dominoes.totals(saved)).toEqual(dominoes.totals(kept));
      }
      expect(kept.over).toBe(true);
    }
  });
});

/**
 * The open ends kept up to date play by play, with no look at the engine's own sums: what each open end is
 * worth, how many long sides of each double are covered, and which of its ways out it has.
 */
class Ends {
  private worth = new Map<string, number>();
  private sides = new Map<number, number>();
  private spinners = new Set<number>();
  /** Doubles that go on only from their two tips. */
  private split = new Set<number>();
  private tips = new Set<string>();
  total = 0;

  constructor(private spinner: DominoRules['spinner']) {}

  private set(end: string, value: number) {
    this.total += value - (this.worth.get(end) ?? 0);
    this.worth.set(end, value);
  }

  add(hand: DominoHand) {
    const at = hand.line.length - 1;
    const { tile, on, exit } = hand.line[at];
    const [a, b] = [+tile[0], +tile[1]];
    let met = -1;
    if (at) {
      const parent = hand.line[on].tile;
      met = +parent[exit % 2];
      if (parent[0] !== parent[1]) {
        if (!this.worth.get(`${on}/${exit}`) && met) throw new Error('played on a used end');
        this.set(`${on}/${exit}`, 0);
      } else if (exit < 2) {
        if (this.split.has(on)) throw new Error('played on the side of a later double');
        const covered = this.sides.get(on)! + 1;
        if (covered > 2) throw new Error('played on a used side');
        this.sides.set(on, covered);
        if (covered === 2 && !this.spinners.has(on)) this.set(`${on}`, 0);
      } else {
        if (!this.spinners.has(on) && !this.split.has(on)) throw new Error('played on a tip that isn’t open');
        if (this.tips.has(`${on}/${exit}`)) throw new Error('played on a used tip');
        this.tips.add(`${on}/${exit}`);
        // One of its two halves is covered now.
        this.set(`${on}`, this.worth.get(`${on}`)! - met);
      }
      if (a !== met && b !== met) throw new Error('numbers don’t match');
    }
    if (a === b) {
      if (this.spinner === 'every' || (this.spinner === 'first' && !this.sides.size)) this.spinners.add(at);
      else if (this.spinner === 'first') this.split.add(at);
      this.sides.set(at, at ? 1 : 0);
      this.set(`${at}`, 2 * a);
    } else {
      if (a !== met) this.set(`${at}/0`, a);
      if (b !== met) this.set(`${at}/1`, b);
    }
  }
}

const BIT = new Map(SET.map((t, i) => [t, 1 << i]));

/** Every tile exactly once, between the hands, the boneyard and the table. */
function checkTiles(hand: DominoHand) {
  let seen = 0;
  let count = 0;
  const see = (tile: Tile) => {
    seen |= BIT.get(tile)!;
    count += 1;
  };
  for (const h of hand.hands) h.forEach(see);
  hand.boneyard.forEach(see);
  for (const p of hand.line) see(p.tile);
  must(count === 28 && seen === 2 ** 28 - 1, 'a tile was lost or doubled');
}

/** Whether anybody can still do anything, worked out from the numbers alone. */
function canGoOn(hand: DominoHand, rules: DominoRules): boolean {
  const numbers = openPlaces(hand.line, rules.spinner).map((p) => p.pip).join('');
  const goes = (t: Tile) => numbers.includes(t[0]) || numbers.includes(t[1]);
  return hand.hands.some((h) => h.some(goes)) || (rules.draw && hand.boneyard.some(goes));
}

/** The result, worked out again from what was left. */
function checkRecord(record: DominoRecord, rules: DominoRules) {
  const { left, played, winner, bonus, scores, how } = record;
  const pips = left.map((h) => h.reduce((sum, t) => sum + tilePips(t), 0));
  const acts = record.acts.filter((a): a is DominoAct & { type: 'play' } => a.type === 'play');
  must(acts.every((a) => a.points === payout(a.total, rules.scoring)), 'a play paid the wrong amount');
  const [end, { last }] = [record.acts.at(-1)!, dominoes.summary(record)];
  must(end.type === 'play' ? last?.tile === end.tile && last.on === end.on && last.exit === end.exit : !last, 'the wrong last tile, or place');
  must(played.every((p, s) => p === acts.reduce((sum, a) => sum + (a.seat === s ? a.points : 0), 0)), 'points don’t add up');
  must((how === 'out') === pips.some((_, s) => !left[s].length), 'how it ended is wrong');
  if (how === 'limit') must(end.type === 'play' && winner === end.seat && end.points > 0, 'whoever reached the limit didn’t');
  const mates = (s: number) => (rules.teams ? [s % 2, (s % 2) + 2] : [s]);
  const held = pips.map((_, s) => mates(s).reduce((sum, m) => sum + pips[m], 0));
  if (how === 'out') must(winner !== null && !left[winner].length, 'the wrong winner');
  else if (how === 'blocked') {
    const fewest = held.flatMap((h, s) => (h === Math.min(...held) ? [s] : []));
    const alone = fewest.every((s) => mates(fewest[0]).includes(s));
    if (!alone) must(winner === null, 'a tie has no winner');
    else must(winner !== null && fewest.includes(winner) && fewest.every((s) => pips[s] >= pips[winner]), 'the wrong winner');
  }
  const all = pips.reduce((a, b) => a + b, 0);
  must(bonus === (winner === null || how === 'limit' ? 0 : all - held[winner]), 'the wrong bonus');
  must(scores.every((score, s) => score === mates(s).reduce((sum, m) => sum + played[m] + (m === winner ? bonus : 0), 0)), 'the wrong scores');
}

const GAMES = 300;

describe.each(SPINNERS)('whole games, spinner: %s', (spinner) => {
  it.each(TABLES.flatMap(([n, teams]) => [true, false].map((draw) => ({ n, teams, draw }))))(
    `$n players, teams $teams, draw $draw`,
    ({ n, teams, draw }) => {
      const rules = rulesWith({ spinner, teams, draw });
      // Two doubles at the ends. Where a double can split the line there are far more ends, so it's all the pips there are.
      const most = { first: 168, every: 168, none: 22 }[spinner];
      let hands = 0;
      let blocked = 0;
      let short = 0;
      for (let game = 0; game < GAMES; game++) {
        const rng = seeded(game * 7919 + n * 13 + 1);
        const context = { rules, scoreLimit: 100, rng };
        const state = dominoes.newGame(n, rules, rng);
        let hand = state.hand!;
        let ends = new Ends(spinner);
        let moves = 0;
        while (!state.over) {
          // 28 plays at most, and never a full round of passes between two of them.
          must(++moves <= 28 * (n + 1), 'the hand goes on for ever');
          const seat = hand.turn;
          const board = dominoes.board(state, seat, rules)!;
          must(board.total === ends.total, 'the board adds the ends up wrong');
          const forced = dominoes.forced(state, rules);
          must((forced !== null) === !board.legal.length && (forced?.type ?? null) === board.stuck, 'forced and the board disagree');
          let move: DominoMove;
          // The cats play every other game. In between, any legal tile anywhere, for odder tables.
          if (forced) move = forced;
          else if (game % 2) move = dominoes.botMove(board, rules, rng);
          else {
            const { tile, places } = board.legal[rng(board.legal.length)];
            const place = places[rng(places.length)];
            move = { type: 'play', tile, on: place.on, exit: place.exit };
          }
          const { completed, gameOver, events } = dominoes.move(state, seat, move, context);
          checkTiles(hand);
          if (move.type === 'play') {
            ends.add(hand);
            const act = hand.acts.at(-1)!;
            must(act.type === 'play' && act.total === ends.total, 'the play adds the ends up wrong');
            const { on, exit } = hand.line.at(-1)!;
            must(act.type === 'play' && act.on === on && act.exit === exit, 'the play says it went somewhere else');
            must(ends.total <= most, 'the ends can’t add up to that much');
          }
          must(events.every((e) => e.handEnd === !!completed), 'events are for the wrong moment');
          const totals = dominoes.totals(state);
          const won = Math.max(...totals) >= 100;
          const done = won || hand.hands[seat].length === 0 || !canGoOn(hand, rules);
          must(done === !!completed, done ? 'the hand should have ended' : 'the hand ended too soon');
          if (!completed) continue;

          checkRecord(completed, rules);
          hands += 1;
          if (completed.how === 'blocked') blocked += 1;
          if (completed.how === 'limit') short += 1;
          // One tile, or one hand's leftovers, can only take one side past it.
          if (gameOver) must(totals.filter((t) => t >= 100).length === (teams ? 2 : 1), 'two winners');
          must(gameOver === state.over && gameOver === Math.max(...state.scores) >= 100, 'the game ended at the wrong time');
          if (!state.hand) continue;
          must(completed.winner === null || state.hand.leader === completed.winner, 'the wrong seat leads');
          hand = state.hand;
          ends = new Ends(spinner);
          moves = 0;
        }
      }
      // No ending is so rare that the checks above never ran.
      expect(blocked).toBeGreaterThan(0);
      expect(short).toBeGreaterThan(10);
      expect(hands - blocked - short).toBeGreaterThan(10);
    },
  );
});
