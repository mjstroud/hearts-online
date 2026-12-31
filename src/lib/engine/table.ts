/**
 * What every game that isn't Hearts has in common: the shape of a running game, and the interface its
 * rules sit behind. The server (src/lib/server/games.ts) runs seats, turns, the move clock, the cats,
 * Keep playing and undo through this, and never looks inside a hand.
 */
import type { Rng } from './cards';
import type { OtherKind } from '../kinds';
import type { TableEvent } from './table-events';

/** A finished hand as it's stored. Each game adds its own facts. */
export interface RoundRecord {
  number: number;
  numPlayers: number;
  /** What each seat scored in it. Partners each get their team's score. */
  scores: number[];
  /** Who sat where, by user id. The server fills it in. */
  players?: number[];
}

/** A running game. Hearts' GameState has the same shape, so the shared code reads either. */
export interface TableState<H extends { number: number } = { number: number }, R extends RoundRecord = RoundRecord> {
  numPlayers: number;
  hand: H | null;
  /** Totals by seat after the last finished hand. Points made during a hand stay in the hand until it ends. */
  scores: number[];
  handsPlayed: number;
  lastHand: R | null;
  over: boolean;
  /** The host asked to end the game once the hand in progress is finished. */
  endAfterHand?: boolean;
  /** Seats a cat is sitting in for, after their person ran out of time. */
  autopilot?: boolean[];
  /** Move-timer bookkeeping (server-side). */
  turnKey?: string;
  turnSince?: number;
  /** This finished game's rematch (server-side). */
  rematchId?: string;
  /** Each "Keep playing" (server-side). */
  extensions?: { afterHand: number; from: number | null; to: number | null; at: number }[];
}

export interface MoveContext<Rules> {
  rules: Rules;
  /** The score that wins. Euchre is over after a hand in which somebody reaches it, Dominoes on the spot. null is no limit. */
  scoreLimit: number | null;
  rng: Rng;
}

export interface MoveResult<R extends RoundRecord = RoundRecord> {
  /** The hand this move finished, or null. The next one is dealt in the same call unless the game is over. */
  completed: R | null;
  gameOver: boolean;
  /** What the table just saw, for the cats' chatter: from face-up things only, never a hidden card or tile. */
  events: TableEvent[];
}

/**
 * How long to wait before the server's next move: `move` the usual pause, `closed` a longer one because
 * something just finished that people want to see (a trick), `dealt` longest, as a new hand was just dealt
 * and the last one's result is on everyone's screen.
 */
export type Pace = 'move' | 'closed' | 'dealt';

/**
 * One game's rules. `S` its saved state, `M` a move, `B` what one seat may see, `R` a stored hand, `Sum`
 * the public end-of-hand summary, `Rules` its house rules.
 *
 * `move` changes the state in place and throws RuleError, before changing anything, for a move that isn't
 * allowed. Everything saved must survive JSON. No loop may depend on input to end: one process runs every table.
 */
export interface Engine<
  S extends TableState<any, any> = TableState<any, any>,
  M = unknown,
  B = unknown,
  R extends RoundRecord = RoundRecord,
  Sum = unknown,
  Rules = unknown,
> {
  kind: OtherKind;
  /** House rules from anything (stored JSON, a form): odd values become the default. */
  normalizeRules(input: unknown): Rules;
  /** Whether some house rules sent as JSON are all known and well formed. Leaving some out is fine. */
  checkRules(input: unknown): boolean;
  newGame(numPlayers: number, rules: Rules, rng: Rng): S;
  /** Deal the next hand of a finished game that's being kept going. */
  dealOn(state: S, rules: Rules, rng: Rng): void;
  /** `move` comes straight from a browser: check all of it. */
  move(state: S, seat: number, move: unknown, ctx: MoveContext<Rules>): MoveResult<R>;
  seatsToAct(state: S): number[];
  /** Changes whenever the turn really moves on, so the move timer restarts only then. '' when nobody's on turn. */
  turnKey(state: S): string;
  /** Whether anything has been played or bid in the hand in progress. */
  started(state: S): boolean;
  pace(state: S): Pace;
  /**
   * The move the server makes by itself for whoever is on turn, person or cat, because there's nothing to
   * decide and making it gives nothing away. null most of the time.
   */
  forced(state: S, rules: Rules): M | null;
  /** Whether this seat's card or tile is down already: a tap that landed just after it played itself, or a cat played it. */
  isDown(state: S, seat: number, move: unknown): boolean;
  /** A cat's move, worked out from nothing but what its own seat may see. */
  botMove(board: B, rules: Rules, rng: Rng): M;
  /** What one seat may see (null: somebody without a seat). null between games. */
  board(state: S, seat: number | null, rules: Rules): B | null;
  /** The same board as a browser is sent it, when it's worth packing smaller. */
  pack?(board: B): unknown;
  /** Each seat's total as the table sees it now, points made in the hand in progress included. */
  totals(state: S): number[];
  /** The public result of a finished hand. */
  summary(record: R): Sum;
  /** Every hand, for the owner of a playtest table only. */
  reveal(state: S): string[][];
  /** Seats that share a score, or null when it's everyone for themselves. */
  teams(rules: Rules, numPlayers: number): number[][] | null;
}

/** A new game's fields, before its first hand. */
export function emptyTable(numPlayers: number) {
  return { numPlayers, hand: null, scores: Array.from({ length: numPlayers }, () => 0), handsPlayed: 0, lastHand: null, over: false };
}

/**
 * Score a finished hand and say whether that ends the game: somebody reached the limit, or the host asked
 * for this hand to be the last. A game that can be won in the middle of a hand (Dominoes) cuts the hand short
 * there and scores what there was. When the game goes on, the caller deals the next hand.
 */
export function scoreRound<R extends RoundRecord>(state: TableState<any, R>, record: R, scoreLimit: number | null): boolean {
  state.scores = state.scores.map((total, seat) => total + record.scores[seat]);
  state.handsPlayed += 1;
  state.lastHand = record;
  const done = (scoreLimit !== null && Math.max(...state.scores) >= scoreLimit) || !!state.endAfterHand;
  if (done) {
    state.over = true;
    state.hand = null;
  }
  return done;
}
