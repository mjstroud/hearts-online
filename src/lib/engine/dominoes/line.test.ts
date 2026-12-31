import { describe, expect, it } from 'vitest';
import { fullSet, half, isSpinner, isTile, openPlaces, openTotal, paysDouble, payout, placesFor, usedUp, waysOut, withTile } from './line';
import type { DominoRules, Placed } from './types';

type Spinner = DominoRules['spinner'];
/** A tile, the tile it's played against, and which way out of that one if it matters. */
type Step = [tile: string, against?: string, exit?: number];

/** Lay tiles one by one, checking each place is open, and say what the ends came to and paid after each. */
function lay(steps: Step[], spinner: Spinner) {
  let line: Placed[] = [];
  const totals: number[] = [];
  const pays: number[] = [];
  for (const [tile, against, exit] of steps) {
    const place = placesFor(tile, line, openPlaces(line, spinner)).find(
      (p) => (p.on < 0 || line[p.on].tile === against) && (exit === undefined || p.exit === exit),
    );
    if (!place) throw new Error(`${tile} doesn’t go on ${against}`);
    const next = withTile(line, 0, tile, place, { scoring: 'both', spinner });
    line = next.line;
    totals.push(next.total);
    pays.push(next.points);
  }
  return { line, totals, pays };
}

/** The open places as "tile:exit=number". */
const places = (line: Placed[], spinner: Spinner) => openPlaces(line, spinner).map((p) => `${line[p.on].tile}:${p.exit}=${p.pip}`);

describe('the worked layouts', () => {
  it('counts every double’s ends until they’re played on', () => {
    const { totals, pays } = lay(
      [['33'], ['36', '33', 0], ['66', '36'], ['35', '33', 1], ['55', '35'], ['34', '33', 2], ['44', '34']],
      'first',
    );
    // The double three is worth 6 until its first end is played on, then 3.
    expect(totals).toEqual([6, 12, 18, 23, 28, 29, 33]);
    expect(pays).toEqual([6, 12, 18, 0, 0, 0, 33]);
  });

  it('splits the line at a later double: each of its two ends counts until it’s played on', () => {
    const { line, totals, pays } = lay([['33'], ['36', '33', 0], ['66', '36'], ['56', '66', 2], ['46', '66', 3], ['55', '56']], 'first');
    // 6 and 12, then the 5 instead of one six, then the 4 instead of the other, then the double five.
    expect(totals).toEqual([6, 12, 18, 17, 15, 20]);
    expect(pays).toEqual([6, 12, 18, 0, 30, 20]);
    expect(places(line, 'first')).toEqual(['33:1=3', '33:2=3', '33:3=3', '46:0=4', '55:2=5', '55:3=5']);
  });

  it('drops one half of the first double as each of its ends is played on', () => {
    const steps: Step[] = [['55'], ['05', '55', 0], ['35', '55', 1], ['02', '05'], ['45', '55', 2], ['15', '55', 3]];
    const { totals, pays } = lay(steps, 'first');
    expect(totals).toEqual([10, 10, 13, 15, 14, 10]);
    expect(pays).toEqual([10, 10, 0, 30, 0, 10]);
    // Without a spinner it can't be played on again, so it's done once both its sides are covered.
    expect(lay(steps.slice(0, 4), 'none').totals).toEqual([10, 10, 3, 5]);
  });

  it('reaches 45 with every double a spinner', () => {
    const { totals, pays } = lay(
      [
        ['00'],
        ['06', '00', 0],
        ['66', '06'],
        ['05', '00', 1],
        ['55', '05'],
        ['04', '00', 2],
        ['44', '04'],
        ['01', '00', 3],
        ['11', '01'],
        ['13', '11', 1],
        ['33', '13'],
        ['14', '11', 2],
        ['15', '11', 3],
      ],
      'every',
    );
    expect(totals).toEqual([0, 6, 12, 17, 22, 26, 30, 31, 32, 35, 38, 41, 45]);
    expect(pays).toEqual([0, 6, 12, 0, 0, 0, 60, 0, 0, 35, 0, 0, 90]);
  });
});

describe('what a total pays', () => {
  const upTo45 = Array.from({ length: 46 }, (_, t) => t);
  const paying = (scoring: DominoRules['scoring']) => Object.fromEntries(upTo45.map((t) => [t, payout(t, scoring)]).filter(([, p]) => p));
  const atFace = (...totals: number[]) => Object.fromEntries(totals.map((t) => [t, t]));

  it('pays threes and fives, and 15, 30 and 45 double', () => {
    expect(paying('both')).toEqual({
      ...atFace(3, 5, 6, 9, 10, 12, 18, 20, 21, 24, 25, 27, 33, 35, 36, 39, 40, 42),
      15: 30,
      30: 60,
      45: 90,
    });
    expect(upTo45.filter((t) => paysDouble(t, 'both'))).toEqual([15, 30, 45]);
  });

  it('pays only fives, only threes, or nothing, and never double', () => {
    expect(paying('fives')).toEqual(atFace(5, 10, 15, 20, 25, 30, 35, 40, 45));
    expect(paying('threes')).toEqual(atFace(3, 6, 9, 12, 15, 18, 21, 24, 27, 30, 33, 36, 39, 42, 45));
    expect(paying('none')).toEqual({});
    for (const scoring of ['fives', 'threes', 'none'] as const) expect(upTo45.some((t) => paysDouble(t, scoring))).toBe(false);
  });
});

