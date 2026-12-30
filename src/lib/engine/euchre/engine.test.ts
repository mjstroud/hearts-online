import { describe, expect, it } from 'vitest';
import { type Card, type Rng, type Suit, sortCards } from '../cards';
import { RuleError } from '../hand';
import type { MoveContext } from '../table';
import { euchreDeck, sittingOut } from './cards';
import { euchre } from './engine';
import type { EuchreBoard, EuchreHand, EuchreMove, EuchreRecord, EuchreRules, EuchreState } from './types';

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

const LOOSE: EuchreRules = { stickDealer: false };
const STICK: EuchreRules = { stickDealer: true };
const SEATS = [0, 1, 2, 3];
const cards = (list: string) => list.split(' ') as Card[];
const ctx = (rules = LOOSE, scoreLimit: number | null = 10, rng = seeded(7)): MoveContext<EuchreRules> => ({ rules, scoreLimit, rng });
const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value));

/** A game with known hands by seat, the dealer in seat 3 unless told otherwise. The kitty is whatever is left, after the turned-up card. */
function table(hands: string[], up: string, dealer = 3): EuchreState {
  const state = euchre.newGame(4, LOOSE, seeded(1));
  const dealt = hands.map((h) => sortCards(cards(h)));
  const used = [...dealt.flat(), up];
  expect(new Set(used).size).toBe(21);
  const kitty = [up as Card, ...euchreDeck().filter((c) => !used.includes(c))];
  Object.assign(state.hand!, { dealer, turn: (dealer + 1) % 4, dealt: copy(dealt), hands: dealt, kitty });
  return state;
}

/** Seat 0 has every spade that matters, seat 1 the hearts, seat 2 the diamonds, seat 3 the clubs. */
const SUITED = ['AS KS QS TS JC', 'AH KH QH TH 9H', 'AD KD QD TD 9D', 'AC KC QC TC 9C'];

/** Make moves in turn, whoever's turn it is. */
function run(state: EuchreState, moves: EuchreMove[], c = ctx()) {
  return moves.map((m) => euchre.move(state, state.hand!.turn, m, c));
}
const pass: EuchreMove = { type: 'pass' };
const order: EuchreMove = { type: 'order' };
const passes = (n: number) => Array.from({ length: n }, () => pass);

function boardOf(state: EuchreState, seat: number | null, rules = LOOSE): EuchreBoard {
  const board = euchre.board(state, seat, rules);
  if (!board) throw new Error('No board');
  return board;
}

/** Play the hand out, each seat putting down its first legal card. */
function playOut(state: EuchreState, c = ctx()): EuchreRecord {
  const number = state.hand!.number;
  for (let i = 0; i < 40; i++) {
    const seat = state.hand!.turn;
    const board = boardOf(state, seat, c.rules);
    const { completed } = euchre.move(state, seat, { type: board.phase === 'discard' ? 'discard' : 'play', card: board.legal[0] }, c);
    if (completed) {
      expect(completed.number).toBe(number);
      return completed;
    }
  }
  throw new Error('The hand never ended');
}

const refuses = (state: EuchreState, seat: number, move: unknown, message: RegExp, c = ctx()) => {
  const before = JSON.stringify(state);
  let error: unknown;
  try {
    euchre.move(state, seat, move, c);
  } catch (e) {
    error = e;
  }
  expect(error, JSON.stringify(move) ?? String(move)).toBeInstanceOf(RuleError);
  expect((error as Error).message).toMatch(message);
  expect(JSON.stringify(state)).toBe(before);
};

describe('the deal', () => {
  it('gives five cards each and turns one of the four left over', () => {
    const state = euchre.newGame(4, LOOSE, seeded(3));
    const h = state.hand!;
    expect(h.hands.map((x) => x.length)).toEqual([5, 5, 5, 5]);
    expect(h.kitty).toHaveLength(4);
    expect(new Set([...h.hands.flat(), ...h.kitty]).size).toBe(24);
    expect(h).toMatchObject({ number: 1, deal: 1, phase: 'order', turn: (h.dealer + 1) % 4 });
    expect(state.scores).toEqual([0, 0, 0, 0]);
    expect(euchre.seatsToAct(state)).toEqual([h.turn]);
  });

  it('picks the first dealer at random', () => {
    const seen = new Set(Array.from({ length: 60 }, (_, i) => euchre.newGame(4, LOOSE, seeded(i + 1)).hand!.dealer));
    expect([...seen].sort()).toEqual(SEATS);
  });

  it('needs four players', () => {
    for (const n of [0, 2, 3, 5]) expect(() => euchre.newGame(n, LOOSE, seeded(1))).toThrow(RuleError);
  });
});

describe('the first round of bidding', () => {
  it.each([0, 1, 2, 3])('lets seat %i order the card up, and the dealer picks it up', (seat) => {
    const state = table(SUITED, 'JS');
    run(state, [...passes(seat), order]);
    const h = state.hand!;
    expect(h).toMatchObject({ phase: 'discard', turn: 3, trump: 'S', maker: seat, alone: false });
    expect(h.hands[3]).toContain('JS');
    expect(h.bids).toHaveLength(seat + 1);
    expect(h.bids.at(-1)).toEqual({ seat, bid: 'order', round: 1 });

    const everyone = boardOf(state, null);
    expect(everyone).toMatchObject({ upCard: null, pickedUp: 'JS', turnedDown: null, handSizes: [5, 5, 5, 6], myHand: [], legal: [] });
    expect(boardOf(state, 3).legal).toHaveLength(6);
    expect(boardOf(state, 0).legal).toEqual([]);

    run(state, [{ type: 'discard', card: '9C' }]);
    expect(h).toMatchObject({ phase: 'playing', turn: 0, discard: '9C' });
    expect(h.hands[3]).toHaveLength(5);
    expect(boardOf(state, 0)).toMatchObject({ trickNumber: 1, handSizes: [5, 5, 5, 5], turn: 0 });
  });

  it('lets the dealer bury the card just picked up', () => {
    const state = table(SUITED, 'JS');
    run(state, [order, { type: 'discard', card: 'JS' }]);
    expect(state.hand!.hands[3]).toEqual(cards('9C TC QC KC AC'));
    // Everyone saw it picked up, and only that: where it went is the dealer's business.
    for (const seat of [...SEATS, null]) {
      const board = boardOf(state, seat);
      expect(board.pickedUp).toBe('JS');
      expect(JSON.stringify({ ...board, pickedUp: null })).not.toContain('JS');
    }
  });

  it('offers only ordering and passing', () => {
    const state = table(SUITED, 'JS');
    expect(boardOf(state, 0).bid).toEqual({ order: true, pass: true, suits: [] });
    expect(boardOf(state, 1).bid).toBeNull();
    expect(boardOf(state, null).bid).toBeNull();
  });
});

