import { describe, expect, it } from 'vitest';
import { chooseBotPass, chooseBotPlay } from './engine/bot';
import { type Card, type Rng, rankValue } from './engine/cards';
import { type DealSpec, dealHand, legalPlays, playCard, submitPass } from './engine/hand';
import { type PresetId, presetSpec } from './engine/presets';
import { DEFAULT_SETTINGS, type GameSettings } from './engine/rules';
import { scoreHand } from './engine/scoring';
import { type HandSummary, summarizeHand } from './engine/view';
import { ADJUSTMENT, type ReceiptLine, orderUp, receiptLines } from './restaurant';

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

const sum = (lines: ReceiptLine[]) => lines.reduce((t, l) => t + l.amount, 0);

/**
 * Deal and play a whole hand. Everyone passes like a bot and plays like a bot or at random; with a
 * preset, its chosen seat always plays its highest card (how the Moon and Sun setups shoot).
 */
function playHand(players: number, settings: GameSettings, seed: number, preset?: PresetId): HandSummary {
  const rng = seeded(seed);
  const shooter = preset ? seed % players : -1;
  const spec: DealSpec | undefined = preset ? presetSpec(preset, players, shooter) : undefined;
  const h = dealHand(1 + (seed % 5), players, rng, preset ? { spec, passOffset: 0 } : {});
  if (h.phase === 'passing') for (let s = 0; s < players; s++) submitPass(h, s, chooseBotPass(h.hands[s]));
  while (h.phase === 'playing') {
    const seat = h.turn!;
    const legal = legalPlays(h, seat, settings);
    let card: Card;
    if (seat === shooter) card = legal.reduce((a, b) => (rankValue(b) > rankValue(a) ? b : a));
    else card = rng(3) ? chooseBotPlay(h, seat, settings) : legal[rng(legal.length)];
    playCard(h, seat, card, settings);
  }
  return summarizeHand(scoreHand(h, settings));
}

/** Everything a check must be, for every seat of a hand. */
function expectChecksAddUp(s: HandSummary) {
  for (let seat = 0; seat < s.scores.length; seat++) {
    const { lines, total } = receiptLines(s, seat);
    expect(sum(lines)).toBe(s.scores[seat]);
    expect(total).toBe(s.scores[seat]);
    // The engine's own maths, itemised: the safety net never has to step in.
    expect(lines.map((l) => l.label)).not.toContain(ADJUSTMENT);
    // Nothing on the check for nothing, unless the whole check is nothing.
    if (lines.length > 1 || lines[0].amount !== 0) expect(lines.every((l) => l.amount !== 0)).toBe(true);
    else expect(lines).toEqual([{ label: 'No points taken', amount: 0 }]);
    // The side order is the crib, and only its winner gets one.
    const side = lines.filter((l) => l.side);
    if (seat !== s.cribWinner) expect(side).toEqual([]);
    else expect(sum(side)).toBe(s.cribPoints);
  }
}

