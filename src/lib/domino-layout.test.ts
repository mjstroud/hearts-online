import { describe, expect, it } from 'vitest';
import { type Layout, type Spot, layoutLine, spread } from './domino-layout';
import type { DominoRules, Place, Placed } from './engine/dominoes/types';

/**
 * Random lines at every size the felt comes in, judged from nothing but the pixels that come out.
 * More of them: LAYOUT_LINES=2000 npx vitest run src/lib/domino-layout
 */
const LINES = Number(process.env.LAYOUT_LINES ?? 40);
const TIMEOUT = 10_000 + LINES * 300;
const SPINNERS: DominoRules['spinner'][] = ['none', 'first', 'every'];
/** The felt on a small phone, a large phone, two phones held sideways, a tablet, a laptop and a big screen. */
const BOXES = [
  [292, 230],
  [330, 250],
  [560, 210],
  [697, 154],
  [700, 420],
  [963, 232],
  [960, 520],
] as const;

type Rng = (max: number) => number;

function seeded(seed: number): Rng {
  let x = (seed * 2654435761) >>> 0 || 1;
  return (max) => {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    return (x >>> 0) % max;
  };
}

/** A square of the layout's grid to the half tile drawn in it, as in domino-layout.ts. */
const PITCH = 1.04;

const TILES: string[] = [];
for (let a = 0; a < 7; a++) for (let b = a; b < 7; b++) TILES.push(`${a}${b}`);
const isDouble = (tile: string) => tile[0] === tile[1];

/** Everywhere a tile can go. A spinner has all four ways out from the start; a later double has only its tips. */
function openPlaces(line: readonly Placed[], spinner: DominoRules['spinner']): Place[] {
  const used = line.map((p, i) => new Set(i ? [p.entry] : []));
  line.forEach((p, i) => i && used[p.on].add(p.exit));
  const first = line.findIndex((p) => isDouble(p.tile));
  return line.flatMap((p, on) => {
    if (isDouble(p.tile) && spinner === 'first' && on !== first) return [2, 3].filter((exit) => !used[on].has(exit)).map((exit) => ({ on, exit, pip: Number(p.tile[0]) }));
    const spins = isDouble(p.tile) && spinner !== 'none';
    return (spins ? [0, 1, 2, 3] : [0, 1]).filter((exit) => !used[on].has(exit)).map((exit) => ({ on, exit, pip: Number(p.tile[exit & 1]) }));
  });
}

function play(line: readonly Placed[], tile: string, { on, exit, pip }: Place): Placed[] {
  const entry = isDouble(tile) || on < 0 || Number(tile[0]) === pip ? 0 : 1;
  return [...line, { tile, seat: 0, on, exit, entry, points: 0 }];
}

const LEAD: Place = { on: -1, exit: 0, pip: -1 };

/** A hand written as tile>on.exit, in the order it was played. */
function hand(plays: string): Placed[] {
  let line: Placed[] = [];
  for (const text of plays.split(' ')) {
    const [tile, on, exit] = text.split(/>|\.(?=\d$)/);
    const from = line[Number(on)]?.tile;
    line = play(line, tile, { on: Number(on), exit: Number(exit), pip: from ? Number(from[Number(exit) & 1]) : -1 });
  }
  return line;
}

/** Plays until nothing fits: far longer than most real hands. Half the lines are awkward on purpose. */
function randomLine(rng: Rng, spinner: DominoRules['spinner'], style: number): Placed[] {
  const left = [...TILES];
  const take = (tile: string) => left.splice(left.indexOf(tile), 1)[0];
  let line = play([], take(style === 3 ? `${rng(7)}`.repeat(2) : left[rng(28)]), LEAD);
  while (left.length) {
    let plays = openPlaces(line, spinner).flatMap((o) => left.filter((t) => t.includes(`${o.pip}`)).map((t) => [t, o] as const));
    if (!plays.length) break;
    // 1 builds one long arm, 2 plays its doubles as soon as it can.
    const awkward = plays.filter(([t, o]) => (style === 1 ? o.on === line.length - 1 : style === 2 && isDouble(t)));
    if (awkward.length && rng(10)) plays = awkward;
    const [tile, place] = plays[rng(plays.length)];
    line = play(line, take(tile), place);
  }
  return line;
}

