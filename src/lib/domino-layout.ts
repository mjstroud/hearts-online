/**
 * Where each domino goes on the felt. The first tile lies in the middle and arms run out from it, turning
 * back alongside themselves when they'd leave the board.
 *
 * A tile never moves once it's down: its place is worked out in play order, from the tiles before it and the
 * shape of the box, so another tile only changes the scale and the centring. That's why a place is chosen for
 * what it leaves open as well as for how it looks: every way out needs room for whatever comes next.
 *
 * Everything is worked out on a grid of half squares (a square is half a tile), with the drawn tile a touch
 * smaller than its squares, which makes the thin gap between neighbours.
 */
import { waysOut } from './engine/dominoes/line';
import type { DominoRules, Place, Placed } from './engine/dominoes/types';

/**
 * Centre and direction of a tile, in pixels inside the box. `turn` is which way its smaller half points: 0 up
 * (standing), 90 right, 180 down, 270 left, the same as a CSS rotation of a standing tile. For a double it's
 * the way its first tip (exit 2) points.
 */
export interface Spot {
  x: number;
  y: number;
  turn: number;
}

/** Where an ordinary tile put here would go, turned as if it joined by its smaller half. */
export interface OpenSpot extends Spot {
  on: number;
  exit: number;
  /** The number it joins on. */
  pip: number;
}

export interface Layout {
  /** Pixels per half tile. */
  unit: number;
  tiles: Spot[];
  /** One for each open place given, in the same order. */
  open: OpenSpot[];
}

interface Tile {
  /** Its centre, as a place in the grid. */
  at: number;
  /** The way its arm was heading, 0 right, 1 down, 2 left, 3 up. */
  dir: number;
  double: boolean;
  /** From its centre to its edges. */
  w: number;
  h: number;
  /** Where the arm goes on from on a double's far side. */
  next: number;
  /** The ways out already taken, one bit each. */
  used: number;
  /** It turned its arm. */
  bend: boolean;
  /** A double lying along its arm, for want of room to lie across it. */
  along: boolean;
}

/** One way to put a tile against the square at the end of an arm. */
interface Way {
  to: number;
  dir: number;
  w: number;
  h: number;
  next: number;
  cost: number;
  bend: boolean;
  /** 1: half a square out of line, only when nothing else fits. 2: a double along its arm, only when that doesn't either. */
  spare: number;
}

/** The grid is this wide and tall: 28 tiles in a row from the middle still fit. */
const N = 256;
const MIDDLE = (N * N + N) / 2;
const STEP = [1, N, -1, -N];
/** A square is this much bigger than the half tile drawn in it, which leaves the gap between tiles. */
const PITCH = 1.04;
/**
 * How many squares the board is meant to be. Fewer makes bigger tiles, and more corners. This and the costs
 * below were settled by laying out thousands of random lines at five sizes of felt.
 */
const AREA = 155;
/** How far ahead to look for room, in tiles, and how many places to try on the way. */
const AHEAD = 5;
const TRIES = 12;
/**
 * What it costs to leave the open end of a double without a straight, clear road out: for its first tile, then for
 * one more after that. The first number is when another tile is in the way, the second when the board is too small,
 * and the third when there's a tile within a square of the road, which makes the end look closed.
 */
const ROAD = [[200, 40, 15], [40, 4, 15]];
/** How much of that counts at the end of an arm, in case a double comes there. More makes every tile smaller for one that may never come. */
const AWAITED = 0.15;