describe('open places and what they count', () => {
  it('has nowhere to go on an empty table but the middle', () => {
    expect(openPlaces([], 'first')).toEqual([]);
    expect(openTotal([], 'first')).toBe(0);
    expect(placesFor('36', [], [])).toEqual([{ on: -1, exit: 0, pip: -1 }]);
  });

  it('opens both halves of an ordinary first tile', () => {
    const { line, totals } = lay([['36']], 'first');
    expect(line).toEqual([{ tile: '36', seat: 0, on: -1, exit: 0, entry: -1, points: 9 }]);
    expect(places(line, 'first')).toEqual(['36:0=3', '36:1=6']);
    expect(totals).toEqual([9]);
  });

  it('counts a double at the end of an arm twice until it is played on', () => {
    const { line, totals } = lay([['36'], ['66', '36'], ['56', '66']], 'none');
    expect(totals).toEqual([9, 15, 8]);
    expect(places(line, 'none')).toEqual(['36:0=3', '56:0=5']);
    expect(line[1]).toMatchObject({ on: 0, exit: 1, entry: 0 });
    // The far side of a double that isn't a spinner is its only way on.
    expect(line[2]).toMatchObject({ on: 1, exit: 1, entry: 1 });
  });

  it('gives a double that opens the hand two sides when it isn’t a spinner', () => {
    const one = lay([['55']], 'none');
    expect(places(one.line, 'none')).toEqual(['55:0=5', '55:1=5']);
    expect(one.totals).toEqual([10]);
    // One side played on: the other is an arm that ends in an uncovered double, still 10.
    const two = lay([['55'], ['25', '55', 1]], 'none');
    expect(places(two.line, 'none')).toEqual(['55:0=5', '25:0=2']);
    expect(two.totals).toEqual([10, 12]);
    // Both sides played on: nothing left of it, and no tips.
    const three = lay([['55'], ['25', '55', 1], ['45', '55', 0]], 'none');
    expect(places(three.line, 'none')).toEqual(['25:0=2', '45:0=4']);
    expect(three.totals).toEqual([10, 12, 6]);
  });

  it('reaches at most 22 without a spinner', () => {
    expect(lay([['55'], ['56', '55'], ['66', '56']], 'none').totals).toEqual([10, 16, 22]);
  });

  it('opens all four sides of a spinner at once, and counts each tip until it’s played on', () => {
    expect(places(lay([['33']], 'first').line, 'first')).toEqual(['33:0=3', '33:1=3', '33:2=3', '33:3=3']);
    expect(places(lay([['33'], ['36', '33', 1]], 'first').line, 'first')).toEqual(['33:0=3', '33:2=3', '33:3=3', '36:1=6']);
    const both = lay([['33'], ['36', '33', 1], ['13', '33', 0]], 'first');
    expect(places(both.line, 'first')).toEqual(['33:2=3', '33:3=3', '36:1=6', '13:0=1']);
    expect(both.totals).toEqual([6, 12, 13]);
    const tip = lay([['33'], ['36', '33', 1], ['13', '33', 0], ['34', '33', 3]], 'first');
    expect(places(tip.line, 'first')).toEqual(['33:2=3', '36:1=6', '13:0=1', '34:1=4']);
    expect(tip.totals.at(-1)).toBe(14);
  });

  it('lets a spinner’s tips be played on before its long sides', () => {
    const early = lay([['33'], ['36', '33', 2], ['13', '33', 3], ['34', '33', 0]], 'first');
    // Half the double goes as each tip is played on. A long side adds the arm and takes nothing away.
    expect(early.totals).toEqual([6, 9, 7, 11]);
    expect(early.pays).toEqual([6, 9, 0, 0]);
    expect(places(early.line, 'first')).toEqual(['33:1=3', '36:1=6', '13:0=1', '34:1=4']);
    // The same in the middle of an arm, where one long side is already used.
    const joined = lay([['36'], ['33', '36'], ['34', '33', 3]], 'first');
    expect(joined.totals).toEqual([9, 12, 13]);
    expect(places(joined.line, 'first')).toEqual(['36:1=6', '33:1=3', '33:2=3', '34:1=4']);
    // Every double a spinner: just the same for a later one.
    expect(lay([['33'], ['36', '33', 2], ['66', '36'], ['56', '66', 2]], 'every').totals).toEqual([6, 9, 15, 14]);
  });

  it('covers a spinner’s first side with the arm it joins', () => {
    const joined = lay([['36'], ['33', '36'], ['34', '33', 1]], 'first');
    expect(joined.line[2]).toMatchObject({ on: 1, exit: 1 });
    expect(joined.totals).toEqual([9, 12, 16]);
    expect(places(joined.line, 'first')).toEqual(['36:1=6', '33:2=3', '33:3=3', '34:1=4']);
  });

  it('opens a later double only at its two ends, straight away, and never on its far side', () => {
    const down = lay([['33'], ['36', '33', 1], ['66', '36']], 'first');
    expect(places(down.line, 'first')).toEqual(['33:0=3', '33:2=3', '33:3=3', '66:2=6', '66:3=6']);
    for (const side of [0, 1]) expect(() => lay([['33'], ['36', '33', 1], ['66', '36'], ['56', '66', side]], 'first')).toThrow('doesn’t go on');
    const one = lay([['33'], ['36', '33', 1], ['66', '36'], ['56', '66', 3]], 'first');
    expect(places(one.line, 'first')).toEqual(['33:0=3', '33:2=3', '33:3=3', '66:2=6', '56:0=5']);
    const both = lay([['33'], ['36', '33', 1], ['66', '36'], ['56', '66', 3], ['06', '66', 2]], 'first');
    expect(places(both.line, 'first')).toEqual(['33:0=3', '33:2=3', '33:3=3', '56:0=5', '06:0=0']);
    expect(both.totals).toEqual([6, 12, 18, 17, 11]);
    expect(down.line.map((_, i) => waysOut(down.line, i, 'first'))).toEqual([[0, 1, 2, 3], [0, 1], [2, 3]]);
    // With no spinner its far side is still the only way on, and with every double one, it has that and its tips.
    expect(places(lay([['33'], ['36', '33', 1], ['66', '36']], 'none').line, 'none')).toEqual(['33:0=3', '66:1=6']);
    expect(places(lay([['33'], ['36', '33', 1], ['66', '36']], 'every').line, 'every')).toEqual(['33:0=3', '33:2=3', '33:3=3', '66:1=6', '66:2=6', '66:3=6']);
  });

  it('leaves a later double closed in a hand that already went on from its far side', () => {
    // Laid as the game first allowed, and still in play when that was put right.
    const { line } = lay([['36'], ['33', '36'], ['34', '33', 1], ['66', '36'], ['56', '66', 1]], 'every');
    expect(places(line, 'first')).toEqual(['33:2=3', '33:3=3', '34:1=4', '56:0=5']);
    expect(openTotal(line, 'first')).toBe(6 + 4 + 5);
  });

  it('makes only the first double a spinner, every double, or none', () => {
    const { line } = lay([['36'], ['66', '36'], ['33', '36'], ['34', '33'], ['46', '66']], 'every');
    const spinners = (spinner: Spinner) => line.flatMap((p, i) => (isSpinner(line, i, spinner) ? [p.tile] : []));
    expect(spinners('first')).toEqual(['66']);
    expect(spinners('every')).toEqual(['66', '33']);
    expect(spinners('none')).toEqual([]);
    expect(places(line, 'every')).toEqual(['66:2=6', '66:3=6', '33:2=3', '33:3=3', '34:1=4', '46:0=4']);
    expect(places(line, 'none')).toEqual(['34:1=4', '46:0=4']);
    // The two arms end in fours. A double with its sides covered still counts only if it can be played on.
    expect(openTotal(line, 'every')).toBe(8 + 12 + 6);
    expect(openTotal(line, 'none')).toBe(8);
  });

  it('lists every place a tile fits, once each', () => {
    const { line } = lay([['36']], 'first');
    const open = openPlaces(line, 'first');
    expect(placesFor('36', line, open)).toHaveLength(2);
    expect(placesFor('33', line, open)).toEqual([{ on: 0, exit: 0, pip: 3 }]);
    expect(placesFor('45', line, open)).toEqual([]);
  });

  it('knows when every open number has run out', () => {
    // All seven sixes, with a six at both ends.
    const sixes: Step[] = [['06'], ['00', '06'], ['01', '00'], ['16', '01']];
    const early = lay(sixes, 'none').line;
    expect(places(early, 'none')).toEqual(['06:1=6', '16:1=6']);
    expect(usedUp(early, openPlaces(early, 'none'))).toBe(false);
    const rest: Step[] = [['26', '16'], ['25', '26'], ['56', '25'], ['66', '56'], ['36', '66'], ['34', '36'], ['46', '34']];
    const { line } = lay([...sixes, ...rest], 'none');
    expect(places(line, 'none')).toEqual(['06:1=6', '46:1=6']);
    expect(usedUp(line, openPlaces(line, 'none'))).toBe(true);
    expect(usedUp([], [])).toBe(false);
  });
});

describe('reading a tile', () => {
  it('knows the 28 tiles and nothing else', () => {
    const all = Array.from({ length: 100 }, (_, i) => String(i).padStart(2, '0')).filter(isTile);
    expect(all).toHaveLength(28);
    expect(fullSet()).toEqual(all);
    for (const odd of ['63', '07', '7', '', '333', '3', ' 36', '36\n', '__proto__', 36, null, undefined, ['36'], { 0: '3', 1: '6' }]) {
      expect(isTile(odd)).toBe(false);
    }
    expect([half('36', 0), half('36', 1)]).toEqual([3, 6]);
  });
});
