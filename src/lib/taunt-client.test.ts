import { describe, expect, it } from 'vitest';
import {
  BUBBLE_R,
  COVER,
  FLIGHTS,
  type Rect,
  type Spot,
  THROW_LANDS_MS,
  THROW_PX,
  beside,
  covers as coversCorner,
  flightOf,
  lob,
  lobAt,
  throwsStuckMs,
} from './taunt-client';
import { EMOTES, TAUNT_SHOW_MS, THROWS } from './taunts';

// A 360px phone held upright (a 328 × 330 arena) and sideways on the small Android (a 676 × 264 arena).
const UPRIGHT = { width: 328, height: 330 };
const SIDEWAYS = { width: 676, height: 264 };

describe('an emote bubble', () => {
  it('sits just clear of the avatar, towards the middle of the table, when nothing is in the way', () => {
    // Your own plaque, at the bottom: the bubble goes up.
    const mine = beside({ x: 164, y: 288, size: 38 }, UPRIGHT);
    expect(mine.x).toBeCloseTo(164);
    expect(mine.y).toBeCloseTo(288 - (19 + BUBBLE_R + 6));
    expect(mine.uy).toBeCloseTo(-1);
    // The left seat: it goes right, and a little down to the middle.
    const left = beside({ x: 23, y: 140, size: 38 }, UPRIGHT);
    expect(left.x).toBeGreaterThan(23 + 30);
    expect(left.y).toBeGreaterThan(140);
    expect(left.ux).toBeGreaterThan(0.9);
  });

  // More than a 2px graze, as beside() counts it.
  const covers = (b: { x: number; y: number }, r: Rect) =>
    Math.hypot(Math.min(Math.max(b.x, r.left), r.right) - b.x, Math.min(Math.max(b.y, r.top), r.bottom) - b.y) < BUBBLE_R - 2;

  it('never covers a trick card’s rank corner: sideways, the top seat’s goes round the card below it', () => {
    // A top seat held sideways, with the top trick card's rank corner straight below its avatar.
    const corner = { left: 322, top: 62, right: 340, bottom: 90, weight: COVER.corner };
    const b = beside({ x: 338, y: 26, size: 30 }, SIDEWAYS, [corner]);
    expect(covers(b, corner)).toBe(false);
    expect(b.y - BUBBLE_R).toBeGreaterThanOrEqual(0);
  });

  it('keeps off a flat plaque’s name and the message slot when there’s room elsewhere', () => {
    // Desktop's left seat: the name runs to the right of the avatar, which is the way in.
    const name = { left: 40, top: 120, right: 190, bottom: 160, weight: COVER.plaque };
    const left = beside({ x: 22, y: 140, size: 38 }, { width: 900, height: 500 }, [name]);
    expect(covers(left, name)).toBe(false);
    // Upright, your own bubble would cover the message ("Your lead") straight above your plaque.
    const msg = { left: 110, top: 230, right: 218, bottom: 260, weight: COVER.message };
    const mine = beside({ x: 164, y: 288, size: 38 }, UPRIGHT, [msg]);
    expect(covers(mine, msg)).toBe(false);
  });

  it('may use the screen just above the table, upright, rather than cover a top seat’s own name', () => {
    // Upright, a top seat's plaque (avatar over name) starts at the table's top edge; above it are the chips.
    const plaque = { left: 118, top: -6, right: 210, bottom: 72, weight: COVER.plaque };
    const onTable = beside({ x: 164, y: 17, size: 34 }, UPRIGHT, [plaque]);
    expect(covers(onTable, plaque)).toBe(true);
    const above = beside({ x: 164, y: 17, size: 34 }, UPRIGHT, [plaque], { left: -16, top: -60, right: 344, bottom: 344 });
    expect(covers(above, plaque)).toBe(false);
    expect(above.y + BUBBLE_R).toBeLessThanOrEqual(-6 + 2);
    // Never under the site's header: with no room above, it stays on the table.
    const tight = beside({ x: 164, y: 17, size: 34 }, UPRIGHT, [plaque], { left: -16, top: 0, right: 344, bottom: 344 });
    expect(tight.y - BUBBLE_R).toBeGreaterThanOrEqual(0);
  });

  it('gives a rank corner no allowance for a graze', () => {
    // Straight in (down) from this avatar puts the bubble's centre at y 170, its edge 1px over the corner's top.
    const corner = { left: 190, top: 170 + BUBBLE_R - 1, right: 210, bottom: 230, weight: COVER.corner };
    const b = beside({ x: 200, y: 140, size: 4 }, { width: 400, height: 400 }, [corner]);
    const gap = Math.hypot(Math.min(Math.max(b.x, 190), 210) - b.x, Math.min(Math.max(b.y, corner.top), 230) - b.y);
    expect(gap).toBeGreaterThanOrEqual(BUBBLE_R);
    // A plaque there would only be grazed, so straight in is fine.
    const plaque = { ...corner, weight: COVER.plaque };
    expect(beside({ x: 200, y: 140, size: 4 }, { width: 400, height: 400 }, [plaque]).y).toBeCloseTo(170);
  });

  it('would sooner cover a plaque than a rank corner', () => {
    const corner = { left: 150, top: 200, right: 180, bottom: 250, weight: COVER.corner };
    const plaques = [0, 1, 2, 3].map((i) => ({ left: 100 + i * 40, top: 180, right: 140 + i * 40, bottom: 330, weight: COVER.plaque }));
    const b = beside({ x: 164, y: 288, size: 38 }, UPRIGHT, [corner, ...plaques]);
    expect(covers(b, corner)).toBe(false);
  });

  it('stays on the table beside a top seat held sideways, 6px from the screen’s edge', () => {
    const b = beside({ x: 338, y: 25, size: 34 }, SIDEWAYS);
    expect(b.y - BUBBLE_R).toBeGreaterThanOrEqual(0);
    expect(b.y).toBeGreaterThan(25);
  });

  it('is kept whole against an edge', () => {
    const b = beside({ x: 2, y: 2, size: 120 }, { width: 100, height: 100 });
    expect(b.x).toBeGreaterThanOrEqual(BUBBLE_R);
    expect(b.y).toBeGreaterThanOrEqual(BUBBLE_R);
    expect(b.x).toBeLessThanOrEqual(100 - BUBBLE_R);
    expect(b.y).toBeLessThanOrEqual(100 - BUBBLE_R);
  });

  it('copes with an avatar right in the middle', () => {
    const b = beside({ x: 164, y: 165, size: 38 }, UPRIGHT);
    expect(Number.isFinite(b.x) && Number.isFinite(b.y)).toBe(true);
  });
});