describe('the second round', () => {
  it.each([0, 1, 2, 3])('lets seat %i call another suit once the card is turned down', (seat) => {
    const state = table(SUITED, 'JS');
    run(state, passes(4));
    expect(state.hand!).toMatchObject({ phase: 'call', turn: 0 });
    run(state, passes(seat));
    const bid = { order: false, pass: true, suits: ['C', 'D', 'H'] };
    expect(boardOf(state, seat)).toMatchObject({ upCard: null, turnedDown: 'S', pickedUp: null, bid });
    run(state, [{ type: 'call', suit: 'C' }]);
    const h = state.hand!;
    expect(h).toMatchObject({ phase: 'playing', turn: 0, trump: 'C', maker: seat, discard: null });
    expect(h.bids.at(-1)).toEqual({ seat, bid: 'call', round: 2 });
    expect(h.hands.map((x) => x.length)).toEqual([5, 5, 5, 5]);
    // The suit turned down stays known.
    expect(boardOf(state, null)).toMatchObject({ turnedDown: 'S', pickedUp: null, upCard: null });
  });

  it('throws the hand in when everyone passes twice, and the next dealer deals it again', () => {
    const state = table(SUITED, 'JS');
    const results = run(state, passes(8));
    expect(results.at(-1)).toEqual({ completed: null, gameOver: false, events: [] });
    const h = state.hand!;
    expect(h).toMatchObject({ number: 1, deal: 2, dealer: 0, turn: 1, phase: 'order', bids: [], trump: null });
    expect(state).toMatchObject({ handsPlayed: 0, scores: [0, 0, 0, 0], lastHand: null, over: false });
    expect(boardOf(state, 0)).toMatchObject({ thrownIn: true, deal: 2, handNumber: 1 });
    expect(euchre.started(state)).toBe(false);
    expect(euchre.pace(state)).toBe('dealt');
    // And again.
    run(state, passes(8));
    expect(state.hand!).toMatchObject({ number: 1, deal: 3, dealer: 1 });
  });

  it('goes back to deal 1 on the next hand', () => {
    const state = table(SUITED, 'JS');
    run(state, [...passes(8), order]);
    playOut(state);
    expect(state.hand!).toMatchObject({ number: 2, deal: 1, dealer: 1 });
    expect(boardOf(state, 0).thrownIn).toBe(false);
  });

  it('makes the dealer choose when the dealer is stuck', () => {
    const state = table(SUITED, 'JS');
    const c = ctx(STICK);
    run(state, passes(7), c);
    expect(state.hand!.turn).toBe(3);
    expect(boardOf(state, 3, STICK).bid).toEqual({ order: false, pass: false, suits: ['C', 'D', 'H'] });
    refuses(state, 3, pass, /have to choose trump/, c);
    expect(euchre.forced(state, STICK)).toBeNull();
    const bot = euchre.botMove(boardOf(state, 3, STICK), STICK, seeded(5));
    expect(bot).toMatchObject({ type: 'call', suit: 'C' });
    run(state, [{ type: 'call', suit: 'D' }], c);
    expect(state.hand!).toMatchObject({ phase: 'playing', trump: 'D', maker: 3 });
  });

  it('only sticks the dealer, and only in the second round', () => {
    const state = table(SUITED, 'JS');
    for (let i = 0; i < 7; i++) {
      expect(boardOf(state, state.hand!.turn, STICK).bid!.pass).toBe(true);
      run(state, [pass], ctx(STICK));
    }
  });
});

