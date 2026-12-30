import type { Card } from './engine/cards';
import type { DominoRules, DominoSummary } from './engine/dominoes/types';
import type { DominoWire } from './engine/dominoes/wire';
import type { EuchreBoard, EuchreRules, EuchreSummary } from './engine/euchre/types';
import type { PresetId } from './engine/presets';
import type { GameSettings } from './engine/rules';
import type { HandSummary, TableView } from './engine/view';
import type { GameKind } from './kinds';

export type GameStatus = 'lobby' | 'active' | 'finished';
/** `playtest` tables are solo sandboxes: just the owner and computer players, with dev tools. */
export type GameMode = 'normal' | 'playtest';
export type BotMode = 'auto' | 'manual';
export type BotSpeed = 'fast' | 'normal' | 'slow';

export interface DevSettings {
  botMode: BotMode;
  speed: BotSpeed;
}

export interface PlayerView {
  seat: number;
  userId: number;
  name: string;
  username: string;
  isBot: boolean;
  score: number;
  online: boolean;
  /** A computer player is sitting in for this person until they come back. */
  autopilot: boolean;
  /** Profile photo URL (from avatarSrc), or null for initials (a cat's emoji). Site admins add the cats' photos. */
  avatar: string | null;
  /** It's their birthday (birthday.ts): a party hat at the table. Left out on every other day. */
  birthday?: true;
}

/** Everything about the hand, revealed to the owner of a playtest table. */
export interface DevView extends DevSettings {
  hands: Card[][];
  crib: Card[];
  passes: (Card[] | null)[];
  /** Legal plays for every seat (only the seat on turn has any). */
  legal: Card[][];
  canUndo: boolean;
  passOptions: { offset: number; label: string }[];
}

/** The playtest owner's tools at any game but Hearts: everyone's hand, as that game writes its cards or tiles. */
export interface ToolsView extends DevSettings {
  hands: string[][];
  canUndo: boolean;
}

/** Everything one user's browser knows about a game. */
export interface GameView {
  id: string;
  name: string;
  status: GameStatus;
  mode: GameMode;
  ownerId: number;
  joinCode: string;
  settings: GameSettings;
  handsPlayed: number;
  players: PlayerView[];
  me: { userId: number; seat: number | null; isOwner: boolean };
  table: TableView | null;
  lastHand: HandSummary | null;
  /** Seats the game is waiting on. */
  toAct: number[];
  /** Seats with the lowest total. */
  leaders: number[];
  /** The host has asked to end the game when the current hand finishes. */
  endAfterHand: boolean;
  /** The move timer for the people on turn: ms left when this view was built, and the full allowance. */
  moveClock: { endsIn: number; seconds: number } | null;
  dev: DevView | null;
  version: number;
  updatedAt: number;
  /** The rematch of this finished game, if you have a seat at it. */
  rematchId: string | null;
  /** The table is waiting on you: your seat is on turn and the server isn't about to play it. */
  yourTurn: boolean;
  /** Your queued card for the trick in progress. Only ever in your own view. */
  premove: Card | null;
  // The rest is for every game but Hearts, which leaves them all out (and those games leave `table`,
  // `lastHand` and `dev` null).
  /** Which game this is. null: one this version of the site can't play. */
  kind?: GameKind | null;
  rules?: DominoRules | EuchreRules;
  /** Seats that share a score, or null when it's everyone for themselves. */
  teams?: number[][] | null;
  /** What your seat may see of the hand in progress. */
  board?: DominoWire | EuchreBoard | null;
  /** The last finished hand. `names` is by seat, only when somebody who played it has since been removed. */
  round?: ((DominoSummary | EuchreSummary) & { names?: string[] }) | null;
  tools?: ToolsView | null;
}

export type DevMove = { type: 'pass'; cards: Card[] } | { type: 'play'; card: Card };

export type GameAction =
  | { type: 'pass'; cards: Card[] }
  | { type: 'play'; card: Card }
  /** Your move at any game but Hearts (DominoMove or EuchreMove). Its own rules check it. */
  | { type: 'move'; move: unknown }
  | { type: 'start' }
  | { type: 'addBot' }
  | { type: 'removePlayer'; userId: number }
  | { type: 'leave' }
  | { type: 'shuffleSeats' }
  /** Host, in the waiting room of a game played in pairs: the next of the three ways to pair four people. */
  | { type: 'nextPartners' }
  /** Host only: hand the game to another person seated at it. Answers with the view, where you're no longer the host. */
  | { type: 'makeHost'; userId: number }
  /** Take your seat back from the computer player sitting in for you. */
  | { type: 'resume' }
  /**
   * Host of a finished game: deal on, with the totals carried over. `scoreLimit` is the new limit
   * (null for none; leave it out to keep the current one). `handsPlayed` is what your screen showed.
   */
  | { type: 'extend'; scoreLimit?: number | null; handsPlayed?: number }
  /** Host of a finished game: a waiting room with the same players, seats and settings. Answers with this game's view and its `rematchId`. */
  | { type: 'rematch' }
  /**
   * Queue a card to play the moment your turn arrives, or cancel with `card: null`. With a card,
   * `hand` (the hand number) and `trick` (1-based) are required: the trick your screen showed.
   */
  | { type: 'premove'; card: Card | null; hand?: number; trick?: number }
  /**
   * Host only: change the game's settings, like the settings page form. Answers with the view. `rules` are the
   * house rules of a game that isn't Hearts, and only count before the first deal.
   */
  | { type: 'settings'; settings: Partial<Record<keyof GameSettings, unknown>>; name?: string; rules?: unknown }
  // Playtest tools (owner of a playtest table only)
  /** `move` is that game's own move at any game but Hearts. */
  | { type: 'dev:act'; seat: number; move: DevMove }
  | { type: 'dev:ai'; scope: 'move' | 'trick' | 'hand'; /** For a single move: which seat (default: bots first). */ seat?: number }
  | { type: 'dev:bots'; botMode?: BotMode; speed?: BotSpeed }
  | { type: 'dev:undo' }
  | {
      type: 'dev:deal';
      preset: PresetId;
      seat?: number;
      /** For the custom preset: card lists per seat, and for the crib. */
      custom?: { hands: string[]; crib: string };
      /** null = the normal rotation for this hand number. */
      passOffset?: number | null;
    };

export interface GameListItem {
  id: string;
  name: string;
  status: GameStatus;
  mode: GameMode;
  /** Left out for Hearts. null: a game this version of the site can't play. */
  kind?: GameKind | null;
  /** Seats that share a score, when it's played in pairs. */
  teams?: number[][];
  isOwner: boolean;
  joinCode: string;
  handsPlayed: number;
  players: { name: string; isBot: boolean; score: number; isMe: boolean; avatar: string | null }[];
  yourTurn: boolean;
  waitingOn: string[];
  updatedAt: number;
}