describe('receiptLines', () => {
  const variants: [string, Partial<GameSettings>][] = [
    ['house rules', {}],
    ['no J♦ rule', { jackOfDiamonds: false }],
    ['no Sun rule', { shootTheSun: false }],
    ['no Moon or Sun', { shootTheMoon: false, shootTheSun: false }],
  ];

  for (const players of [4, 5]) {
    for (const [label, change] of variants) {
      const settings = { ...DEFAULT_SETTINGS, ...change };

      it(`adds up for every seat of hundreds of played hands (${players} players, ${label})`, () => {
        const seen = { cribPoints: 0, cribJack: 0, jack: 0, moon: 0, sun: 0 };
        const tally = (s: HandSummary) => {
          if (s.cribPoints) seen.cribPoints++;
          if (s.crib.includes('JD')) seen.cribJack++;
          if (s.jackScored) seen.jack++;
          if (s.moon !== null) seen.moon++;
          if (s.sun !== null) seen.sun++;
        };
        for (let seed = 1; seed <= 200; seed++) {
          const s = playHand(players, settings, seed);
          tally(s);
          expectChecksAddUp(s);
        }
        // The Moon and Sun setups, with the rest of the table playing it out every which way.
        for (const preset of ['moon', 'sun', 'queen-crib', 'jack-crib'] as const) {
          for (let seed = 1; seed <= 25; seed++) {
            const s = playHand(players, settings, seed * 31, preset);
            tally(s);
            expectChecksAddUp(s);
          }
        }
        // The hands covered what the check has to explain.
        expect(seen.cribPoints).toBeGreaterThan(0);
        expect(seen.cribJack).toBeGreaterThan(0);
        expect(seen.jack > 0).toBe(settings.jackOfDiamonds);
        expect(seen.moon > 0).toBe(settings.shootTheMoon);
        expect(seen.sun > 0).toBe(settings.shootTheSun);
      });
    }
  }

  /** A four-player summary: seat 0 won the crib (a clean one) unless the case says otherwise. */
  const summary = (p: Partial<HandSummary>): HandSummary => ({
    number: 3,
    passOffset: 2,
    passLabel: 'Across',
    scores: [0, 0, 0, 0],
    penalty: [0, 0, 0, 0],
    hearts: [0, 0, 0, 0],
    tricksWon: [3, 3, 3, 3],
    queen: 1,
    jack: 2,
    jackScored: true,
    crib: ['3D', '4D', '5C', '6C'],
    cribWinner: 0,
    cribPoints: 0,
    moon: null,
    sun: null,
    finalTrick: null,
    autoFrom: null,
    ...p,
  });

  it('says so when nothing was taken', () => {
    const s = summary({ hearts: [0, 5, 8, 0], penalty: [0, 18, 8, 0], scores: [0, 18, -2, 0] });
    expect(receiptLines(s, 0)).toEqual({ lines: [{ label: 'No points taken', amount: 0 }], total: 0 });
    expect(receiptLines(s, 3).lines).toEqual([{ label: 'No points taken', amount: 0 }]);
    expect(receiptLines(s, 1).lines).toEqual([
      { label: 'Hearts ×5', amount: 5 },
      { label: 'Q♠', amount: 13 },
    ]);
    expect(receiptLines(s, 2).lines).toEqual([
      { label: 'Hearts ×8', amount: 8 },
      { label: 'J♦', amount: -10 },
    ]);
    expectChecksAddUp(s);
  });

  it('puts a crib with the Q♠ and hearts on a side order, counted once', () => {
    const s = summary({
      crib: ['QS', '2H', '5H', '3D'],
      cribWinner: 1,
      cribPoints: 15,
      queen: 1,
      hearts: [4, 5, 4, 0],
      penalty: [4, 18, 4, 0],
      scores: [4, 18, -6, 0],
    });
    expect(receiptLines(s, 1)).toEqual({
      lines: [
        { label: 'Hearts ×3', amount: 3 },
        { label: 'Hearts ×2', amount: 2, side: true },
        { label: 'Q♠', amount: 13, side: true },
      ],
      total: 18,
    });
    expectChecksAddUp(s);
  });

  it('puts the J♦ in the crib on the side order, when the rule is on', () => {
    const on = summary({
      crib: ['JD', '4H', '8C', '9C'],
      cribWinner: 2,
      cribPoints: -9,
      queen: 2,
      jack: 2,
      hearts: [6, 6, 1, 0],
      penalty: [6, 6, 14, 0],
      scores: [6, 6, 4, 0],
    });
    expect(receiptLines(on, 2).lines).toEqual([
      { label: 'Q♠', amount: 13 },
      { label: 'Heart ×1', amount: 1, side: true },
      { label: 'J♦', amount: -10, side: true },
    ]);
    expectChecksAddUp(on);

    const off = { ...on, jackScored: false, cribPoints: 1, scores: [6, 6, 14, 0] };
    expect(receiptLines(off, 2).lines).toEqual([
      { label: 'Q♠', amount: 13 },
      { label: 'Heart ×1', amount: 1, side: true },
    ]);
    expectChecksAddUp(off);
  });

  it('takes a Moon shooter’s points back off, and charges everyone else', () => {
    // Seat 0 shot the Moon, a heart of it from the crib; seat 2 took the J♦.
    const s = summary({
      crib: ['7H', '3D', '5C', '6C'],
      cribPoints: 1,
      moon: 0,
      queen: 0,
      jack: 2,
      hearts: [13, 0, 0, 0],
      penalty: [26, 0, 0, 0],
      scores: [0, 26, 16, 26],
    });
    expect(receiptLines(s, 0)).toEqual({
      lines: [
        { label: 'Hearts ×12', amount: 12 },
        { label: 'Q♠', amount: 13 },
        { label: 'Heart ×1', amount: 1, side: true },
        { label: 'Shot the Moon: on the house', amount: -26 },
      ],
      total: 0,
    });
    expect(receiptLines(s, 1).lines).toEqual([{ label: 'Moon surcharge', amount: 26 }]);
    expect(receiptLines(s, 2).lines).toEqual([
      { label: 'J♦', amount: -10 },
      { label: 'Moon surcharge', amount: 26 },
    ]);
    expectChecksAddUp(s);
  });

  it('keeps the J♦ for whoever took it in a shot, from the crib too', () => {
    // Seat 1 shot the Moon after losing the first trick; seat 0 won a crib holding the J♦.
    const s = summary({
      crib: ['JD', '3D', '4D', '5D'],
      cribPoints: -10,
      moon: 1,
      queen: 1,
      jack: 0,
      hearts: [0, 13, 0, 0],
      penalty: [0, 26, 0, 0],
      scores: [16, 0, 26, 26],
    });
    expect(receiptLines(s, 0).lines).toEqual([
      { label: 'J♦', amount: -10, side: true },
      { label: 'Moon surcharge', amount: 26 },
    ]);
    expectChecksAddUp(s);
    // Without the J♦ rule the Jack is just a card.
    const off = { ...s, jackScored: false, cribPoints: 0, scores: [26, 0, 26, 26] };
    expect(receiptLines(off, 0).lines).toEqual([{ label: 'Moon surcharge', amount: 26 }]);
    expectChecksAddUp(off);
  });

  it('itemises a Sun: every card, then the points back off, and the J♦ still counts', () => {
    const s = summary({
      crib: ['5H', 'QS', '2D', '3D'],
      cribWinner: 3,
      cribPoints: 14,
      sun: 3,
      queen: 3,
      jack: 3,
      hearts: [0, 0, 0, 13],
      penalty: [0, 0, 0, 26],
      tricksWon: [0, 0, 0, 12],
      scores: [52, 52, 52, -10],
    });
    expect(receiptLines(s, 3)).toEqual({
      lines: [
        { label: 'Hearts ×12', amount: 12 },
        { label: 'J♦', amount: -10 },
        { label: 'Heart ×1', amount: 1, side: true },
        { label: 'Q♠', amount: 13, side: true },
        { label: 'Shot the Sun: on the house', amount: -26 },
      ],
      total: -10,
    });
    for (const seat of [0, 1, 2]) expect(receiptLines(s, seat).lines).toEqual([{ label: 'Sun surcharge', amount: 52 }]);
    expectChecksAddUp(s);
  });

  it('makes up any difference, so the check always matches the tab', () => {
    const s = summary({ scores: [5, 0, 0, 0] });
    expect(receiptLines(s, 0)).toEqual({ lines: [{ label: ADJUSTMENT, amount: 5 }], total: 5 });
  });
});