describe('going alone', () => {
  it.each([
    // Maker, who sits out, and who leads with the dealer in seat 3.
    [0, 2, 0],
    [1, 3, 0],
    [2, 0, 1],
    [3, 1, 0],
  ])('ordered by seat %i: seat %i sits out and seat %i leads', (maker, out, leader) => {
    const state = table(SUITED, 'JS');
    const events = run(state, [...passes(maker), { type: 'order', alone: true }]).at(-1)!.events;
    expect(events).toEqual([{ kind: 'bold', seat: maker, handEnd: false }]);
    // The dealer picks up and puts down even when they're the one sitting out.
    expect(state.hand!).toMatchObject({ phase: 'discard', turn: 3, alone: true, maker });
    expect(state.hand!.hands[3]).toHaveLength(6);
    run(state, [{ type: 'discard', card: '9C' }]);
    expect(state.hand!.turn).toBe(leader);
    const sleeping = state.hand!.hands[out].slice();
    expect(boardOf(state, null).out).toBe(out);
    refuses(state, out, { type: 'play', card: sleeping[0] }, /alone/);

    const record = playOut(state);
    expect(record.tricks).toHaveLength(5);
    for (const t of record.tricks) {
      expect(t.plays).toHaveLength(3);
      expect(t.plays.map((p) => p.seat)).not.toContain(out);
    }
    expect(record.tricks[0].leader).toBe(leader);
    expect(record).toMatchObject({ alone: true, maker, ordered: true });
    expect(record.tricksWon[out]).toBe(0);
  });

  it.each([0, 1, 2, 3])('called by seat %i in the second round', (maker) => {
    const state = table(SUITED, 'JS');
    const events = run(state, [...passes(4 + maker), { type: 'call', suit: 'C', alone: true }]).at(-1)!.events;
    expect(events).toEqual([{ kind: 'bold', seat: maker, handEnd: false }]);
    expect(state.hand!).toMatchObject({ phase: 'playing', alone: true, turn: maker === 2 ? 1 : 0 });
    const record = playOut(state);
    expect(record.tricks.every((t) => t.plays.length === 3)).toBe(true);
    expect(record).toMatchObject({ ordered: false, discard: null });
  });

  it('skips the seat sitting out in the middle of a trick', () => {
    const state = table(SUITED, 'JS');
    run(state, [{ type: 'order', alone: true }, { type: 'discard', card: '9C' }]);
    const seats: number[] = [];
    for (let i = 0; i < 3; i++) {
      const seat = state.hand!.turn;
      seats.push(seat);
      run(state, [{ type: 'play', card: boardOf(state, seat).legal[0] }]);
    }
    expect(seats).toEqual([0, 1, 3]);
    // Still holding five cards, which nobody else may see.
    expect(boardOf(state, 0).handSizes).toEqual([4, 4, 5, 4]);
  });
});

describe('following suit at the table', () => {
  // Hearts are trump. Seat 1 has the left bower and no other heart; seat 2 has it covered both ways.
  const hands = ['AH KH 9S TS AC', 'JD AD KD QS KS', 'QH TH QD TD KC', 'JH 9H 9D 9C TC'];
  const ready = () => {
    const state = table(hands, 'AS');
    run(state, [...passes(4), { type: 'call', suit: 'H' }]);
    return state;
  };

  it('makes the left bower follow trump', () => {
    const state = ready();
    run(state, [{ type: 'play', card: 'KH' }]);
    expect(boardOf(state, 1).legal).toEqual(['JD']);
    refuses(state, 1, { type: 'play', card: 'AD' }, /J♦ counts as a trump/);
    refuses(state, 1, { type: 'play', card: 'KS' }, /J♦ counts as a trump/);
    run(state, [{ type: 'play', card: 'JD' }, { type: 'play', card: 'TH' }, { type: 'play', card: '9H' }]);
    expect(state.hand!.tricks[0].winner).toBe(1);
  });

  it('says why a diamond can’t follow when the left bower was led', () => {
    const state = ready();
    state.hand!.turn = 1;
    state.hand!.current!.leader = 1;
    run(state, [{ type: 'play', card: 'JD' }]);
    expect(boardOf(state, 2).legal).toEqual(['TH', 'QH']);
    refuses(state, 2, { type: 'play', card: 'QD' }, /J♦ counts as a trump/);
  });

  it('won’t let it follow diamonds', () => {
    const state = ready();
    state.hand!.turn = 3;
    state.hand!.current!.leader = 3;
    run(state, [{ type: 'play', card: '9D' }]);
    // Seat 0 has no diamond and may play anything.
    expect(boardOf(state, 0).legal).toHaveLength(5);
    run(state, [{ type: 'play', card: '9S' }]);
    expect(boardOf(state, 1).legal).toEqual(['KD', 'AD']);
    refuses(state, 1, { type: 'play', card: 'JD' }, /J♦ counts as a trump/);
    refuses(state, 1, { type: 'play', card: 'QS' }, /^You have to follow suit\.$/);
  });
});

