/**
 * Restaurant mode's check: one player's hand as the items on a diner receipt, and when the kitchen
 * calls "Order up!". Pure, and read only from the public hand summary (ground rule 7), so it can run
 * in any seat's browser. Only the lazy receipt (HandReceipt.svelte) and the tests import it.
 */
import type { Card } from './engine/cards';
import type { HandSummary } from './engine/view';

// Types only from the engine: a lazy chunk that shares cards.ts (rules.ts imports it too) splits it
// out of the game page's chunks into a file of its own, one more download for every player. The
// tests check these against scoreHand, which uses the real ones.
const QUEEN: Card = 'QS';
const JACK: Card = 'JD';
const JACK_VALUE = -10;
const MOON_VALUE = 26;
const SUN_VALUE = 52;
const isHeart = (c: Card) => c[1] === 'H';

export interface ReceiptLine {
  label: string;
  amount: number;
  /** On the side order: the crib, for whoever won it. */
  side?: boolean;
}

/** The label of the line that makes up any difference. A hand the engine played never needs one. */
export const ADJUSTMENT = 'Adjustment';

const heartsLabel = (n: number) => `${n === 1 ? 'Heart' : 'Hearts'} ×${n}`;

/**
 * The lines of one seat's check, which add up to its score for the hand exactly as scoreHand worked
 * it out. Cards from the crib are a side order of their own, so nothing is counted twice. In a Sun or
 * Moon the shooter's points come back off ("on the house") and everyone else pays the surcharge; the
 * J♦ still counts for whoever took it, as it does in scoreHand.
 */
export function receiptLines(s: HandSummary, seat: number): { lines: ReceiptLine[]; total: number } {
  const shooter = s.sun ?? s.moon;
  const lines: ReceiptLine[] = [];
  const add = (label: string, amount: number, side = false) => {
    if (amount) lines.push(side ? { label, amount, side } : { label, amount });
  };
  // Everyone but the shooter pays the surcharge in place of the points they took (none, in a shot).
  const items = shooter === null || seat === shooter;
  const order = (hearts: number, queen: boolean, jack: boolean, side = false) => {
    if (items) {
      add(heartsLabel(hearts), hearts, side);
      if (queen) add('Q♠', 13, side);
    }
    if (jack && s.jackScored) add('J♦', JACK_VALUE, side);
  };

  const crib = seat === s.cribWinner ? s.crib : [];
  const cribHearts = crib.filter(isHeart).length;
  const cribQueen = crib.includes(QUEEN);
  const cribJack = crib.includes(JACK);
  order(s.hearts[seat] - cribHearts, s.queen === seat && !cribQueen, s.jack === seat && !cribJack);
  order(cribHearts, cribQueen, cribJack, true);

  if (shooter !== null) {
    const shot = s.sun !== null ? 'Sun' : 'Moon';
    if (seat === shooter) add(`Shot the ${shot}: on the house`, -s.penalty[seat]);
    else add(`${shot} surcharge`, s.sun !== null ? SUN_VALUE : MOON_VALUE);
  }

  // A safety net, so the check always agrees with the tab under it.
  const sum = lines.reduce((t, l) => t + l.amount, 0);
  add(ADJUSTMENT, s.scores[seat] - sum);
  if (!lines.length) lines.push({ label: 'No points taken', amount: 0 });
  return { lines, total: s.scores[seat] };
}

/**
 * The kitchen calls "Order up!" about one hand in six, and on every 50th hand. A hash of the game and
 * the hand, so every seat sees the same call and a reload doesn't change it.
 */
export function orderUp(gameId: string, hand: number): boolean {
  if (hand > 0 && hand % 50 === 0) return true;
  // FNV-1a, then a final mix so neighbouring hands don't land side by side.
  const key = `${gameId}:${hand}`;
  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 0x01000193);
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) % 6 === 0;
}