describe('orderUp', () => {
  const ids = ['k7m2pq9xwz', 'abcdefghij', '23456789ab', 'zzzzzzzzzz', 'p4n8r2t6v3'];

  it('gives every seat the same call, every time', () => {
    for (const id of ids) {
      for (let hand = 1; hand <= 200; hand++) expect(orderUp(id, hand)).toBe(orderUp(id, hand));
    }
  });

  it('calls every 50th hand', () => {
    for (const id of ids) for (let hand = 50; hand <= 6000; hand += 50) expect(orderUp(id, hand)).toBe(true);
  });

  it('calls about one hand in six, without bunching neighbours together', () => {
    for (const id of ids) {
      let calls = 0;
      let pairs = 0;
      let others = 0;
      for (let hand = 1; hand <= 6000; hand++) {
        if (hand % 50 === 0) continue;
        others++;
        if (orderUp(id, hand)) {
          calls++;
          if ((hand + 1) % 50 !== 0 && orderUp(id, hand + 1)) pairs++;
        }
      }
      expect(calls / others).toBeGreaterThan(0.14);
      expect(calls / others).toBeLessThan(0.19);
      // Two in a row about as often as chance says (1 in 36), not in runs.
      expect(pairs / others).toBeLessThan(0.045);
    }
  });

  it('differs from game to game', () => {
    const first = Array.from({ length: 120 }, (_, i) => orderUp(`game${i}`, 1)).filter(Boolean).length;
    expect(first).toBeGreaterThan(8);
    expect(first).toBeLessThan(40);
  });
});