describe('scoring', () => {
  /** A hand at its last trick, played out: the makers won `won` of the first four. */
  function scored(maker: number, alone: boolean, won: number, lastToMakers: boolean) {
    // Spades are trump. Whoever holds the right bower wins the last trick.
    const state = table(SUITED, 'JS');
    run(state, [...passes(4 + maker), { type: 'call', suit: 'C', alone }]);
    const h = state.hand!;
    const makers = maker % 2;
    const out = sittingOut(maker, alone);
    const seatOf = (side: number) => (side === out ? side + 2 : side);
    h.trump = 'S';
    const last = seatOf(lastToMakers ? makers : 1 - makers);
    const small = cards('9D 9H 9C TD');
    h.hands = SEATS.map((s) => (s === out ? h.hands[s] : [s === last ? 'JS' : small[s]]));
    h.tricks = Array.from({ length: 4 }, (_, i) => ({ leader: 0, plays: [], winner: seatOf(i < won ? makers : 1 - makers) }));
    h.current = { leader: last, plays: [], winner: null };
    h.turn = last;
    const c = ctx();
    let result = euchre.move(state, h.turn, euchre.forced(state, LOOSE)!, c);
    while (!result.completed) result = euchre.move(state, h.turn, euchre.forced(state, LOOSE)!, c);
    return { state, record: result.completed, events: result.events, last };
  }

  it.each([
    // Tricks of the first four, whether the makers win the last, alone, result, points to the makers.
    [2, true, false, 'made', 1],
    [3, true, false, 'made', 1],
    [4, false, false, 'made', 1],
    [4, true, false, 'march', 2],
    [2, true, true, 'made', 1],
    [3, true, true, 'made', 1],
    [4, true, true, 'alone', 4],
    [2, false, false, 'euchred', -2],
    [0, false, false, 'euchred', -2],
    [1, true, true, 'euchred', -2],
    [0, true, true, 'euchred', -2],
  ] as const)('%i of four and the last %s, alone %s: %s, %i', (won, lastToMakers, alone, result, points) => {
    for (const maker of SEATS) {
      const { state, record, events, last } = scored(maker, alone, won, lastToMakers);
      const side = points > 0 ? maker % 2 : 1 - (maker % 2);
      const scores = SEATS.map((s) => (s % 2 === side ? Math.abs(points) : 0));
      expect(record).toMatchObject({ result, points: Math.abs(points), scores, winners: [side, side + 2], maker, alone });
      expect(record.tricksWon.reduce((a, b) => a + b)).toBe(5);
      expect(state.scores).toEqual(scores);
      expect(euchre.totals(state)).toEqual(scores);
      const kind = { made: 'jack', march: 'sun', alone: 'sun', euchred: 'queen' }[result];
      expect(events).toEqual([
        { kind: 'trick', seat: last, handEnd: true },
        { kind, seat: maker, handEnd: true },
      ]);
    }
  });

  it('records the hand and deals the next one to the left', () => {
    const state = table(SUITED, 'JS');
    const before = copy(state.hand!);
    run(state, [pass, order, { type: 'discard', card: '9C' }]);
    const record = playOut(state);
    expect(state).toMatchObject({ handsPlayed: 1, lastHand: record, over: false });
    expect(record).toMatchObject({ number: 1, numPlayers: 4, dealer: 3, upCard: 'JS', ordered: true, trump: 'S', maker: 1, discard: '9C' });
    expect(record.dealt).toEqual(before.dealt);
    expect(record.kitty).toEqual(before.kitty);
    expect(state.hand!).toMatchObject({ number: 2, deal: 1, dealer: 0, turn: 1, bids: [] });
  });

  it('ends the game at the limit, when the host asked, and never without either', () => {
    const start = () => {
      const state = table(SUITED, 'JS');
      state.scores = [9, 8, 9, 8];
      run(state, [order, { type: 'discard', card: '9C' }]);
      return state;
    };
    const over = start();
    const done = playOut(over, ctx(LOOSE, 10));
    expect(done.points).toBeGreaterThan(0);
    expect(over).toMatchObject({ over: true, hand: null });
    expect(euchre.seatsToAct(over)).toEqual([]);
    expect(euchre.turnKey(over)).toBe('');
    expect(euchre.board(over, 0, LOOSE)).toBeNull();
    expect(euchre.reveal(over)).toEqual([]);
    expect(euchre.forced(over, LOOSE)).toBeNull();
    expect(euchre.started(over)).toBe(false);
    refuses(over, 0, pass, /game is over/);

    const endless = start();
    playOut(endless, ctx(LOOSE, null));
    expect(endless.over).toBe(false);

    const asked = start();
    asked.endAfterHand = true;
    playOut(asked, ctx(LOOSE, null));
    expect(asked.over).toBe(true);
  });

  it('can be dealt on', () => {
    const state = table(SUITED, 'JS');
    expect(() => euchre.dealOn(state, LOOSE, seeded(2))).toThrow(RuleError);
    state.endAfterHand = true;
    run(state, [order]);
    playOut(state);
    euchre.dealOn(state, LOOSE, seeded(2));
    expect(state).toMatchObject({ over: false, handsPlayed: 1, hand: { number: 2, deal: 1, dealer: 0, turn: 1 } });
    expect(state.endAfterHand).toBeUndefined();
    expect(euchre.pace(state)).toBe('dealt');
  });
});

describe('what the server makes of it', () => {
  it('gives the pauses', () => {
    const state = euchre.newGame(4, LOOSE, seeded(11));
    // Nothing came before the very first deal, so there's nothing to look at.
    expect(euchre.pace(state)).toBe('move');
    run(state, [pass]);
    expect(euchre.pace(state)).toBe('move');
    run(state, [order]);
    expect(euchre.pace(state)).toBe('closed');
    run(state, [{ type: 'discard', card: state.hand!.hands[state.hand!.dealer][0] }]);
    expect(euchre.pace(state)).toBe('move');
    for (let i = 0; i < 4; i++) {
      run(state, [{ type: 'play', card: boardOf(state, state.hand!.turn).legal[0] }]);
      expect(euchre.pace(state)).toBe(i === 3 ? 'closed' : 'move');
    }
    playOut(state);
    expect(euchre.pace(state)).toBe('dealt');

    const called = table(SUITED, 'JS');
    run(called, [...passes(4), { type: 'call', suit: 'H' }]);
    expect(euchre.pace(called)).toBe('closed');
  });

  it('changes the turn key with every move, and says when the hand has started', () => {
    const state = euchre.newGame(4, LOOSE, seeded(11));
    const rng = seeded(12);
    const seen = new Set<string>();
    expect(euchre.started(state)).toBe(false);
    for (let i = 0; i < 200 && !state.over; i++) {
      const key = euchre.turnKey(state);
      expect(seen.has(key)).toBe(false);
      seen.add(key);
      const seat = state.hand!.turn;
      const { completed } = euchre.move(state, seat, euchre.botMove(boardOf(state, seat), LOOSE, rng), ctx(LOOSE, 10, rng));
      if (!completed) expect(euchre.started(state)).toBe(state.hand!.bids.length > 0);
    }
  });

  it('plays only the last trick by itself', () => {
    const state = table(SUITED, 'JS');
    run(state, [{ type: 'order', alone: true }]);
    let forced = 0;
    for (let i = 0; i < 20 && !state.lastHand; i++) {
      const move = euchre.forced(state, LOOSE);
      const h = state.hand!;
      expect(move !== null).toBe(h.phase === 'playing' && h.tricks.length === 4);
      if (move) forced += 1;
      const board = boardOf(state, h.turn);
      euchre.move(state, h.turn, move ?? { type: h.phase === 'discard' ? 'discard' : 'play', card: board.legal[0] }, ctx());
    }
    // Three seats, though the one sitting out still holds five cards.
    expect(forced).toBe(3);
  });

  it('knows which cards are down already, for a tap that lands late', () => {
    const state = table(SUITED, 'JS');
    const down = (seat: number, card: unknown) => euchre.isDown(state, seat, { type: 'play', card });
    run(state, [order, { type: 'discard', card: '9C' }]);
    expect(down(0, 'AS')).toBe(false);
    run(state, [{ type: 'play', card: 'AS' }]);
    expect(down(0, 'AS')).toBe(true);
    // Somebody else's card, one still held, and the dealer's own buried card.
    expect([down(1, 'AS'), down(0, 'KS'), down(3, '9C')]).toEqual([false, false, false]);
    for (const junk of [undefined, null, 5, 'play', [], {}, { type: 'play' }, { type: 'discard', card: 'AS' }]) {
      expect(euchre.isDown(state, 0, junk)).toBe(false);
    }
    const last = playOut(state).tricks[4].plays[0];
    // The next hand has been dealt by then, so it's a late tap only if that card didn't come straight back.
    state.hand!.hands[last.seat] = [];
    expect(down(last.seat, last.card)).toBe(true);
    state.hand!.hands[last.seat] = [last.card];
    expect(down(last.seat, last.card)).toBe(false);
  });

  it('puts the pairs together, and reveals hands only to a playtest owner', () => {
    expect(euchre.teams(LOOSE, 4)).toEqual([
      [0, 2],
      [1, 3],
    ]);
    const state = table(SUITED, 'JS');
    expect(euchre.reveal(state).map((h) => h.slice().sort())).toEqual(SUITED.map((h) => h.split(' ').sort()));
  });

  it('keeps hands, kitty and discard out of the summary', () => {
    const state = table(SUITED, 'JS');
    run(state, [order, { type: 'discard', card: '9C' }]);
    const record = playOut(state);
    const summary = euchre.summary(record);
    expect(Object.keys(summary).sort()).toEqual(
      ['alone', 'dealer', 'finalTrick', 'maker', 'number', 'points', 'result', 'scores', 'trump', 'tricksWon', 'winners'].sort(),
    );
    expect(summary.finalTrick).toEqual(record.tricks[4]);
    expect(cardsIn(summary).sort()).toEqual(record.tricks[4].plays.map((p) => p.card).sort());
  });
});