describe('a throw’s flight', () => {
  const left = { x: 23, y: 165, size: 38 };
  const right = { x: 305, y: 165, size: 38 };
  // The whole flight, finely enough to catch its true peak.
  const path = (from: Spot, to: Spot, h: number) => Array.from({ length: 101 }, (_, i) => lobAt(from, to, h, i / 100));

  it('runs from one avatar’s centre to the other’s, in a straight line at a steady pace', () => {
    const { h } = lob(left, right, UPRIGHT.width);
    expect(lobAt(left, right, h, 0)).toEqual([23, 165]);
    expect(lobAt(left, right, h, 1)).toEqual([305, 165]);
    expect(lobAt(left, right, h, 0.25)[0]).toBeCloseTo(23 + 282 / 4);
  });

  it('rises in the middle when there is room above', () => {
    const { h } = lob(left, right, UPRIGHT.width);
    const [x, y] = lobAt(left, right, h, 0.5);
    expect(h).toBeGreaterThan(40);
    expect(y).toBeCloseTo(165 - h);
    expect(x).toBeCloseTo(164);
  });

  it('dips instead between two top seats held sideways, and never leaves the table', () => {
    const a = { x: 259, y: 25, size: 34 };
    const b = { x: 417, y: 25, size: 34 };
    const { h } = lob(a, b, SIDEWAYS.width);
    expect(h).toBeLessThan(0);
    expect(lobAt(a, b, h, 0.5)[1]).toBeGreaterThan(25 + 40);
    for (const [, y] of path(a, b, h)) expect(y).toBeGreaterThanOrEqual(25);
  });

  it('never peaks above y 16, even when the two ends are at different heights', () => {
    const pairs: [Spot, Spot][] = [
      [{ x: 40, y: 20, size: 34 }, { x: 300, y: 250, size: 34 }],
      [{ x: 300, y: 250, size: 34 }, { x: 40, y: 20, size: 34 }],
      [{ x: 100, y: 17, size: 38 }, { x: 305, y: 165, size: 38 }],
      [{ x: 164, y: 288, size: 38 }, { x: 164, y: 17, size: 38 }],
      [left, right],
    ];
    for (const [from, to] of pairs) {
      const { h } = lob(from, to, UPRIGHT.width);
      expect(h).toBeGreaterThan(0);
      for (const [, y] of path(from, to, h)) expect(y).toBeGreaterThanOrEqual(16 - 1e-9);
    }
    // An avatar already above that line: it rises no higher than the avatar.
    const high = { x: 60, y: 10, size: 34 };
    const { h } = lob(high, right, UPRIGHT.width);
    for (const [, y] of path(high, right, h)) expect(y).toBeGreaterThanOrEqual(10 - 1e-9);
  });

  it('lobs the rose lower', () => {
    expect(lob(left, right, UPRIGHT.width, FLIGHTS.rose.lift).h).toBeLessThan(lob(left, right, UPRIGHT.width).h);
  });

  it('only ever scales down from the size it’s drawn at, and sticks no wider than the avatar, squashed or not', () => {
    for (const size of [30, 34, 38, 42]) {
      const l = lob(left, { ...right, size }, UPRIGHT.width);
      expect(l.launch).toBeLessThanOrEqual(l.peak);
      expect(l.land).toBeLessThanOrEqual(l.peak);
      expect(l.peak).toBeLessThanOrEqual(1);
      // Squashed 1.25 wide, with an emoji laid out 1.37 times as wide as its font size (Windows' emoji font).
      expect(l.land * 1.25).toBeLessThanOrEqual(1);
      expect(l.land * THROW_PX * 1.25 * 1.37).toBeLessThanOrEqual(size);
    }
  });

  it('keeps small at the top of a lob near the arena’s side, so it can’t widen the page', () => {
    // Up the left side: at the top it's 23px from the edge, so it grows less than an equal lob in the middle.
    const a = { x: 16, y: 200, size: 34 };
    const b = { x: 30, y: 40, size: 34 };
    const { peak } = lob(a, b, UPRIGHT.width);
    expect(peak).toBeLessThan(lob({ ...a, x: 150 }, { ...b, x: 164 }, UPRIGHT.width).peak);
    // A spinning emoji's box reaches about its own size from its centre.
    expect(peak * THROW_PX).toBeLessThanOrEqual(23 + 1e-9);
  });
});

