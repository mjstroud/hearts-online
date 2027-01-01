/** What the browser works out for itself at a Dominoes table: your own tile shown at once, and the line's last tile. */
import { openPlaces, withTile } from './engine/dominoes/line';
import type { DominoAct, DominoBoard, DominoMove, DominoRules, DominoSummary, Place, Tile } from './engine/dominoes/types';
import { type DominoWire, packBoard, unpackBoard } from './engine/dominoes/wire';
import type { Line } from './say.svelte';
import type { GameView } from './types';

const rulesOf = (view: GameView) => view.rules as DominoRules;

/** Unpacked once for each board that arrives: the table asks for it many times over. */
const unpacked = new WeakMap<DominoWire, DominoBoard>();
export function dominoBoard({ board }: GameView): DominoBoard | null {
  if (board?.kind !== 'dominoes') return null;
  let full = unpacked.get(board);
  if (!full) unpacked.set(board, (full = unpackBoard(board)));
  return full;
}

const samePlace = (a: Place, b: Pick<Place, 'on' | 'exit'>) => a.on === b.on && a.exit === b.exit;

/** The board with one more tile down, whoever plays it. */
function laid(board: DominoBoard, seat: number, tile: Tile, place: Place, rules: DominoRules): DominoBoard {
  const { line, total, points } = withTile(board.line, seat, tile, place, rules);
  const act: DominoAct = { type: 'play', seat, tile, on: place.on, exit: place.exit, points, total };
  return {
    ...board,
    line,
    total,
    open: openPlaces(line, rules.spinner),
    myHand: board.myHand.filter((t) => t !== tile),
    legal: [],
    stuck: null,
    drew: [],
    counts: board.counts.map((c, s) => (s === seat ? c - 1 : c)),
    points: board.points.map((p, s) => (s === seat ? p + points : p)),
    recent: [...board.recent, act].slice(-board.counts.length),
  };
}

/** Points shown on everyone's plaque: partners share them. */
const paid = (view: GameView, seat: number, points: number) =>
  points
    ? view.players.map((p) => (p.seat === seat || view.teams?.some((t) => t.includes(p.seat) && t.includes(seat)) ? { ...p, score: p.score + points } : p))
    : view.players;

/** Everyone's total as a hand ended. The ends score as they're made, so a later look has to leave out the hand in play. */
export function totalsAfter(view: GameView, hand: number): number[] {
  const board = dominoBoard(view);
  const now = board && board.handNumber > hand ? board.points : [];
  const mates = (seat: number) => view.teams?.find((t) => t.includes(seat)) ?? [seat];
  return view.players.map((p) => p.score - mates(p.seat).reduce((sum, seat) => sum + (now[seat] ?? 0), 0));
}

/** Your own tile, shown the moment it's tapped. A draw can't be guessed: only the server knows the tiles. */
export function predictDominoes(view: GameView, input: unknown): GameView | null {
  const board = dominoBoard(view);
  const move = input as DominoMove;
  const seat = view.me.seat;
  if (!board || seat === null || board.turn !== seat || move.type !== 'play') return null;
  const place = board.legal.find((l) => l.tile === move.tile)?.places.find((p) => samePlace(p, move));
  if (!place) return null;
  const next = laid(board, seat, move.tile, place, rulesOf(view));
  const players = paid(view, seat, next.points[seat] - board.points[seat]);
  const limit = view.settings.scoreLimit;
  // Your last tile ends the hand, and reaching the limit ends the game, so nobody is waited for until the
  // server says what's next.
  const done = !next.myHand.length || (limit !== null && players.some((p) => p.score >= limit));
  const turn = done ? seat : (seat + 1) % view.players.length;
  return {
    ...view,
    players,
    board: packBoard({ ...next, turn }),
    toAct: done ? [] : [turn],
    yourTurn: false,
    moveClock: null,
  };
}

/** The table as the hand ended, from the last view of it: with the last tile down, if somebody else played it. */
export function finishDominoes(before: GameView, round: NonNullable<GameView['round']>): GameView | null {
  const board = dominoBoard(before);
  if (!board || board.handNumber !== round.number) return null;
  const { last } = round as DominoSummary;
  const done = (b: DominoBoard, players = before.players): GameView => ({
    ...before,
    players,
    board: packBoard({ ...b, legal: [], stuck: null }),
    toAct: [],
    yourTurn: false,
    moveClock: null,
  });
  if (!last || board.line.some((p) => p.tile === last.tile)) return done(board);
  // More than one tile behind (a reconnect): the picture would be missing some.
  if (board.turn !== last.seat) return null;
  const place = last.on < 0 ? { on: -1, exit: 0, pip: -1 } : board.open.find((p) => samePlace(p, last));
  if (!place) return null;
  return done(laid(board, last.seat, last.tile, place, rulesOf(before)), paid(before, last.seat, last.points));
}

/** Whether a move was taken back: refused, lost on the way, or undone in a playtest. */
export const wentBack = (prev: DominoBoard, next: DominoBoard) => next.line.length < prev.line.length || next.boneyard > prev.boneyard;

/** What was done between two boards in a row, if anything: the server's word on your own tile is no news. */
function newAct(prev: DominoBoard | null, next: DominoBoard): DominoAct | null {
  const act = next.recent.at(-1);
  if (!act || !prev || prev.handNumber !== next.handNumber || wentBack(prev, next)) return null;
  // With nothing put down or drawn, only a pass is news. Anything else is an old move, back on top after an undo.
  const still = prev.line.length === next.line.length && prev.boneyard === next.boneyard;
  if (still && (act.type !== 'pass' || JSON.stringify(prev.recent.at(-1)) === JSON.stringify(act))) return null;
  return act;
}

/** The tile that just scored and what it made, for the points that pop up off it. */
export function justScored(prev: DominoBoard | null, next: DominoBoard): { tile: Tile; points: number } | null {
  const act = newAct(prev, next);
  return act?.type === 'play' && act.points ? { tile: act.tile, points: act.points } : null;
}

/** What to say about what just happened, from two boards in a row. Newest last. */
export function dominoLines(prev: DominoBoard | null, next: DominoBoard, nameOf: (seat: number) => string, me: number | null): Line[] {
  const act = newAct(prev, next);
  if (!act) return [];
  const you = act.seat === me;
  const name = nameOf(act.seat);
  if (act.type === 'play') {
    // One line for each play, however much it did, or a table of quick cats falls behind itself.
    const left = next.counts[act.seat];
    const s = you ? '' : 's';
    const out = `go${you ? '' : 'es'} out`;
    if (act.points) {
      const more = !left ? ` and ${out}` : left === 1 ? ', one tile left' : act.points > act.total ? `, double for ${act.total}` : '';
      return [{ name, post: ` score${s} ${act.points}${more}` }];
    }
    return left > 1 ? [] : [{ name, post: left ? ` ${you ? 'have' : 'has'} one tile left` : ` ${out}` }];
  }
  // The line above your hand tells you about your own.
  if (act.type === 'draw') return you ? [] : [{ name, post: ` draws ${act.count}` }];
  return [{ name, post: ' can’t go' }];
}