describe('a dealer whose partner goes alone', () => {
  it('sits out, so the card they put down is picked for them', () => {
    const state = euchre.newGame(4, LOOSE, seeded(5));
    const { dealer } = state.hand!;
    const partner = (dealer + 2) % 4;
    euchre.move(state, (dealer + 1) % 4, { type: 'pass' }, ctx());
    euchre.move(state, partner, { type: 'order', alone: true }, ctx());
    expect(euchre.seatsToAct(state)).toEqual([dealer]);
    const move = euchre.forced(state, LOOSE)!;
    expect(move.type).toBe('discard');
    euchre.move(state, dealer, move, ctx());
    expect(state.hand!.phase).toBe('playing');
    expect(state.hand!.hands[dealer]).toHaveLength(5);
    // Any other dealer chooses for themselves.
    const usual = euchre.newGame(4, LOOSE, seeded(5));
    euchre.move(usual, (dealer + 1) % 4, { type: 'order', alone: true }, ctx());
    expect(euchre.forced(usual, LOOSE)).toBeNull();
  });
});

describe('house rules', () => {
  it('reads anything, falling back to the defaults', () => {
    expect(euchre.normalizeRules({ stickDealer: false })).toEqual(LOOSE);
    for (const odd of [null, undefined, 3, 'stickDealer', [], [true], {}, { stickDealer: 'yes' }, { stickDealer: 1 }, { stickDealer: null }]) {
      expect(euchre.normalizeRules(odd)).toEqual(STICK);
    }
    expect(euchre.normalizeRules(JSON.parse('{"__proto__":{"stickDealer":false}}'))).toEqual(STICK);
    expect(euchre.normalizeRules({ stickDealer: false, extra: 1 })).toEqual(LOOSE);
  });

  it('checks what was sent strictly', () => {
    for (const good of [{}, { stickDealer: true }, { stickDealer: false }]) expect(euchre.checkRules(good)).toBe(true);
    const bad = [null, undefined, 3, 'x', [], [1], { stickDealer: 'true' }, { stickDealer: 1 }, { stickDealer: null }, { stick: true }];
    for (const input of [...bad, { constructor: true }, JSON.parse('{"__proto__":true}')]) expect(euchre.checkRules(input)).toBe(false);
  });
});