describe('the throws’ timings', () => {
  it('keep every taunt up as long: five seconds, flight and fade included', () => {
    expect(TAUNT_SHOW_MS).toBe(5_000);
    for (const f of Object.values(FLIGHTS)) expect(f.fly + f.stick).toBeLessThan(TAUNT_SHOW_MS);
    for (const f of Object.values(FLIGHTS)) expect(f.fly + f.stick).toBeGreaterThan(TAUNT_SHOW_MS - 500);
  });

  it('give every throw a flight of its own, and the emotes none', () => {
    for (const t of THROWS) expect(Object.keys(FLIGHTS)).toContain(t.id);
    for (const t of EMOTES) expect(Object.keys(FLIGHTS)).not.toContain(t.id);
    expect(flightOf('something-new')).toBe(FLIGHTS.tomato);
  });

  it('land by THROW_LANDS_MS, in under a second or so, and spin whole turns so they land the right way up', () => {
    const flights = Object.values(FLIGHTS);
    expect(THROW_LANDS_MS).toBe(Math.max(...flights.map((f) => f.fly)));
    for (const f of flights) {
      expect(f.fly).toBeGreaterThanOrEqual(700);
      expect(f.fly).toBeLessThanOrEqual(THROW_LANDS_MS);
      expect(Number.isInteger(f.turns)).toBe(true);
      expect(f.stick).toBeGreaterThan(f.off);
    }
    expect(THROW_LANDS_MS).toBeLessThanOrEqual(1100);
    // The rose is the slow, soft one.
    expect(FLIGHTS.rose.fly).toBe(THROW_LANDS_MS);
    expect(FLIGHTS.rose.splat).toBe(false);
  });

  it('leave every throw stuck when /dev/phones checks, with time to spare for sends that arrive apart', () => {
    for (const f of Object.values(FLIGHTS)) {
      // Landed and done squashing (TauntLayer's 0.3s)...
      expect(throwsStuckMs()).toBeGreaterThanOrEqual(f.fly + 300);
      // ...and a good half second before it starts to slide off.
      expect(throwsStuckMs() + 500).toBeLessThanOrEqual(f.fly + f.stick);
    }
  });
});

