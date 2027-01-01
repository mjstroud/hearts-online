import type { RoundRecord, TableState } from '../table';

/** A tile as two digits, the smaller first: "36" is the 3-6, "55" the double five. */
export type Tile = string;

/** What the open ends pay. `both` is the family's game: multiples of three and of five, double for multiples of 15. */
export type DominoScoring = 'both' | 'fives' | 'threes' | 'none';

export interface DominoRules {
  scoring: DominoScoring;
  /**
   * Which doubles can be built on in all four directions. With `first`, as the family plays, any double after it is
   * built on only from its two tips. With `none`, only from its far side.
   */
  spinner: 'first' | 'every' | 'none';
  /** Stuck: just pass, as the family plays, or draw until you can play (true). */
  draw: boolean;
  /** Tiles each at the start, or `auto`, the usual deal: 7. Fewer if 28 tiles don't stretch to it, so 5 for five players. */
  tiles: 'auto' | 5 | 6 | 7;
  /** The hand's winner scores the pips left in everyone else's hands. */
  leftovers: boolean;
  /** Four players as two pairs, sitting opposite each other. Ignored at any other table size. */
  teams: boolean;
}

export const DEFAULT_DOMINO_RULES: DominoRules = {
  scoring: 'both',
  spinner: 'first',
  draw: false,
  tiles: 'auto',
  leftovers: true,
  teams: false,
};

/**
 * One tile on the table. `on` is the place in `line` of the tile it was played against (-1 for the opening
 * tile) and `exit` which way out of that tile it took.
 *
 * Ways out of a tile: for an ordinary tile, 0 is its smaller half and 1 its larger. For a double, 0 and 1
 * are its two long sides, and 2 and 3 its two tips. `waysOut` in line.ts says which can be played on.
 * `entry` is the way in on this tile, in the same numbering, so that way is used up. A double is always
 * entered by side 0. The opening tile has no way in: -1.
 */
export interface Placed {
  tile: Tile;
  seat: number;
  on: number;
  exit: number;
  entry: number;
  /** What the play scored. */
  points: number;
}

/** Somewhere a tile can go: against `line[on]`, out of its `exit`, matching `pip`. */
export interface Place {
  on: number;
  exit: number;
  pip: number;
}

export type DominoMove =
  /** `on` -1 (and `exit` 0) opens the hand. */
  | { type: 'play'; tile: Tile; on: number; exit: number }
  /** Stuck: draws one tile after another until one can be played, or the boneyard is empty. */
  | { type: 'draw' }
  /** Stuck with nothing left to draw. */
  | { type: 'pass' };

/** What somebody did, in words the whole table may know: a draw says how many, never which. */
export type DominoAct =
  /** `on` and `exit` say where it went, as in Placed. */
  | { type: 'play'; seat: number; tile: Tile; on: number; exit: number; points: number; total: number }
  | { type: 'draw'; seat: number; count: number }
  | { type: 'pass'; seat: number };

export interface DominoHand {
  number: number;
  leader: number;
  turn: number;
  /** As dealt, for the record. */
  dealt: Tile[][];
  hands: Tile[][];
  /** Face down. The next one drawn is the last in the list. */
  boneyard: Tile[];
  line: Placed[];
  /** Scored during this hand, by seat. */
  points: number[];
  /** Everything done this hand, oldest first. */
  acts: DominoAct[];
}

export interface DominoRecord extends RoundRecord {
  leader: number;
  /** Somebody played their last tile, nobody could go on, or somebody reached the score limit, which ends the game there. */
  how: 'out' | 'blocked' | 'limit';
  /** Who went out, had the fewest pips left, or reached the limit. null: a tie. With partners, the seat, not the pair. */
  winner: number | null;
  /** Points made from the open ends, by the seat that made them (never shared between partners). */
  played: number[];
  /** The pips the hand's winner took from the others, 0 if none. */
  bonus: number;
  /** The tiles left in each hand, turned face up now. */
  left: Tile[][];
  dealt: Tile[][];
  /** Every play, draw and pass, oldest first. */
  acts: DominoAct[];
}

export type DominoState = TableState<DominoHand, DominoRecord>;

/** What one seat may see of a hand of dominoes. */
export interface DominoBoard {
  kind: 'dominoes';
  handNumber: number;
  /** Which seat this board was made for. null for somebody watching. */
  seat: number | null;
  turn: number;
  leader: number;
  line: Placed[];
  /** Everywhere a tile could go now, whoever holds it. Empty before the first tile. */
  open: Place[];
  /** What the open ends add up to. */
  total: number;
  myHand: Tile[];
  /** Your playable tiles with where each may go, on your turn only. On the opening lead, `places` is [{on: -1, exit: 0, pip: -1}]. */
  legal: { tile: Tile; places: Place[] }[];
  /** On your turn with nothing playable: what happens next. */
  stuck: 'draw' | 'pass' | null;
  /** Tiles in each hand. */
  counts: number[];
  boneyard: number;
  /** Scored so far this hand, by seat (partners not added together). */
  points: number[];
  /** The last few things done this hand, newest last: at most one round of the table. */
  recent: DominoAct[];
  /** The tiles you picked up in your last draw, until you next play. */
  drew: Tile[];
}

export interface DominoSummary {
  number: number;
  scores: number[];
  how: 'out' | 'blocked' | 'limit';
  winner: number | null;
  played: number[];
  bonus: number;
  left: Tile[][];
  /** Pips left in each hand. */
  pips: number[];
  /** The hand's last tile: who played it, and where. null if the hand ended on a draw. */
  last: { seat: number; tile: Tile; on: number; exit: number; points: number; total: number } | null;
}
