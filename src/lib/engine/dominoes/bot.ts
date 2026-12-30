import type { Rng } from '../cards';
import { fits, fullSet, half, openPlaces, tilePips, withTile } from './line';
import type { DominoBoard, DominoMove, DominoRules, Place, Placed, Tile } from './types';

/** A simple, sensible computer player. It sees one seat's board and nothing else. */

interface Option {
  tile: Tile;
  place: Place;
  line: Placed[];
  points: number;
}

/** What each thing is worth in points when two plays score the same. Settled by playing the cats against each other. */
const SHED_PIP = 0.6;
const KEEP_NUMBER = 1.5;
const KEEP_PLAYABLE = 1;

const NUMBERS = [0, 1, 2, 3, 4, 5, 6];
const ALL_TILES: readonly Tile[] = fullSet();

/** Numbers a seat can't be holding: it passed on them, and nobody picks up a tile after a pass. */
function lacks(board: DominoBoard, seat: number, rules: DominoRules): Set<number> {
  const at = board.recent.findLastIndex((a) => a.type === 'pass' && a.seat === seat);
  if (at < 0) return new Set();
  const since = board.recent.slice(at + 1).filter((a) => a.type === 'play').length;
  const then = board.line.slice(0, board.line.length - since);
  return new Set(openPlaces(then, rules.spinner).map((p) => p.pip));
}

/** The points the next seat can expect from its best answer to a play, going by the tiles nobody has seen. */
function answer(option: Option, unseen: readonly Tile[], held: number, next: number, rules: DominoRules): number {
  if (rules.scoring === 'none' || !unseen.length) return 0;
  const open = openPlaces(option.line, rules.spinner);
  const best = unseen.map((tile) => {
    let most = 0;
    for (const place of open) {
      if (fits(tile, place.pip)) most = Math.max(most, withTile(option.line, next, tile, place, rules.scoring).points);
    }
    return most;
  });
  // Each unseen tile is as likely as any other to be theirs. They'd play the best one they hold.
  const chance = Math.min(1, held / unseen.length);
  let none = 1;
  let expected = 0;
  for (const points of best.sort((a, b) => b - a)) {
    expected += points * chance * none;
    none *= 1 - chance;
  }
  return expected;
}

/** The play that scores most. Between equals: shed heavy tiles, keep a spread of numbers, and leave the next seat little. */
export function chooseDominoMove(board: DominoBoard, rules: DominoRules, rng: Rng): DominoMove {
  if (!board.legal.length) {
    if (!board.stuck) throw new Error('Bot is not on turn');
    return { type: board.stuck };
  }
  const options: Option[] = board.legal.flatMap(({ tile, places }) =>
    places.map((place) => ({ tile, place, ...withTile(board.line, board.turn, tile, place, rules.scoring) })),
  );
  const most = Math.max(...options.map((o) => o.points));
  let best = options.filter((o) => o.points === most);

  if (best.length > 1) {
    // With partners the next seat is always an opponent, so holding it back never costs our own side.
    const next = (board.turn + 1) % board.counts.length;
    const lacking = lacks(board, next, rules);
    const seen = new Set([...board.line.map((p) => p.tile), ...board.myHand]);
    const unseen = ALL_TILES.filter((t) => !seen.has(t) && !lacking.has(half(t, 0)) && !lacking.has(half(t, 1)));
    const values = best.map((option) => {
      const rest = board.myHand.filter((t) => t !== option.tile);
      const open = openPlaces(option.line, rules.spinner);
      return (
        tilePips(option.tile) * SHED_PIP +
        NUMBERS.filter((n) => rest.some((t) => fits(t, n))).length * KEEP_NUMBER +
        rest.filter((t) => open.some((p) => fits(t, p.pip))).length * KEEP_PLAYABLE -
        answer(option, unseen, board.counts[next], next, rules)
      );
    });
    const top = Math.max(...values);
    best = best.filter((_, i) => values[i] === top);
  }
  const { tile, place } = best[best.length > 1 ? rng(best.length) : 0];
  return { type: 'play', tile, on: place.on, exit: place.exit };
}