const lines = (spinner: DominoRules['spinner'], count: number, from = 1) =>
  Array.from({ length: count }, (_, i) => randomLine(seeded(from + i), spinner, i % 4));

type Rect = [left: number, top: number, right: number, bottom: number];
const rect = ({ x, y, turn }: Spot, unit: number): Rect => {
  const [w, h] = turn % 180 ? [unit, unit / 2] : [unit / 2, unit];
  return [x - w, y - h, x + w, y + h];
};
/** The gap between two tiles in half tiles, below 0 when they overlap. */
const gap = (a: Rect, b: Rect, unit: number) => Math.max(a[0] - b[2], b[0] - a[2], a[1] - b[3], b[1] - a[3]) / unit;

const POINTS: Record<number, [number, number]> = { 0: [0, -1], 90: [1, 0], 180: [0, 1], 270: [-1, 0] };

/** Where a way out joins, as the middle of a half: any of a double's side, or the one half (or tip) it names. */
function joints(tile: string, { x, y, turn }: Spot, exit: number, unit: number): [number, number][] {
  const [dx, dy] = POINTS[turn];
  const along = isDouble(tile) && exit < 2 ? [0, 0.5, -0.5] : [exit % 2 ? -0.5 : 0.5];
  return along.map((s) => [x + dx * s * unit, y + dy * s * unit]);
}

/** Whether a tile lies against the one it was played on, by the right halves, at least half a half in line, and off a double's end past it, not beside it. */
function touches(line: readonly Placed[], i: number, { tiles, unit }: Layout): boolean {
  const { tile, on, exit, entry } = line[i];
  if (gap(rect(tiles[i], unit), rect(tiles[on], unit), unit) > 0.13) return false;
  const [dx, dy] = POINTS[tiles[on].turn].map((v) => (exit === 2 ? v : -v));
  return joints(line[on].tile, tiles[on], exit, unit).some(([ax, ay]) =>
    joints(tile, tiles[i], entry, unit).some(([bx, by]) => {
      if (exit > 1 && (bx - ax) * dx + (by - ay) * dy < 0.9 * unit) return false;
      const [far, near] = [Math.abs(ax - bx) / unit, Math.abs(ay - by) / unit].sort((a, b) => b - a);
      return far > 0.98 && far < 1.12 && near < 0.55;
    }),
  );
}

/** Whether one half of a tile lies against a half of the one it was played on with another number, as if they matched. */
function misleads(line: readonly Placed[], i: number, { tiles, unit }: Layout): boolean {
  const halves = (j: number) =>
    [0.5, -0.5].map((s, half) => {
      const [dx, dy] = POINTS[tiles[j].turn];
      return { x: tiles[j].x / unit + dx * s, y: tiles[j].y / unit + dy * s, pip: line[j].tile[half] };
    });
  return halves(i).some((a) =>
    halves(line[i].on).some((b) => {
      const [far, near] = [Math.abs(a.x - b.x), Math.abs(a.y - b.y)].sort((p, q) => q - p);
      return a.pip !== b.pip && far < 1.2 && near < 0.9;
    }),
  );
}

function expectInside(spots: Spot[], unit: number, width: number, height: number) {
  for (const spot of spots) {
    const [left, top, right, bottom] = rect(spot, unit);
    expect(Math.min(left, top, width - right, height - bottom)).toBeGreaterThan(-1e-6);
  }
}

