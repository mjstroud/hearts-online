/**
 * Where the table draws a taunt (Phase 4a), and how a throw flies (5a). Worked out from the avatars' places
 * as each one starts, since they move when a phone turns and with the length of a name. Only TauntLayer.svelte
 * imports this in the browser (types aside), so it loads with the layer, not on every game page.
 */

import { TAUNT_SHOW_MS, type TauntEvent } from './taunts';

/** A taunt for the table to draw: what came over the live stream (or was just sent), numbered as it arrived. */
export interface TauntShow extends TauntEvent {
  id: number;
  /** When it was handed to the table, on this device's clock. */
  at: number;
}

/** An avatar's centre and width, measured from the arena's top-left corner. */
export interface Spot {
  x: number;
  y: number;
  size: number;
}

export interface Box {
  width: number;
  height: number;
}

/** Half an emote bubble's width, so a bubble near an edge stays whole. */
export const BUBBLE_R = 22;
/** The square a taunt is drawn in, in an emote's bubble and in the tray (TauntArt.svelte). */
export const EMOTE_PX = 28;
/** The gap between an avatar and its bubble: enough to clear the plaque's own padding around the avatar. */
const GAP = 6;
/** Grazing an edge by this much doesn't count as covering it. */
const GRAZE = 2;
/** The highest a throw may fly, from the arena's top edge. */
const TOP = 16;

/** A rectangle measured from the arena's top-left corner. */
export interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/**
 * Something a bubble should keep off, and how much it matters. A card's rank corner is one it must never
 * cover (ground rule: nothing does); a plaque, the message or the status cluster only for a moment's tidiness.
 */
export interface Obstacle extends Rect {
  weight: number;
}

/**
 * What it costs to cover each kind of thing. A rank corner never; the sender's own plaque only lightly,
 * since a bubble on your own nameplate still reads as yours; someone else's more, as it would look like theirs.
 */
export const COVER = { corner: 100, button: 20, plaque: 12, own: 6, message: 4, tag: 2 } as const;

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), Math.max(lo, hi));

/** Half a rectangular bubble's size: a chat preview, wider than it's tall. Taunts' bubbles are round. */
export interface Half {
  x: number;
  y: number;
}

/**
 * A bubble at (x, y) overlaps this rectangle. Grazing a plaque's edge doesn't count; a rank corner gets no
 * such allowance. A round one (a taunt's) by its radius, a rectangular one (a chat preview's) by its sides.
 */
function meets(x: number, y: number, o: Obstacle, half: Half | null): boolean {
  const graze = o.weight >= COVER.corner ? 0 : GRAZE;
  if (!half) return Math.hypot(clamp(x, o.left, o.right) - x, clamp(y, o.top, o.bottom) - y) < BUBBLE_R - graze;
  const w = Math.min(x + half.x, o.right) - Math.max(x - half.x, o.left);
  const h = Math.min(y + half.y, o.bottom) - Math.max(y - half.y, o.top);
  return w > graze && h > graze;
}

/** Whether a bubble centred here covers any of a rank corner (a round one, or a rectangle of this half-size). */
export const covers = (x: number, y: number, corner: Rect, half: Half | null): boolean => {
  const { left, top, right, bottom } = corner;
  return meets(x, y, { left, top, right, bottom, weight: COVER.corner }, half);
};

/**
 * Beside an avatar, just clear of it: of sixteen spots around it, the one that covers the least, leaning
 * towards the middle of the table, and always whole inside `bounds` (the table, unless told otherwise).
 * Sideways the top seats sit 6px from the top of the screen, and upright your own plaque is at the bottom,
 * so above or outwards would leave the screen; a flat plaque's name runs beside the avatar; and the trick's
 * rank corners must always show. `ux` and `uy` say which way it went (a unit vector), so the bubble can
 * grow out of the avatar. `half` makes it a rectangle of that half-size (a chat preview) instead of a taunt's
 * round bubble, and `cost` says what the chosen spot covers (COVER.corner or more: a rank corner).
 */