describe('bad input', () => {
  const JUNK = [
    undefined,
    null,
    NaN,
    0,
    'pass',
    true,
    [],
    ['pass'],
    {},
    { type: null },
    { type: 3 },
    { type: 'constructor' },
    { type: '__proto__' },
    { type: 'toString' },
    { type: ['pass'] },
    { type: 'PASS' },
    JSON.parse('{"__proto__":{"type":"pass"}}'),
    Object.create({ type: 'pass' }),
  ];
  const CARDS = [undefined, null, NaN, 5, '', 'JS ', 'js', '1S', '2C', 'JX', '__proto__', 'constructor', ['JS'], { 0: 'J', 1: 'S', length: 2 }];

  it('is refused at every point of a hand, and changes nothing', () => {
    const state = table(SUITED, 'JS');
    const check = () => {
      const seat = state.hand!.turn;
      for (const move of JUNK) refuses(state, seat, move, /\S/);
      for (const type of ['play', 'discard']) for (const card of CARDS) refuses(state, seat, { type, card }, /\S/);
      for (const suit of [undefined, null, 1, 'X', 'spades', 'constructor', '__proto__', ['C'], 'S']) {
        refuses(state, seat, { type: 'call', suit }, /\S/);
      }
      for (const alone of [null, 0, 1, 'true', 'false', [], {}, NaN]) {
        refuses(state, seat, { type: 'order', alone }, /\S/);
        refuses(state, seat, { type: 'call', suit: 'C', alone }, /\S/);
      }
      for (const other of [-1, 4, 5, 1.5, NaN, Infinity, '0', null, undefined, '__proto__', ...SEATS.filter((s) => s !== seat)]) {
        refuses(state, other as number, pass, /turn/);
      }
    };
    check();
    run(state, passes(4));
    check();
    const ordered = table(SUITED, 'JS');
    run(ordered, [order]);
    Object.assign(state, ordered);
    check();
    run(state, [{ type: 'discard', card: '9C' }]);
    check();
  });

  it('is told what is wrong in plain words', () => {
    const state = table(SUITED, 'JS');
    refuses(state, 0, { type: 'call', suit: 'C' }, /turned up/);
    refuses(state, 0, { type: 'play', card: 'AS' }, /Trump hasn’t been chosen/);
    refuses(state, 0, { type: 'discard', card: 'AS' }, /Trump hasn’t been chosen/);
    refuses(state, 1, pass, /isn’t your turn/);
    run(state, passes(4));
    refuses(state, 0, order, /turned down/);
    refuses(state, 0, { type: 'call', suit: 'S' }, /Spades was turned down/);
    const ordered = table(SUITED, 'JS');
    run(ordered, [order]);
    refuses(ordered, 3, pass, /Put a card down/);
    refuses(ordered, 3, { type: 'play', card: '9C' }, /Put a card down/);
    refuses(ordered, 3, { type: 'discard', card: 'AS' }, /isn’t in your hand/);
    run(ordered, [{ type: 'discard', card: '9C' }]);
    refuses(ordered, 0, pass, /bidding is over/);
    refuses(ordered, 0, { type: 'discard', card: 'AS' }, /nothing to put down/);
    refuses(ordered, 0, { type: 'play', card: 'AH' }, /isn’t in your hand/);
  });

  it('ignores fields a move doesn’t have', () => {
    const state = table(SUITED, 'JS');
    euchre.move(state, 0, { type: 'pass', seat: 3, alone: 'x', card: 'AS' }, ctx());
    expect(state.hand!.bids).toEqual([{ seat: 0, bid: 'pass', round: 1 }]);
  });
});

/** Every string anywhere in a value that is, or contains, a card. */
function cardsIn(value: unknown): string[] {
  return JSON.stringify(value).match(/[2-9TJQKA][CDSH](?![A-Za-z])/g) ?? [];
}

/** A player with no sense at all, to reach the odd corners of the rules. */
function anyMove(b: EuchreBoard, rng: Rng): EuchreMove {
  const pick = <T>(list: readonly T[]) => list[rng(list.length)];
  if (b.phase === 'playing') return { type: 'play', card: pick(b.legal) };
  if (b.phase === 'discard') return { type: 'discard', card: pick(b.legal) };
  if (b.bid!.pass && rng(4)) return pass;
  const alone = rng(3) === 0;
  return b.bid!.order ? { type: 'order', alone } : { type: 'call', suit: pick<Suit>(b.bid!.suits), alone };
}

describe('hidden cards', () => {
  it('stay hidden from every seat at every step', () => {
    let alone = 0;
    let discards = 0;
    let largest = 0;
    for (let game = 0; game < 40; game++) {
      const rng = seeded(game * 31 + 5);
      const rules = game % 2 ? STICK : LOOSE;
      const state = euchre.newGame(4, rules, rng);
      for (let step = 0; step < 3000 && !state.over; step++) {
        const h = state.hand!;
        const seen = [...h.tricks.flatMap((t) => t.plays), ...(h.current?.plays ?? [])].map((p) => p.card as string);
        const turnedUp = h.phase === 'order' || h.bids.some((b) => b.bid === 'order') ? [h.kitty[0] as string] : [];
        for (const seat of [...SEATS, null]) {
          const board = boardOf(state, seat, rules);
          const mine: string[] = seat === null ? [] : h.hands[seat];
          const allowed = new Set([...seen, ...turnedUp, ...mine]);
          const leaked = cardsIn(board).filter((c) => !allowed.has(c));
          if (leaked.length) throw new Error(`Seat ${seat} can see ${leaked} in ${JSON.stringify(board)}`);
          if (seat !== h.turn && (board.legal.length || board.bid)) throw new Error('Somebody else’s choices are showing');
          largest = Math.max(largest, JSON.stringify(board).length);
        }
        if (h.alone && h.phase === 'playing') alone += 1;
        if (h.phase === 'discard') discards += 1;
        const board = boardOf(state, h.turn, rules);
        euchre.move(state, h.turn, game % 3 ? euchre.botMove(board, rules, rng) : anyMove(board, rng), ctx(rules, 10, rng));
      }
      expect(state.over).toBe(true);
    }
    expect(alone).toBeGreaterThan(100);
    expect(discards).toBeGreaterThan(100);
    expect(largest).toBeLessThan(1500);
  });

  it('can’t change what anyone else sees: two deals that look the same from a seat give it the same board', () => {
    for (let i = 0; i < 200; i++) {
      const rng = seeded(i + 900);
      const state = euchre.newGame(4, LOOSE, rng);
      // Far enough to land anywhere in the first hands, but never past the end of a game.
      const steps = rng(60);
      for (let s = 0; s < steps; s++) {
        const turn = state.hand!.turn;
        euchre.move(state, turn, euchre.botMove(boardOf(state, turn), LOOSE, rng), ctx(LOOSE, 10, rng));
      }
      const seat = rng(4);
      const h = state.hand!;
      // Shuffle everything this seat can't see: the other hands, the three face-down cards and the one the dealer buried.
      const swapped = copy(state);
      const other = swapped.hand!;
      const slots: [Card[], number][] = [];
      other.hands.forEach((hand, s) => s !== seat && hand.forEach((_, k) => slots.push([hand, k])));
      other.kitty.forEach((_, k) => k && slots.push([other.kitty, k]));
      for (let k = slots.length - 1; k > 0; k--) {
        const [a, x] = slots[k];
        const [b, y] = slots[rng(k + 1)];
        [a[x], b[y]] = [b[y], a[x]];
      }
      if (other.discard) other.discard = other.kitty[1];
      expect(boardOf(swapped, seat)).toEqual(boardOf(state, seat));
      expect(boardOf(swapped, null)).toEqual(boardOf(state, null));
      expect(h.number).toBe(other.number);
    }
  });

  it('gives the cats nothing else to go on, and the same dice give the same move', () => {
    const state = euchre.newGame(4, LOOSE, seeded(21));
    const rng = seeded(22);
    for (let i = 0; i < 150 && !state.over; i++) {
      const board = boardOf(state, state.hand!.turn);
      const frozen = JSON.stringify(board);
      const move = euchre.botMove(copy(board), LOOSE, seeded(i + 1));
      expect(euchre.botMove(board, LOOSE, seeded(i + 1))).toEqual(move);
      expect(JSON.stringify(board)).toBe(frozen);
      euchre.move(state, state.hand!.turn, move, ctx(LOOSE, 10, rng));
    }
  });

  it('shows somebody without a seat, or with a made-up one, no hand at all', () => {
    const state = table(SUITED, 'JS');
    for (const odd of [null, -1, 4, 0.5, NaN, '0', '__proto__']) {
      expect(boardOf(state, odd as number | null)).toMatchObject({ seat: null, myHand: [], legal: [], bid: null });
    }
  });

  it('leaves a board as it was when the hand moves on', () => {
    const state = table(SUITED, 'JS');
    run(state, [order, { type: 'discard', card: '9C' }, { type: 'play', card: 'AS' }]);
    const board = boardOf(state, 1);
    const before = JSON.stringify(board);
    playOut(state);
    expect(JSON.stringify(board)).toBe(before);
  });
});