describe('a few tiles', () => {
  it('puts the first tile in the middle, along the long way of the box, and a double across it', () => {
    const turn = (tile: string, width: number, height: number) => layoutLine(play([], tile, LEAD), [], width, height).tiles;
    expect(turn('36', 300, 200)).toEqual([{ x: 150, y: 100, turn: 270 }]);
    expect(turn('36', 200, 300)).toEqual([{ x: 100, y: 150, turn: 0 }]);
    expect(turn('55', 300, 200)[0].turn % 180).toBe(0);
    expect(turn('55', 200, 300)[0].turn % 180).toBe(90);
  });

  it('shows where the lead goes before there is a line', () => {
    expect(layoutLine([], [LEAD], 300, 200)).toEqual({ unit: 34, tiles: [], open: [{ ...LEAD, x: 150, y: 100, turn: 270 }] });
    expect(layoutLine([], [], 300, 200)).toEqual({ unit: 34, tiles: [], open: [] });
  });

  it('runs four arms out of a spinner, each tile facing the right way', () => {
    let line = play([], '33', LEAD);
    line = play(line, '13', { on: 0, exit: 0, pip: 3 });
    line = play(line, '36', { on: 0, exit: 1, pip: 3 });
    line = play(line, '35', { on: 0, exit: 2, pip: 3 });
    line = play(line, '23', { on: 0, exit: 3, pip: 3 });
    line = play(line, '66', { on: 2, exit: 1, pip: 6 });
    const { tiles, unit } = layoutLine(line, [], 700, 420);
    const from = tiles.map(({ x, y, turn }) => [Math.round((x - tiles[0].x) / unit), Math.round((y - tiles[0].y) / unit), turn]);
    expect(from).toEqual([
      [0, 0, 0],
      // The 1 points away from the double, the 3 of the 3-6 back at it.
      [-2, 0, 270],
      [2, 0, 270],
      [0, -2, 180],
      [0, 2, 180],
      [3, 0, 0],
    ]);
  });

  it('lays a later double sideways, and splits the line at its two ends', () => {
    let line = play([], '33', LEAD);
    line = play(line, '36', { on: 0, exit: 1, pip: 3 });
    line = play(line, '66', { on: 1, exit: 1, pip: 6 });
    line = play(line, '56', { on: 2, exit: 2, pip: 6 });
    line = play(line, '16', { on: 2, exit: 3, pip: 6 });
    const { tiles, unit } = layoutLine(line, [], 700, 420);
    const from = tiles.map(({ x, y, turn }) => [Math.round((2 * (x - tiles[0].x)) / unit / PITCH) / 2, Math.round((2 * (y - tiles[0].y)) / unit / PITCH) / 2, turn]);
    // The 3-6 goes right, the double six stands across it, and the 6-5 and the 6-1 run on above and below.
    expect(from).toEqual([[0, 0, 0], [1.5, 0, 270], [3, 0, 0], [3, -2, 0], [3, 2, 180]]);
  });

  it('never shows a play off the long side of a later double, however hemmed in it is', () => {
    // Real hands in which another arm closes a later double's end, or leaves it no room to lie across.
    const hands = [
      '55>-1.0 35>0.1 33>1.0 25>0.0 23>2.3 24>4.0 12>3.0 14>5.1 03>2.2 00>8.0 15>0.2 13>6.0 11>10.0 56>0.3 05>9.2 04>9.3 44>15.1 66>13.1 06>17.2 01>12.3',
      '03>-1.0 02>0.0 23>1.1 35>0.1 56>3.1 33>2.1 46>4.1 45>6.0 36>5.1 55>7.1 16>8.1 34>5.2 11>10.0 15>9.3 14>12.2 44>11.1 24>15.3 12>16.0 04>15.2',
    ].map(hand);
    const wrong: string[] = [];
    for (const [width, height] of [[312, 254], [382, 317], [697, 154], [963, 232], [1052, 422]]) {
      hands.forEach((line, h) => {
        const first = line.findIndex((p) => isDouble(p.tile));
        for (let n = 2; n <= line.length; n++) {
          const now = line.slice(0, n);
          const { tiles, open, unit } = layoutLine(now, openPlaces(now, 'first'), width, height);
          const plays = [...now.map((p, i) => ({ ...p, spot: tiles[i] })).slice(1), ...open.map((o) => ({ ...o, tile: '', spot: o }))];
          for (const { on, exit, tile, spot } of plays) {
            const [me, from] = [rect(spot, unit), rect(tiles[on], unit)];
            // Against a tile's long side, with more than a corner touching.
            const against = (a: Rect, b: Rect, turn: number) => gap(a, b, unit) < 0.2 && (turn % 180 ? Math.min(a[2], b[2]) - Math.max(a[0], b[0]) : Math.min(a[3], b[3]) - Math.max(a[1], b[1])) > 0.2 * unit;
            if (exit > 1 && on !== first && against(me, from, tiles[on].turn)) wrong.push(`${h}: ${n} tiles, ${width}x${height}, off ${now[on].tile}`);
            if (tile && isDouble(tile) && now.findIndex((p) => p.tile === tile) !== first && gap(me, from, unit) < 0.2 && !against(from, me, spot.turn)) wrong.push(`${h}: ${tile} end-on, ${width}x${height}`);
          }
        }
      });
    }
    expect(wrong).toEqual([]);
  });

  it('keeps no room at the ends of a later double already played on from its far side', () => {
    // As the game first allowed, so a hand can still be part way through one.
    const line = hand('66>-1.0 16>0.0 56>0.1 26>0.3 02>3.0 00>4.0 35>2.0 06>0.2 05>5.1 14>1.0 03>7.0 33>6.0 36>10.1 44>9.1 34>13.1 55>8.1 46>12.1 15>15.1 45>16.0 25>18.1 13>14.0');
    expect(layoutLine(line, [], 697, 154).unit).toBeGreaterThan(11);
  });

  it('puts every tile off the first double on the side it was played on, whichever comes first', () => {
    const pips = ['1', '2', '4', '6'];
    // All 24 orders of the four sides, with the double led and with it at the end of an arm.
    const orders = (left: number[]): number[][] => (left.length ? left.flatMap((x) => orders(left.filter((y) => y !== x)).map((o) => [x, ...o])) : [[]]);
    for (const [width, height] of BOXES) {
      for (const order of [...orders([0, 1, 2, 3]), ...orders([1, 2, 3])]) {
        const at = order.length === 4 ? 0 : 1;
        let line = at ? play(play([], '35', LEAD), '33', { on: 0, exit: 0, pip: 3 }) : play([], '33', LEAD);
        order.forEach((exit, i) => (line = play(line, [pips[i], '3'].sort().join(''), { on: at, exit, pip: 3 })));
        const { tiles, unit } = layoutLine(line, [], width, height);
        const from = tiles[at];
        // Along the double from its middle, and across it: tips lie past its ends and in line, sides against its middle.
        const off = tiles.slice(at + 1).map(({ x, y }) => (from.turn % 180 ? [x - from.x, y - from.y] : [y - from.y, x - from.x]).map((v) => Math.round(Math.abs(v) / unit / PITCH / 0.5) / 2));
        expect(off).toEqual(order.map((exit) => (exit > 1 ? [2, 0] : [0, 1.5])));
      }
    }
  });

  it('keeps the first double’s long sides clear when an arm off its end comes first', () => {
    // The second tile turns off the double's end, and used to have the whole table to run back past a side.
    for (const line of [hand('66>-1.0 46>0.2 34>1.0'), hand('55>-1.0 45>0.2 24>1.0')]) {
      for (const [width, height] of BOXES) {
        const { tiles, open, unit } = layoutLine(line, openPlaces(line, 'first'), width, height);
        const { x, y, turn } = tiles[0];
        const sides = open.filter((o) => o.on === 0 && o.exit < 2).map((o) => (turn % 180 ? [o.x - x, o.y - y] : [o.y - y, o.x - x]).map((v) => Math.round((2 * Math.abs(v)) / unit / PITCH) / 2));
        expect(sides).toEqual([[0, 1.5], [0, 1.5]]);
      }
    }
  });

  it('turns a corner past the end of a double, so only the half that matches lies against it', () => {
    // With no spinner, the one game where an arm goes on across a double.
    let line = play([], '24', LEAD);
    const arm = [['22', 0, 2], ['12', 1, 2], ['13', 0, 1], ['33', 1, 3], ['36', 1, 3], ['66', 1, 6], ['16', 1, 6]] as const;
    for (const [tile, exit, pip] of arm) {
      line = play(line, tile, { on: line.length - 1, exit, pip });
    }
    const layout = layoutLine(line, [], 330, 250, { spinner: 'none' });
    // Side by side with the double: the arm turned here.
    expect(layout.tiles[7].turn % 180).toBe(layout.tiles[6].turn % 180);
    expect(touches(line, 7, layout)).toBe(true);
    expect(misleads(line, 7, layout)).toBe(false);
  });

  it('goes under the smallest size rather than spill, and copes with a box of no size', () => {
    const line = lines('every', 1)[0];
    const small = layoutLine(line, openPlaces(line, 'every'), 120, 90, { spinner: 'every' });
    expect(small.unit).toBeLessThan(11);
    expectInside([...small.tiles, ...small.open], small.unit, 120, 90);
    for (const [width, height] of [[0, 0], [5, 900], [4000, 30]]) {
      for (const { x, y } of layoutLine(line, [], width, height).tiles) expect(Number.isFinite(x + y)).toBe(true);
    }
  });
});