export function beside(
  a: Spot,
  box: Box,
  avoid: readonly Obstacle[] = [],
  bounds: Rect = { left: 0, top: 0, right: box.width, bottom: box.height },
  half: Half | null = null,
): { x: number; y: number; ux: number; uy: number; cost: number } {
  const hx = half?.x ?? BUBBLE_R;
  const hy = half?.y ?? BUBBLE_R;
  const dx = box.width / 2 - a.x;
  const dy = box.height / 2 - a.y;
  const len = Math.hypot(dx, dy) || 1;
  const inward = Math.atan2(dy / len, dx / len);
  // How far the bubble reaches back towards the avatar from its centre, along the line between them: a round
  // one's radius, or a rectangle's furthest corner that way, so none of it lands on the avatar.
  const reach = (ux: number, uy: number) => (half ? hx * Math.abs(ux) + hy * Math.abs(uy) : BUBBLE_R);
  let best: { x: number; y: number; ux: number; uy: number; cost: number } | null = null;
  let least = Infinity;
  // Straight in first, then round both ways a sixteenth of a turn at a time, so a tie goes to the more inward.
  for (let k = 0; k < 16; k++) {
    const step = Math.ceil(k / 2) * (k % 2 ? 1 : -1);
    const ux = Math.cos(inward + (step * Math.PI) / 8);
    const uy = Math.sin(inward + (step * Math.PI) / 8);
    const d = a.size / 2 + reach(ux, uy) + GAP;
    const x = a.x + ux * d;
    const y = a.y + uy * d;
    if (x - hx < bounds.left || y - hy < bounds.top || x + hx > bounds.right || y + hy > bounds.bottom) continue;
    let covered = 0;
    for (const o of avoid) if (meets(x, y, o, half)) covered += o.weight;
    const cost = Math.abs(step) * 0.75 + covered;
    if (cost < least) [least, best] = [cost, { x, y, ux, uy, cost: covered }];
  }
  if (best) return best;
  // Nowhere fits (a table smaller than any phone's): inwards, kept on the table.
  const d = a.size / 2 + reach(dx / len, dy / len) + GAP;
  const x = clamp(a.x + (dx / len) * d, hx, box.width - hx);
  const y = clamp(a.y + (dy / len) * d, hy, box.height - hy);
  return { x, y, ux: dx / len, uy: dy / len, cost: avoid.reduce((c, o) => c + (meets(x, y, o, half) ? o.weight : 0), 0) };
}

// ----- Throws (Phase 5a): a lob from the thrower's avatar onto the target's, where it sticks for a moment.

/**
 * How each throw flies. Times in ms: in the air, then stuck on the target's avatar, then sliding off it.
 * `move` names its turn in the air (TauntLayer's keyframes), `turns` how many whole turns it spins (whole,
 * so it lands the right way up), `lift` how high it lobs against a full throw, and `splat` whether it
 * squashes as it lands. A throw with no entry flies like the tomato.
 * Each sticks for whatever its flight and slide leave of TAUNT_SHOW_MS, so they're all up as long as an emote.
 */
export interface Flight {
  fly: number;
  stick: number;
  off: number;
  move: 'tumble' | 'frisbee' | 'flop' | 'sway';
  turns: number;
  lift: number;
  splat: boolean;
}

const OFF = 350;
const stick = (fly: number) => TAUNT_SHOW_MS - fly - OFF;

