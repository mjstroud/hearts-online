import type { Component } from 'svelte';
import type { ChatControls, ChatShow } from '../../lib/chat-client';
import type { TauntShow } from '../../lib/taunt-client';
import type { GameAction, GameView } from '../../lib/types';

/** The last hand's public result, whichever game it is. */
export type Round = NonNullable<GameView['round']>;

/** What the shell hands a game's table. One object, passed on whole to the frame round it. */
export interface TableUi {
  view: GameView;
  act: (a: GameAction) => Promise<boolean>;
  /** A move is on its way, or the table is a picture of a hand that's over. */
  busy: boolean;
  /** The hand on the felt has just ended with this result, and the next one waits underneath. */
  ended: Round | null;
  notify: boolean;
  toggleNotify: () => void;
  /** When the move timer runs out, on this device's clock (null = no timer running). */
  clockEndsAt: number | null;
  onShowResult: () => void;
  tauntFeed: TauntShow[];
  tauntCooldown: number;
  sendTaunt: (taunt: string, to: number | null) => void;
  tauntShown: (from: number) => void;
  chat: ChatControls;
  chatFeed: ChatShow[];
}

/** What a game brings to the shell: its table, its result, and how its own moves look before the server answers. */
export interface Kit {
  Table: Component<{ ui: TableUi }>;
  /** The middle of the end-of-hand dialog. */
  Result: Component<{ view: GameView; round: Round; names: string[] }>;
  /** Your own move, shown at once. null when it can't be guessed. */
  predict: (view: GameView, move: unknown) => GameView | null;
  /** The board as it stood when the hand ended, from the last one this tab saw. null if it missed too much. */
  finish: (before: GameView, round: Round) => GameView | null;
  /** How long the finished board stays up before the result. */
  holdMs: number;
  /** "Trick" or "tile" words for the alert when it's your turn. */
  alert: string;
}