describe('the ends of the first double', () => {
  /** The ends still to be played on whose next tile wouldn't go straight out, with room for half another past it. */
  function closed(line: readonly Placed[], width: number, height: number): number[] {
    const at = line.findIndex((p) => isDouble(p.tile));
    if (at < 0) return [];
    const free = [2, 3].filter((exit) => !line.some((p) => p.on === at && p.exit === exit));
    const { tiles, open, unit } = layoutLine(line, free.map((exit) => ({ on: at, exit, pip: Number(line[at].tile[0]) })), width, height);
    const { x, y, turn } = tiles[at];
    return open.flatMap((spot) => {
      const [dx, dy] = POINTS[turn].map((v) => (spot.exit === 2 ? v : -v));
      const straight = Math.hypot(spot.x - x - dx * 2 * PITCH * unit, spot.y - y - dy * 2 * PITCH * unit) < 0.01 * unit;
      const road = rect({ x: x + dx * 2.6 * unit, y: y + dy * 2.6 * unit, turn }, unit);
      const long = dx ? [road[0] - 0.55 * unit, road[1], road[2] + 0.55 * unit, road[3]] : [road[0], road[1] - 0.55 * unit, road[2], road[3] + 0.55 * unit];
      const clear = tiles.every((t, i) => i === at || gap(long as Rect, rect(t, unit), unit) > 0.03);
      return straight && clear ? [] : [spot.exit];
    });
  }

  it.each(BOXES)('stay open all through real hands, however late the double comes (%i by %i)', (width, height) => {
    // Tile, what it was played on and which way out. The first two were played by the family, and the long arm used
    // to turn back past the double's ends. In the last, room has to be kept for a double nobody has played yet.
    const hands = [
      [['33', -1, 0], ['36', 0, 0], ['06', 1, 1], ['01', 2, 0], ['16', 3, 1], ['66', 4, 1], ['03', 0, 1], ['26', 5, 2]],
      [['33', -1, 0], ['35', 0, 1], ['45', 1, 1], ['04', 2, 0], ['00', 3, 0], ['13', 0, 0], ['16', 5, 0], ['66', 6, 1], ['23', 0, 3], ['26', 8, 0], ['01', 4, 2], ['15', 10, 1], ['55', 11, 1]],
      [['16', -1, 0], ['13', 0, 0], ['56', 0, 1], ['35', 1, 1], ['45', 2, 0], ['04', 4, 0], ['01', 5, 0], ['11', 6, 1]],
    ] as [string, number, number][][];
    for (const hand of hands) {
      let line: Placed[] = [];
      for (const [tile, on, exit] of hand) {
        line = play(line, tile, on < 0 ? LEAD : { on, exit, pip: Number(line[on].tile[exit & 1]) });
        expect([line.length, closed(line, width, height)]).toEqual([line.length, []]);
      }
    }
  });

  it.each(BOXES)('hardly ever close in a hand of ordinary length (%i by %i)', (width, height) => {
    let shut = 0;
    let ends = 0;
    // Three times the usual number: it's rare enough that a few awkward hands would swing it.
    for (const line of lines('first', 3 * LINES, 2000)) {
      for (let n = 1; n <= Math.min(14, line.length); n++) {
        const down = line.slice(0, n);
        const at = down.findIndex((p) => isDouble(p.tile));
        if (at < 0) continue;
        ends += 2 - down.filter((p) => p.on === at && p.exit > 1).length;
        shut += closed(down, width, height).length;
      }
    }
    // One long arm can still come right round behind the double. And where the line splits at the double next to it,
    // an arm from there can cross two squares out, however big the table: the next tile turns, still at the end.
    expect(shut / ends).toBeLessThan(0.06);
  }, TIMEOUT);

  it('take no room in a game where they can’t be played on', () => {
    let line = play([], '33', LEAD);
    for (const [tile, on, exit, pip] of [['03', 0, 0, 3], ['06', 1, 0, 0], ['13', 0, 1, 3], ['01', 3, 0, 1]] as const) line = play(line, tile, { on, exit, pip });
    const size = (spinner: DominoRules['spinner']) => layoutLine(line, [], 292, 230, { spinner }).unit;
    expect(size('none')).toBeGreaterThan(size('first'));
  });

  it('don’t shrink the tiles much for a double nobody has played yet', () => {
    // Long arms with no double, the second of which once came out at 16.
    const hands = [
      [292, 230, [['46', -1, 0], ['26', 0, 1], ['25', 1, 0], ['05', 2, 1], ['01', 3, 0], ['04', 0, 0]]],
      [330, 250, [['45', -1, 0], ['15', 0, 1], ['14', 0, 0], ['16', 2, 0], ['13', 1, 0], ['56', 3, 1], ['05', 5, 0], ['36', 4, 1], ['06', 6, 0], ['46', 7, 1], ['04', 9, 0], ['03', 10, 0]]],
    ] as [number, number, [string, number, number][]][];
    for (const [width, height, hand] of hands) {
      let line: Placed[] = [];
      for (const [tile, on, exit] of hand) line = play(line, tile, on < 0 ? LEAD : { on, exit, pip: Number(line[on].tile[exit & 1]) });
      expect(layoutLine(line, openPlaces(line, 'first'), width, height, { maxUnit: 30 }).unit).toBeGreaterThan(22);
    }
  });
});