describe('saving', () => {
  it('plays on the same after a round trip through JSON at any point', () => {
    for (let game = 0; game < 12; game++) {
      const rules = game % 2 ? STICK : LOOSE;
      const kept = euchre.newGame(4, rules, seeded(game + 50));
      let saved = copy(kept);
      const a = seeded(game + 70);
      const b = seeded(game + 70);
      for (let i = 0; i < 1000 && !kept.over; i++) {
        const seat = kept.hand!.turn;
        const one = euchre.move(kept, seat, euchre.botMove(boardOf(kept, seat, rules), rules, a), ctx(rules, 5, a));
        const two = euchre.move(saved, seat, euchre.botMove(boardOf(saved, seat, rules), rules, b), ctx(rules, 5, b));
        expect(two).toEqual(one);
        saved = copy(saved);
        expect(saved).toEqual(kept);
      }
      expect(kept.over).toBe(true);
    }
  });
});

describe('the cats', () => {
  const discardFrom = (hand: string, trump: Suit) => {
    const state = table(['9S TS QS KS AS', 'AC KC QC TC 9C', 'AD KD QD TD JS', '9H TH QH KH AH'], 'JH');
    run(state, [order]);
    const board = { ...boardOf(state, 3), myHand: cards(hand), legal: cards(hand), trump };
    return (euchre.botMove(board, LOOSE, seeded(1)) as { card: Card }).card;
  };

  it('bury a lone small card to make a void, and never a trump they could keep', () => {
    expect(discardFrom('JH AH KH 9C TS QS', 'H')).toBe('9C');
    expect(discardFrom('9H TH AC KC AS QD', 'H')).toBe('QD');
    expect(discardFrom('JH JD AH KH QH AS', 'H')).toBe('AS');
    expect(discardFrom('9H TH JD AH KH QH', 'H')).toBe('9H');
  });

  it('go alone on a hand that can’t fail, and pass on a poor one', () => {
    const state = table(['JS JC AS KS AH', 'KH QH TH 9H 9D', 'AD KD QD TD 9C', 'AC KC QC TC 9S'], 'QS');
    expect(euchre.botMove(boardOf(state, 0), LOOSE, seeded(1))).toEqual({ type: 'order', alone: true });
    run(state, [pass]);
    for (let seed = 1; seed < 30; seed++) expect(euchre.botMove(boardOf(state, 1), LOOSE, seeded(seed))).toEqual(pass);
  });

  it('order into a partner’s hand more readily than into an opponent’s', () => {
    // The same two hands, with the dealer moved around: seat 1 is the dealer's partner, or sits after them.
    const hands = ['9C TC QH TH 9H', 'KS QS TS AD 9D', 'AC KC QC KD QD', 'AH KH JH JD TD'];
    const bids = (dealer: number) => {
      const board = { ...boardOf(table(hands, 'AS', dealer), 1), turn: 1, bid: { order: true, pass: true, suits: [] } };
      return euchre.botMove(board, LOOSE, seeded(1));
    };
    expect(bids(3)).toMatchObject({ type: 'order' });
    expect(bids(0)).toEqual(pass);
    expect(bids(2)).toEqual(pass);
  });

  it('leave a trick their partner is winning alone, and trump an opponent’s as cheaply as they can', () => {
    // Hearts are trump. Seat 0 leads the ace of spades and seat 2 has no spade.
    const state = table(['AS KS QC TC AH', 'QS TS 9C KC KD', 'QH 9H 9D TD AC', '9S JS JC AD QD'], 'JD');
    run(state, [...passes(4), { type: 'call', suit: 'H' }, { type: 'play', card: 'AS' }, { type: 'play', card: 'TS' }]);
    expect(euchre.botMove(boardOf(state, 2), LOOSE, seeded(1))).toEqual({ type: 'play', card: '9D' });
    const against = table(['TS KS QC TC AH', 'QS AS 9C KC KD', 'QH 9H 9D TD AC', '9S JS JC AD QD'], 'JD');
    run(against, [...passes(4), { type: 'call', suit: 'H' }, { type: 'play', card: 'TS' }, { type: 'play', card: 'AS' }]);
    expect(euchre.botMove(boardOf(against, 2), LOOSE, seeded(1))).toEqual({ type: 'play', card: '9H' });
  });

  it('lead trump as the maker and an ace as a defender', () => {
    const hands = ['JH AH 9H AS 9C', 'AC KC QC TC 9S', 'AD KD QD TD 9D', 'KH QH TH KS QS'];
    const maker = table(hands, 'JS');
    run(maker, [...passes(4), { type: 'call', suit: 'H' }]);
    expect(euchre.botMove(boardOf(maker, 0), LOOSE, seeded(1))).toEqual({ type: 'play', card: 'JH' });
    const defender = table(hands, 'JS');
    run(defender, [...passes(5), { type: 'call', suit: 'H' }]);
    expect(euchre.botMove(boardOf(defender, 0), LOOSE, seeded(1))).toEqual({ type: 'play', card: 'AS' });
  });

  it('beat a pair that plays at random nearly every time', () => {
    let won = 0;
    for (let game = 0; game < 200; game++) {
      const rng = seeded(game + 3000);
      const cats = game % 2;
      const state = euchre.newGame(4, LOOSE, rng);
      for (let i = 0; i < 5000 && !state.over; i++) {
        const seat = state.hand!.turn;
        const board = boardOf(state, seat);
        euchre.move(state, seat, seat % 2 === cats ? euchre.botMove(board, LOOSE, rng) : anyMove(board, rng), ctx(LOOSE, 10, rng));
      }
      expect(state.over).toBe(true);
      if (state.scores[cats] > state.scores[1 - cats]) won += 1;
    }
    expect(won).toBeGreaterThanOrEqual(190);
  });
});

