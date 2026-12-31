import type { DominoRules, DominoScoring, Place, Placed, Tile } from './types';

/**
 * The tiles on the table: where a tile can go, what the open ends add up to and what that pays. The browser
 * uses this too, to show your own tile the moment it's tapped, so nothing here knows about hands or cats.
 */

/** How many tiles of a double-six set carry any one number. */
const PER_NUMBER = 7;

export const isTile = (value: unknown): value is Tile => typeof value === 'string' && /^[0-6]{2}$/.test(value) && value[0] <= value[1];
/** The number on a tile's smaller half (0) or larger half (1). */
export const half = (tile: Tile, which: number): number => tile.charCodeAt(which) - 48;
export const isDouble = (tile: Tile): boolean => tile[0] === tile[1];
export const tilePips = (tile: Tile): number => half(tile, 0) + half(tile, 1);
export const fits = (tile: Tile, pip: number): boolean => half(tile, 0) === pip || half(tile, 1) === pip;

/** Tiles each at the start: what the host asked for, cut to what 28 can give. That may leave nothing to draw. */
export function tilesEach(rules: DominoRules, players: number): number {
  const asked = rules.tiles === 'auto' ? (players === 2 ? 7 : 5) : rules.tiles;
  return Math.min(asked, Math.floor(28 / players));
}

/** All 28 tiles, 00 to 66. */
export function fullSet(): Tile[] {
  const set: Tile[] = [];
  for (let a = 0; a <= 6; a++) for (let b = a; b <= 6; b++) set.push(`${a}${b}`);
  return set;
}

/** Whether the tile at `at` can be built on in all four directions. */
export function isSpinner(line: readonly Placed[], at: number, spinner: DominoRules['spinner']): boolean {
  if (spinner === 'none' || !isDouble(line[at].tile)) return false;
  return spinner === 'every' || line.findIndex((p) => isDouble(p.tile)) === at;
}

const ENDS: readonly number[] = [0, 1];
const TIPS: readonly number[] = [2, 3];
const ALL_FOUR: readonly number[] = [0, 1, 2, 3];

/**
 * The ways out of a tile that this game ever lets anybody play on. As the family plays, the first double has all
 * four, and any double after it goes down sideways and is played on only from its two tips, so the line splits there.
 */
export function waysOut(line: readonly Placed[], at: number, spinner: DominoRules['spinner']): readonly number[] {
  if (spinner === 'none' || !isDouble(line[at].tile)) return ENDS;
  return isSpinner(line, at, spinner) ? ALL_FOUR : TIPS;
}

/** For each tile, the ways out already used, one bit each. */
function usedExits(line: readonly Placed[]): number[] {
  // The opening tile was played against nothing, so its `entry` uses nothing up.
  const used = line.map((p) => (p.on < 0 ? 0 : 1 << p.entry));
  for (const p of line) if (p.on >= 0) used[p.on] |= 1 << p.exit;
  return used;
}

const SIDES = 0b11;

/** Everywhere a tile can go, oldest tile first. Empty before the first tile. */
export function openPlaces(line: readonly Placed[], spinner: DominoRules['spinner']): Place[] {
  const open: Place[] = [];
  const used = usedExits(line);
  for (let on = 0; on < line.length; on++) {
    const ways = waysOut(line, on, spinner);
    const covered = (used[on] & SIDES) === SIDES;
    // Played on from its far side, as the game first allowed, in a hand begun back then: it's done.
    if (ways === TIPS && covered) continue;
    for (const exit of ways) {
      // A spinner's tips open only once both its long sides are covered.
      if (used[on] & (1 << exit) || (ways === ALL_FOUR && exit > 1 && !covered)) continue;
      // A double's four ways out all show the same number.
      open.push({ on, exit, pip: half(line[on].tile, exit & 1) });
    }
  }
  return open;
}

/**
 * What the open ends add up to. A double whose tips can be played on counts each half until that tip is. One that
 * can't counts both halves while either long side is uncovered, and nothing after that.
 */
export function openTotal(line: readonly Placed[], spinner: DominoRules['spinner']): number {
  let total = 0;
  const used = usedExits(line);
  for (let at = 0; at < line.length; at++) {
    const { tile } = line[at];
    const ways = waysOut(line, at, spinner);
    const covered = (used[at] & SIDES) === SIDES;
    // No tips to play on, or no longer: see openPlaces.
    if (isDouble(tile) && (ways === ENDS || (ways === TIPS && covered))) total += covered ? 0 : tilePips(tile);
    // A double's two tips, or an ordinary tile's two halves.
    else for (const exit of ways.slice(-2)) if (!(used[at] & (1 << exit))) total += half(tile, exit & 1);
  }
  return total;
}

/** Whether a total pays twice over: a multiple of both three and five, in the family's game. */
export const paysDouble = (total: number, scoring: DominoScoring): boolean => scoring === 'both' && total > 0 && total % 15 === 0;

/** What a total pays whoever made it. */
export function payout(total: number, scoring: DominoScoring): number {
  if (paysDouble(total, scoring)) return total * 2;
  const pays = (scoring !== 'fives' && total % 3 === 0) || (scoring !== 'threes' && total % 5 === 0);
  return pays && scoring !== 'none' ? total : 0;
}

/** Where a tile may go, out of the open places. On an empty table that's the middle, whatever the tile. */
export function placesFor(tile: Tile, line: readonly Placed[], open: readonly Place[]): Place[] {
  if (!line.length) return [{ on: -1, exit: 0, pip: -1 }];
  return open.filter((place) => fits(tile, place.pip));
}

/** The line with one more tile, what its ends then add up to, and what the play scored. The place must be one the tile fits. */
export function withTile(
  line: readonly Placed[],
  seat: number,
  tile: Tile,
  { on, exit, pip }: Place,
  { scoring, spinner }: Pick<DominoRules, 'scoring' | 'spinner'>,
): { line: Placed[]; total: number; points: number } {
  // A double always goes in by side 0, an ordinary tile by whichever half matches. The opening tile has no way in.
  const entry = on < 0 ? -1 : half(tile, 0) === pip ? 0 : 1;
  const placed: Placed = { tile, seat, on, exit, entry, points: 0 };
  const next = [...line, placed];
  const total = openTotal(next, spinner);
  placed.points = payout(total, scoring);
  return { line: next, total, points: placed.points };
}

/** Whether every open number has all seven of its tiles on the table, so no tile anywhere can ever fit. */
export function usedUp(line: readonly Placed[], open: readonly Place[]): boolean {
  return open.length > 0 && open.every(({ pip }) => line.filter((p) => fits(p.tile, pip)).length === PER_NUMBER);
}