describe('the buttons over the places to go', () => {
  const apart = (a: { x: number; y: number; wide: number }, b: typeof a) => Math.abs(a.x - b.x) >= (a.wide + b.wide) / 2 || Math.abs(a.y - b.y) >= 32;

  it('leaves them where they are when there is room', () => {
    const spots = [{ x: 50, y: 60, wide: 32 }, { x: 150, y: 60, wide: 48 }];
    expect(spread(spots, 300, 200)).toEqual(spots);
  });

  it('moves touching ones apart, a little, and never out of the box', () => {
    const rng = seeded(5);
    for (let n = 0; n < 400; n++) {
      const [w, h] = [292, 230];
      const spots = Array.from({ length: 2 + rng(3) }, () => ({ x: 120 + rng(60), y: rng(230), wide: [32, 39, 48][rng(3)] }));
      const out = spread(spots, w, h);
      out.forEach((s, i) => {
        expect(s.x - s.wide / 2).toBeGreaterThanOrEqual(-0.01);
        expect(s.x + s.wide / 2).toBeLessThanOrEqual(w + 0.01);
        expect(s.y - 19).toBeGreaterThanOrEqual(-0.01);
        expect(s.y + 19).toBeLessThanOrEqual(h + 0.01);
        expect(out.slice(i + 1).every((o) => apart(s, o))).toBe(true);
      });
    }
  });
});