describe('thousands of games', () => {
  const bit = new Map(euchreDeck().map((c, i) => [c, 1 << i]));
  /** Each of the 24 cards is in exactly one place: a hand, the kitty, the discard or a trick. */
  function accounted(h: EuchreHand): boolean {
    let found = 0;
    let count = 0;
    const add = (card: Card) => {
      count += 1;
      found |= bit.get(card) ?? 0;
    };
    for (const hand of h.hands) hand.forEach(add);
    // Once it's picked up, the turned-up card is the dealer's.
    for (let i = h.bids.at(-1)?.bid === 'order' ? 1 : 0; i < h.kitty.length; i++) add(h.kitty[i]);
    if (h.discard) add(h.discard);
    for (const t of h.tricks) for (const p of t.plays) add(p.card);
    if (h.current) for (const p of h.current.plays) add(p.card);
    return count === 24 && found === (1 << 24) - 1;
  }

  it.each([
    ['throwing hands in', LOOSE, 424242],
    ['sticking the dealer', STICK, 777],
  ])('%s', { timeout: 60_000 }, (_name, rules, seed) => {
    const GAMES = 2000;
    const rng = seeded(seed);
    const n = { hands: 0, euchred: 0, march: 0, alone: 0, swept: 0, thrown: 0, wins: 0 };
    for (let game = 0; game < GAMES; game++) {
      // Mostly short games, for time; one in twenty goes the full distance.
      const c = ctx(rules, game % 20 ? 5 : 10, rng);
      const state = euchre.newGame(4, rules, rng);
      let steps = 0;
      while (!state.over) {
        // A hand is at most 8 bids, a discard and 20 cards, and a game to 10 can't take 20 scored hands.
        if (++steps > 5000) throw new Error('A game never ended');
        const h = state.hand!;
        if (!accounted(h)) throw new Error(`Cards went missing: ${JSON.stringify(h)}`);
        const move = euchre.forced(state, rules) ?? euchre.botMove(boardOf(state, h.turn, rules), rules, rng);
        const { completed: r, gameOver } = euchre.move(state, h.turn, move, c);
        if (r) {
          n.hands += 1;
          if (r.result === 'euchred') n.euchred += 1;
          if (r.result === 'march') n.march += 1;
          if (r.alone) n.alone += 1;
          if (r.result === 'alone') n.swept += 1;
          if (gameOver !== Math.max(...state.scores) >= c.scoreLimit!) throw new Error('The game ended at the wrong time');
          if (r.scores[0] !== r.scores[2] || r.scores[1] !== r.scores[3]) throw new Error('Partners got different points');
        } else if (state.hand !== h) {
          n.thrown += 1;
          if (rules.stickDealer) throw new Error('A hand was thrown in with the dealer stuck');
        }
      }
      if (state.scores[0] > state.scores[1]) n.wins += 1;
    }
    const share = (x: number) => x / n.hands;
    expect(share(n.hands - n.euchred)).toBeGreaterThan(0.72);
    expect(share(n.hands - n.euchred)).toBeLessThan(0.88);
    expect(share(n.march)).toBeGreaterThan(0.08);
    expect(share(n.march)).toBeLessThan(0.25);
    expect(share(n.alone)).toBeGreaterThan(0.03);
    expect(share(n.alone)).toBeLessThan(0.12);
    expect(n.swept / n.alone).toBeGreaterThan(0.35);
    expect(n.wins / GAMES).toBeGreaterThan(0.45);
    expect(n.wins / GAMES).toBeLessThan(0.55);
  });
});