export const FLIGHTS = {
  // End over end.
  tomato: { fly: 850, stick: stick(850), off: OFF, move: 'tumble', turns: 2, lift: 1, splat: true },
  // Floats on a lower, slower lob with a gentle sway, and lands softly, tilted.
  rose: { fly: 1000, stick: stick(1000), off: OFF, move: 'sway', turns: 0, lift: 0.6, splat: false },
  // Flips over and back, wiggling.
  fish: { fly: 800, stick: stick(800), off: OFF, move: 'flop', turns: 0, lift: 1, splat: true },
  // Spins flat like a frisbee, then turns to face its target.
  pie: { fly: 900, stick: stick(900), off: OFF, move: 'frisbee', turns: 2, lift: 1, splat: true },
} satisfies Record<string, Flight>;

export const flightOf = (id: string): Flight => (FLIGHTS as Record<string, Flight | undefined>)[id] ?? FLIGHTS.tomato;

/** The latest any throw lands after it starts, so a cat that's hit can answer after the impact (chatter.ts). */
export const THROW_LANDS_MS = Math.max(...Object.values(FLIGHTS).map((f) => f.fly));
/** When /dev/phones checks the table with throws up: every one has landed and finished squashing (TauntLayer's
 *  0.3s), and still sticks a while. A function, so the taunts' layer can leave it out. */
export const throwsStuckMs = () => THROW_LANDS_MS + 350;

/** The square a throw is drawn in, at its largest (TauntLayer's .up): it only ever scales down, as scaling up blurs it. */
export const THROW_PX = 38;
/** How big it starts, at the thrower's avatar. */
export const LAUNCH = 0.5;
/** Stuck, against the avatar and its ring. Squashed (TauntLayer's 1.25), an emoji laid out 1.37 times as wide
 *  as its font size (Windows' emoji font) is still no wider than the avatar and its ring, so it can't reach
 *  your hand's rank corners beside your own. A drawing stays inside its square, so it's narrower still. */
export const STUCK = 0.58;
/** How far a spinning emoji's box reaches from its centre, against its size (measured in Chrome on Windows),
 *  so at the top of a lob near the arena's side it can't widen the page. */
const REACH = 1;
/** The highest a full lob rises; a short one rises 20px plus a quarter of its length. */
const LOB = 90;

/**
 * A throw's lob from one avatar's centre to another's. It travels in a straight line at a steady pace while
 * it rises and falls on a parabola: `h` above that line at the halfway point (below it, if negative). Its
 * true peak never goes higher than TOP, and where there's next to no room above (two top seats held
 * sideways, with the screen's edge just over them) it dips instead. `launch`, `peak` and `land` are its
 * scale at the start, the top of the lob and stuck on the target, against THROW_PX; `width` is the arena's.
 */
export function lob(from: Spot, to: Spot, width: number, lift = 1): { h: number; launch: number; peak: number; land: number } {
  const want = lift * Math.min(LOB, 20 + Math.hypot(to.x - from.x, to.y - from.y) / 4);
  // Ends a and c below the highest it may go have room for a parabola (√a + √c)² / 4 high at the halfway point.
  const top = Math.min(TOP, from.y, to.y);
  const room = (Math.sqrt(from.y - top) + Math.sqrt(to.y - top)) ** 2 / 4;
  // Half a lob still reads as one; with less room than that, a dip does better than a flat line.
  const h = room >= want / 2 ? Math.min(want, room) : -want;
  const land = Math.min(0.8, (STUCK * to.size) / THROW_PX);
  // Nearer the viewer the higher it goes, but never so big at the top that it reaches past the arena's sides.
  const mx = (from.x + to.x) / 2;
  const peak = clamp(LAUNCH + ((1 - LAUNCH) * Math.abs(h)) / LOB, land, Math.min(1, Math.min(mx, width - mx) / (REACH * THROW_PX)));
  return { h, launch: LAUNCH, peak, land };
}

/** Where a lob is at time t (0 to 1): what TauntLayer's keyframes draw, for the tests. */
export function lobAt(from: Spot, to: Spot, h: number, t: number): [number, number] {
  return [from.x + (to.x - from.x) * t, from.y + (to.y - from.y) * t - 4 * h * t * (1 - t)];
}