describe.each(SPINNERS)('random lines, spinner: %s', (spinner) => {
  it.each(BOXES)('%i by %i: nothing overlaps or spills, and every tile lies against its own', (width, height) => {
    let tiles = 0;
    let apart = 0;
    let close = 0;
    let misleading = 0;
    for (const line of lines(spinner, LINES)) {
      const open = openPlaces(line, spinner);
      const layout = layoutLine(line, open, width, height, { spinner });
      const { unit } = layout;
      expect(unit).toBeLessThanOrEqual(34);
      expect(layout.tiles).toHaveLength(line.length);
      expect(layout.open.map(({ on, exit, pip }) => ({ on, exit, pip }))).toEqual(open);
      expectInside([...layout.tiles, ...layout.open], unit, width, height);

      const down = layout.tiles.map((t) => rect(t, unit));
      const nearest = (at: Rect, skip: number, all: Rect[]) =>
        Math.min(...all.filter((_, j) => j !== skip).map((other) => gap(at, other, unit)));
      for (let i = 1; i < line.length; i++) {
        tiles++;
        if (!touches(line, i, layout)) apart++;
        if (misleads(line, i, layout)) misleading++;
        const before = down.slice(0, i);
        expect(nearest(down[i], -1, before)).toBeGreaterThan(0.03);
        if (nearest(down[i], line[i].on, before) < 0.35) close++;
      }
      // Somewhere to go is never on top of a tile.
      for (const o of layout.open) expect(nearest(rect(o, unit), -1, down)).toBeGreaterThan(0.03);
    }
    // All three are for an arm that got walled in. Where doubles split the line that's a lot of arms.
    expect(apart / tiles).toBeLessThan({ none: 0.003, first: 0.012, every: 0.015 }[spinner]);
    expect(close / tiles).toBeLessThan(spinner === 'every' ? 0.05 : 0.02);
    expect(misleading / tiles).toBeLessThan(0.01);
  }, TIMEOUT);

  it('never moves a tile that is down, and puts the next one where its place was shown', () => {
    for (const [width, height] of BOXES) {
      for (const line of lines(spinner, Math.ceil(LINES / 10), 500)) {
        let before: Layout | null = null;
        for (let n = 1; n <= line.length; n++) {
          const now = layoutLine(line.slice(0, n), openPlaces(line.slice(0, n), spinner), width, height, { spinner });
          const place = ({ x, y }: Spot, { tiles, unit }: Layout) => [(x - tiles[0].x) / unit, (y - tiles[0].y) / unit];
          if (before) {
            const last = line[n - 1];
            const shown = before.open.find((o) => o.on === last.on && o.exit === last.exit)!;
            const was = isDouble(last.tile) ? before.tiles : [...before.tiles, shown];
            for (let i = 0; i < was.length; i++) {
              const [x, y] = place(was[i], before);
              const [nowX, nowY] = place(now.tiles[i], now);
              expect(Math.abs(x - nowX) + Math.abs(y - nowY)).toBeLessThan(1e-6);
              expect(Math.abs(was[i].turn - now.tiles[i].turn) % (i < n - 1 ? 360 : 180)).toBe(0);
            }
          }
          before = now;
        }
      }
    }
  }, TIMEOUT);
});

it('gives the same answer every time, quickly enough to run on every update', () => {
  const all = lines('first', 60, 900);
  const run = () => all.map((line) => layoutLine(line, openPlaces(line, 'first'), 330, 250));
  const once = run();
  const start = performance.now();
  expect(run()).toEqual(once);
  // About 1 ms each. The room to spare is for a busy machine.
  expect((performance.now() - start) / all.length).toBeLessThan(15);
});