/** What kind of play it is: an ordinary tile on another's end, a double, an ordinary tile on a double's side or its tip. */
const END = 0;
const DOUBLE = 1;
const SIDE = 2;
const TIP = 3;
/** Every way for a tile, by the kind of play and then which way the arm is heading. The plainest come first. */
const WAYS: Way[][][] = [
  // How far ahead of the end square and to its side, in half squares; whether the arm bends; and the cost.
  [[3, 0, 0, 0], [2, 1, 1, 3.5], [0, 3, 1, 0.4], [3, 1, 0, 1], [2, 2, 1, 4], [1, 3, 1, 4]],
  [[2, 0, 0, 0], [2, 1, 0, 8.5], [1, 2, 1, 15], [2, 2, 0, 9], [0, 2, 1, 25], [3, 0, 0, 0], [2, 1, 1, 0], [0, 3, 1, 0]],
  // A corner on a double's side goes past the double's end, or the wrong half would lie against it too.
  [[3, 0, 0, 0], [2, 2, 1, 5], [3, 1, 0, 1], [2, 3, 1, 5], [2, 1, 1, 8]],
  // Straight out of a tip, even on a smaller board: a corner there looks as if the end were closed.
  [[3, 0, 0, 0], [2, 1, 1, 350], [3, 1, 0, 1], [2, 2, 1, 350]],
].map((ways, kind) =>
  [0, 1, 2, 3].map((d) =>
    ways.flatMap(([ahead, aside, bend, cost], i) =>
      (aside ? [1, 3] : [1]).map((s) => {
        const across = STEP[(d + s) & 3];
        const dir = bend ? (d + s) & 3 : d;
        const double = kind === DOUBLE;
        const along = double && i > 4;
        const w = (dir & 1) === +(double && !along) ? 2 : 1;
        return {
          to: ahead * STEP[d] + aside * across,
          dir,
          w,
          h: 3 - w,
          next: double && !bend && aside ? -across : 0,
          // Bending right for choice keeps the arms winding the same way round, out of each other's way.
          cost: cost + (s > 1 ? 0.75 : 0),
          bend: !!bend,
          spare: along ? 2 : +(i > (kind < SIDE ? 2 : 1)),
        };
      }),
    ),
  ),
);

/**
 * The whole line, with where a tile would go at each open place, scaled to fit the box. `maxUnit` is the most
 * a tile is ever scaled to. `minUnit` is the least it plans for: a line too long for that goes under it
 * rather than spill. `spinner` is the game's rule for which ways out of a double can be played on, so those are
 * kept clear from the moment it's down.
 */
