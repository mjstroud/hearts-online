import type { Card, Suit } from '../cards';
import type { Trick } from '../hand';
import type { RoundRecord, TableState } from '../table';

export interface EuchreRules {
  /** When everyone passes twice, the dealer has to name trump. Off: the hand is thrown in and the next dealer deals. */
  stickDealer: boolean;
}

export const DEFAULT_EUCHRE_RULES: EuchreRules = { stickDealer: false };

export type EuchreMove =
  /** First round: the turned-up card's suit is trump and the dealer picks it up (the dealer too). */
  | { type: 'order'; alone?: boolean }
  | { type: 'pass' }
  /** The dealer's card for the one picked up, face down. */
  | { type: 'discard'; card: Card }
  /** Second round: any suit but the one turned down. */
  | { type: 'call'; suit: Suit; alone?: boolean }
  | { type: 'play'; card: Card };

/** `order` is the first round, `call` the second. */
export type EuchrePhase = 'order' | 'discard' | 'call' | 'playing';

export interface Bid {
  seat: number;
  bid: 'pass' | 'order' | 'call';
  round: 1 | 2;
}

export interface EuchreHand {
  number: number;
  /** How many deals this hand number took: a thrown-in hand is dealt again under the same number. */
  deal: number;
  dealer: number;
  phase: EuchrePhase;
  turn: number;
  dealt: Card[][];
  hands: Card[][];
  /** The four cards left over. The first is turned up. The other three stay face down for good. */
  kitty: Card[];
  bids: Bid[];
  trump: Suit | null;
  maker: number | null;
  alone: boolean;
  /** Buried face down by the dealer. */
  discard: Card | null;
  tricks: Trick[];
  current: Trick | null;
}

export interface EuchreRecord extends RoundRecord {
  dealer: number;
  upCard: Card;
  /** Trump was made from the turned-up card (first round). */
  ordered: boolean;
  trump: Suit;
  maker: number;
  alone: boolean;
  bids: Bid[];
  dealt: Card[][];
  kitty: Card[];
  discard: Card | null;
  tricks: Trick[];
  /** Tricks by seat. */
  tricksWon: number[];
  /** What happened: the makers took 3 or 4, all five, all five alone, or fewer than 3. */
  result: 'made' | 'march' | 'alone' | 'euchred';
  /** The points, and either seat of the pair that got them. */
  points: number;
  winners: [number, number];
}

export type EuchreState = TableState<EuchreHand, EuchreRecord>;

/** What one seat may see of a hand of Euchre. */
export interface EuchreBoard {
  kind: 'euchre';
  handNumber: number;
  deal: number;
  seat: number | null;
  phase: EuchrePhase;
  dealer: number;
  turn: number;
  /** The turned-up card, for as long as it's on the table: until it's picked up, or turned down after the first round. */
  upCard: Card | null;
  /** The suit turned down after the first round. */
  turnedDown: Suit | null;
  /** The turned-up card once the dealer has taken it. Everyone saw it go. */
  pickedUp: Card | null;
  bids: Bid[];
  trump: Suit | null;
  maker: number | null;
  alone: boolean;
  /** The partner sitting out while someone goes alone. */
  out: number | null;
  /** Sorted, with trump together (both bowers in it) once there is one. */
  myHand: Card[];
  /** What you may play or discard now. */
  legal: Card[];
  /** What you may bid now, or null when it isn't yours to bid. */
  bid: { order: boolean; pass: boolean; suits: Suit[] } | null;
  handSizes: number[];
  current: Trick | null;
  lastTrick: Trick | null;
  /** 1 to 5 while playing. */
  trickNumber: number;
  /** By seat. */
  tricksWon: number[];
  /** Everyone passed twice on the deal before this one, so it was thrown in. */
  thrownIn: boolean;
}

export interface EuchreSummary {
  number: number;
  scores: number[];
  dealer: number;
  trump: Suit;
  maker: number;
  alone: boolean;
  tricksWon: number[];
  result: EuchreRecord['result'];
  points: number;
  winners: [number, number];
  finalTrick: Trick;
}