describe('whether a bubble that’s up covers a rank corner that has since landed', () => {
  const corner = { left: 100, top: 100, right: 118, bottom: 128, weight: COVER.corner };

  it('goes by the bubble’s own shape', () => {
    // Off the corner's own corner, a round bubble clears what a square one that size wouldn't.
    const [x, y] = [100 - BUBBLE_R + 4, 100 - BUBBLE_R + 4];
    expect(coversCorner(x, y, corner, null)).toBe(false);
    expect(coversCorner(x, y, corner, { x: BUBBLE_R, y: BUBBLE_R })).toBe(true);
    expect(coversCorner(109, 114, corner, null)).toBe(true);
  });

  it('is no for one beside it', () => {
    expect(coversCorner(100 - BUBBLE_R - 1, 114, corner, null)).toBe(false);
    expect(coversCorner(118 + 41, 114, corner, { x: 40, y: 12 })).toBe(false);
  });
});

describe('a chat preview (a rectangular bubble)', () => {
  const half = { x: 80, y: 18 };
  const inside = (b: { x: number; y: number }, r: Rect) =>
    b.x - half.x >= r.left && b.y - half.y >= r.top && b.x + half.x <= r.right && b.y + half.y <= r.bottom;

  it('clears the avatar along its nearer side, and stays whole on the table', () => {
    // The left seat, upright: the preview goes right, its left edge just clear of the avatar.
    const left = beside({ x: 23, y: 140, size: 38 }, UPRIGHT, [], undefined, half);
    expect(left.x - half.x).toBeGreaterThanOrEqual(23 + 19);
    expect(inside(left, { left: 0, top: 0, right: UPRIGHT.width, bottom: UPRIGHT.height })).toBe(true);
    // Your own plaque, at the bottom: straight up, its bottom edge just clear of the avatar.
    const mine = beside({ x: 164, y: 288, size: 38 }, UPRIGHT, [], undefined, half);
    expect(mine.y + half.y).toBeCloseTo(288 - 19 - 6);
    expect(mine.cost).toBe(0);
  });

  it('never lands on the avatar, whichever way it tips', () => {
    // A wide preview beside a small avatar, at every angle beside() tries: no part of it within the avatar.
    const a = { x: 164, y: 165, size: 30 };
    for (const toward of [
      { x: 10, y: 165 },
      { x: 164, y: 10 },
      { x: 300, y: 300 },
      { x: 40, y: 60 },
    ]) {
      const box = { width: 2 * (a.x - toward.x) + 2 * a.x, height: 2 * (a.y - toward.y) + 2 * a.y };
      const p = beside(a, { width: Math.max(box.width, 40), height: Math.max(box.height, 40) }, [], { left: -999, top: -999, right: 999, bottom: 999 }, { x: 75, y: 18 });
      const nearest = Math.hypot(Math.min(Math.max(a.x, p.x - 75), p.x + 75) - a.x, Math.min(Math.max(a.y, p.y - 18), p.y + 18) - a.y);
      expect(nearest).toBeGreaterThanOrEqual(15);
    }
  });

  it('says when every spot covers a rank corner, so the table can leave the preview out', () => {
    const everywhere = { left: -999, top: -999, right: 999, bottom: 999, weight: COVER.corner };
    expect(beside({ x: 164, y: 288, size: 38 }, UPRIGHT, [everywhere], undefined, half).cost).toBeGreaterThanOrEqual(COVER.corner);
    // A corner straight in from the left seat: the preview tips down, below it.
    const corner = { left: 60, top: 140, right: 80, bottom: 170, weight: COVER.corner };
    const b = beside({ x: 23, y: 165, size: 38 }, UPRIGHT, [corner], undefined, half);
    expect(b.cost).toBe(0);
  });
});