export function layoutLine(
  line: readonly Placed[],
  open: readonly Place[],
  width: number,
  height: number,
  { maxUnit = 34, minUnit = 11, margin = 4, spinner = 'first' }: { maxUnit?: number; minUnit?: number; margin?: number; spinner?: DominoRules['spinner'] } = {},
): Layout {
  const roomX = Math.max(1, width - 2 * margin);
  const roomY = Math.max(1, height - 2 * margin);
  // The board to stay inside, in half squares. In whole squares, so a pixel or two either way seldom matters.
  const aim = PITCH * Math.min(maxUnit, Math.max(minUnit, Math.sqrt((roomX * roomY) / AREA)));
  const [cols, rows] = [roomX, roomY].map((room) => 2 * Math.min(48, Math.max(2, Math.round(room / aim))));

  /** 0 free, 255 a tile, 254 beside two tiles, else one more than the only tile it's beside. */
  const grid = new Uint8Array(N * N);
  const tiles: Tile[] = [];
  /** The ways out of each tile that can ever be played on. Somewhere to go, past the end of these, is an ordinary tile. */
  const ways = line.map((_, i) => waysOut(line, i, spinner));
  /** The edges of what's down so far, and the edges a tile may reach while a place is being judged. */
  let edge = [N, N, 0, 0];
  let limit = edge;

  const tile = (at: number, dir: number, double: boolean): Tile => {
    const w = (dir & 1) === +double ? 2 : 1;
    return { at, dir, double, w, h: 3 - w, next: at, used: 0, bend: false, along: false };
  };
  const grown = (e: number[], { at, w, h }: Tile) => {
    const x = at % N;
    const y = at >> 8;
    return [Math.min(e[0], x - w), Math.min(e[1], y - h), Math.max(e[2], x + w), Math.max(e[3], y + h)];
  };

  /** Whether these squares are free, and (unless `tight`) clear of every tile but the one being joined. */
  function clear(at: number, w: number, h: number, joins: number, tight = false): boolean {
    const x = at % N;
    const y = at >> 8;
    if (x < 5 || y < 5 || x > N - 5 || y > N - 5) return false;
    for (let j = -h; j < h; j++) {
      for (let i = -w; i < w; i++) {
        const g = grid[at + j * N + i];
        if (g && g !== joins && (g === 255 || !tight)) return false;
      }
    }
    return true;
  }
  const inside = (at: number, w: number, h: number) =>
    (at % N) - w >= limit[0] && (at >> 8) - h >= limit[1] && (at % N) + w <= limit[2] && (at >> 8) + h <= limit[3];

  /** Mark a tile and the half square around it. Returns what was there before. */
  function mark({ at, w, h }: Tile, i: number): number[] {
    const before: number[] = [];
    for (let y = -h - 1; y <= h; y++) {
      for (let x = -w - 1; x <= w; x++) {
        const p = at + y * N + x;
        const g = grid[p];
        before.push(p, g);
        grid[p] = g === 255 || (y >= -h && y < h && x >= -w && x < w) ? 255 : g ? 254 : i + 1;
      }
    }
    return before;
  }

  /** The way out of a tile: the middle of the square it leaves from, its heading, the kind of play, and what a corner is measured from. */
  function wayOut(i: number, exit: number): [number, number, number, number] {
    const { at, dir, double, next, along } = tiles[i];
    // Only the opening tile can be left backwards.
    const out = exit > 1 ? (dir + (exit === 2 ? 3 : 1)) & 3 : exit || i ? dir : dir ^ 2;
    // Along its arm, a double's sides and tips change places.
    if (double && along === exit > 1) return [exit === 1 ? next : at, out, SIDE, at];
    return [at + STEP[out], out, double ? TIP : END, at + STEP[out]];
  }

  let tries = 0;
  const path: number[] = [];
  /** How many more ordinary tiles could follow on from here, up to `most`. */
  function reach(from: number, dir: number, joins: number, kind: number, most: number, corner = from): number {
    let best = 0;
    for (const way of WAYS[kind][dir]) {
      if (way.spare || tries <= 0) break;
      const at = (way.bend ? corner : from) + way.to;
      const { w, h } = way;
      if (!inside(at, w, h) || !clear(at, w, h, joins)) continue;
      let crosses = false;
      // All of the path but its last tile, which this one touches.
      for (let i = path.length - 6; i >= 0 && !crosses; i -= 3) {
        crosses = Math.abs((path[i] % N) - (at % N)) <= path[i + 1] + w && Math.abs((path[i] >> 8) - (at >> 8)) <= path[i + 2] + h;
      }
      if (crosses) continue;
      tries--;
      if (most < 2) return 1;
      path.push(at, w, h);
      best = Math.max(best, 1 + reach(at + STEP[way.dir], way.dir, 0, END, most - 1));
      path.length -= 3;
      if (best >= most) break;
    }
    return best;
  }

  /** Whether an ordinary tile could go here at all, even if only just. */
  const possible = (from: number, dir: number, joins: number, kind: number, corner = from) =>
    WAYS[kind][dir].some((way) => clear((way.bend ? corner : from) + way.to, way.w, way.h, joins, true));

  /** How badly off one way out is: 0 with plenty of room for whatever comes, 200 and more with none at all. */
  function cramped(i: number, exit: number): number {
    const [from, dir, kind, corner] = wayOut(i, exit);
    const was = limit;
    let worst = Infinity;
    // As the board stands, then as it would be if it grew by a square each way.
    for (const more of [0, 5.2]) {
      if (worst <= more) break;
      if (more) limit = [was[0] - 2, was[1] - 2, was[2] + 2, was[3] + 2];
      tries = TRIES;
      const ahead = reach(from, dir, i + 1, kind, AHEAD, corner);
      let cost = more + 3.2 ** (AHEAD - ahead) - 1 + (ahead ? 0 : 60);
      if (kind === END && ahead && cost < worst) {
        // A double needs more width, and then some room past it.
        const fits = WAYS[DOUBLE][dir].some((way) => {
          const at = from + way.to;
          if (way.spare || way.bend || !inside(at, way.w, way.h) || !clear(at, way.w, way.h, i + 1)) return false;
          path.push(at, way.w, way.h);
          tries = 3;
          const goes = reach(at + way.next, dir, 0, SIDE, 3, at) > 2;
          path.length = 0;
          return goes;
        });
        if (!fits) cost += 20;
        // A double here could be played on from both its ends, so it needs a road out of each as well.
        if (spinner !== 'none') {
          let least = 2 * ROAD[0][0];
          for (const way of WAYS[DOUBLE][dir]) {
            const at = from + way.to;
            if (way.spare || way.bend || !clear(at, way.w, way.h, i + 1)) continue;
            least = Math.min(least, road(at, (dir + 1) & 3, 0) + road(at, (dir + 3) & 3, 0));
          }
          cost += least * AWAITED;
        }
      }
      worst = Math.min(worst, cost);
    }
    limit = was;
    if (worst > 60 && !possible(from, dir, i + 1, kind, corner)) worst += 140;
    return exit > 1 ? worst + road(tiles[i].at, dir, i + 1) : worst;
  }

  /**
   * What's in the way straight out of a double's tip, heading `dir` from its centre. `joins` is 0 for a double that
   * isn't down yet: then only other tiles count, as the board can still grow.
   */
  function road(from: number, dir: number, joins: number): number {
    const { w, h } = WAYS[TIP][dir][0];
    let cost = 0;
    ROAD.forEach(([blocked, outside, beside], n) => {
      // Tiles in a row are four half squares apart.
      const at = from + 4 * (n + 1) * STEP[dir];
      if (!clear(at, w, h, n ? 0 : joins)) cost += blocked;
      else {
        if (joins && !inside(at, w, h)) cost += outside;
        if (!clear(at, dir & 1 ? w + 2 : w, dir & 1 ? h : h + 2, n ? 0 : joins)) cost += beside;
      }
    });
    return cost;
  }

  /** The best place for a tile played against `on`, going out of its `exit`. */
  function choose(on: number, exit: number, double: boolean): Tile {
    const parent = tiles[on];
    const [from, dir, kind, corner] = wayOut(on, exit);
    const goes = WAYS[double ? DOUBLE : kind][dir];
    let best: Tile | undefined;
    // A double that's played on only from its tips has to lie across, or those plays would come off its long sides.
    const across = double && spinner === 'first' && tiles.some((d) => d.double);
    // In line and clear of every other tile; then half a square out of line; then as close to the others as it takes.
    for (let pass = 0; pass < (across ? 4 : 5) && !best; pass++) {
      let least = Infinity;
      for (const way of goes) {
        const { dir: heading, w, h, bend } = way;
        const at = (bend ? corner : from) + way.to;
        if (way.spare !== (pass > 3 ? 2 : pass % 2)) continue;
        if (!clear(at, w, h, on + 1, pass > 1)) continue;
        const t: Tile = { at, dir: heading, double, w, h, next: at + way.next, used: 0, bend, along: way.spare > 1 };
        const e = grown(edge, t);
        const size = Math.max((e[2] - e[0]) / cols, (e[3] - e[1]) / rows);
        const over = Math.max(1, size);
        // Better straight on, on a small board, and without two corners in a row.
        let cost = way.cost + 4.75 * size + 300 * (over - 1) + (way.bend && parent.bend && !double ? 2 : 0);
        if (cost >= least) continue;
        const [wide, high] = [Math.ceil(cols * over), Math.ceil(rows * over)];
        limit = [e[2] - wide, e[3] - high, e[0] + wide, e[1] + high];
        const { used } = parent;
        const before = mark(t, tiles.length);
        parent.used |= 1 << exit;
        t.used = 1;
        tiles.push(t);
        for (let i = tiles.length - 1; i >= 0 && cost < least; i--) {
          for (const x of ways[i] ?? [0, 1]) if (!((tiles[i].used >> x) & 1)) cost += cramped(i, x);
        }
        tiles.pop();
        parent.used = used;
        for (let i = 0; i < before.length; i += 2) grid[before[i]] = before[i + 1];
        if (cost < least) {
          least = cost;
          best = t;
        }
      }
    }
    if (best) return best;
    // Walled in, which a real hand hardly ever is: the nearest free spot, so no tile ever covers another. One
    // that's clear of the rest and can be built on is worth going a little further for. A little apart is better
    // than against the wrong side of the tile it was played on, which would show a play nobody can make.
    const astray = ({ at: spot, w, h }: Tile): boolean => {
      const [x, y] = [(spot % N) - (parent.at % N), (spot >> 8) - (parent.at >> 8)];
      if (Math.abs(x) > w + parent.w || Math.abs(y) > h + parent.h) return false;
      const ahead = [x, y, -x, -y][dir];
      return ahead < (dir & 1 ? h + parent.h : w + parent.w) || (across && (dir & 1 ? h : w) > 1);
    };
    let least = Infinity;
    let nearest = tile(from + goes[0].to, dir, double);
    const { at } = nearest;
    for (let turn = 0; turn < 4; turn++) {
      for (let y = -20; y <= 20; y++) {
        for (let x = -20; x <= 20; x++) {
          const t = tile(at + y * N + x, (dir + turn) & 3, double);
          let cost = x * x + y * y + (turn ? 9 : 0);
          if (cost >= least || !clear(t.at, t.w, t.h, on + 1, true)) continue;
          if (!clear(t.at, t.w, t.h, on + 1)) cost += 40;
          if (astray(t)) cost += 900;
          if (!possible(double ? t.at : t.at + STEP[t.dir], t.dir, 0, double ? SIDE : END)) cost += 200;
          if (cost < least) {
            least = cost;
            nearest = t;
          }
        }
      }
    }
    return nearest;
  }

  // The first arm runs the long way of the box.
  const opening = (double: boolean) => tile(MIDDLE, roomX < roomY ? 1 : 0, double);
  line.forEach((p, i) => {
    const double = p.tile[0] === p.tile[1];
    const t = i ? choose(p.on, p.exit, double) : opening(double);
    if (i) {
      tiles[p.on].used |= 1 << p.exit;
      t.used = 1 << p.entry;
    }
    mark(t, i);
    tiles.push(t);
    edge = grown(edge, t);
  });
  // Judged just as the tile itself will be, so that's where it lands.
  const spots = open.map((o) => (tiles[o.on] ? choose(o.on, o.exit, false) : opening(false)));

  const [x0, y0, x1, y1] = [...spots, ...(line.length ? [] : [opening(false)])].reduce(grown, edge);
  const unit = Math.min(maxUnit, (2 * roomX) / PITCH / (x1 - x0), (2 * roomY) / PITCH / (y1 - y0));
  const scale = (unit * PITCH) / 2;
  const spot = ({ at, dir }: Tile, faces: number): Spot => ({
    x: width / 2 + ((at % N) - (x0 + x1) / 2) * scale,
    y: height / 2 + ((at >> 8) - (y0 + y1) / 2) * scale,
    turn: ((dir + faces + 1) & 3) * 90,
  });
  return {
    unit,
    // A tile joined by its smaller half points it back the way it came.
    tiles: tiles.map((t, i) => spot(t, t.double && !t.along ? 3 : i && line[i].entry ? 0 : 2)),
    open: spots.map((t, i) => ({ ...open[i], ...spot(t, 2) })),
  };
}

/**
 * The buttons over the places a picked tile could go, moved apart where two would touch, so each can be read
 * and tapped. `wide` is each one's width. Every one stays in the box, and as near its place as it can.
 */
export function spread<T extends { x: number; y: number; wide: number }>(spots: readonly T[], width: number, height: number, tall = 38): T[] {
  const out = spots.map((s) => ({ ...s }));
  const within = (v: number, half: number, room: number) => Math.min(Math.max(v, half), Math.max(half, room - half));
  for (let round = 0; round < 24; round++) {
    // First back inside, as that can make two touch again.
    for (const s of out) {
      s.x = within(s.x, s.wide / 2, width);
      s.y = within(s.y, tall / 2, height);
    }
    let moved = false;
    out.forEach((a, i) => {
      for (const b of out.slice(i + 1)) {
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const overX = (a.wide + b.wide) / 2 + 6 - Math.abs(dx);
        const overY = tall - Math.abs(dy);
        if (overX <= 0.5 || overY <= 0.5) continue;
        moved = true;
        // Whichever way is shorter, half each.
        const [key, by] = overX < overY ? (['x', dx < 0 ? -overX : overX] as const) : (['y', dy < 0 ? -overY : overY] as const);
        a[key] -= by / 2;
        b[key] += by / 2;
      }
    });
    if (!moved) return out;
  }
  return out;
}
