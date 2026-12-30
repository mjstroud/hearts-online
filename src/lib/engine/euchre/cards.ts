/**
 * Euchre's cards: which ones are trumps, what beats what and what may be played. The browser loads this
 * too, so it stays small and knows nothing about the deal or the cats.
 */
import { type Card, SUITS, type Suit, newDeck, rankOf, rankValue, suitOf } from '../cards';
import type { Trick, TrickPlay } from '../hand';

/** Cards each, and so tricks in a hand. */
export const EUCHRE_TRICKS = 5;

/** 24 cards: 9 to ace. */
export const euchreDeck = (): Card[] => newDeck().filter((c) => rankValue(c) >= 9);

const SAME_COLOUR: Record<Suit, Suit> = { C: 'S', S: 'C', D: 'H', H: 'D' };
/** The other suit of the same colour, whose jack is the left bower. */
export const sameColour = (suit: Suit): Suit => SAME_COLOUR[suit];

export const isLeftBower = (card: Card, trump: Suit | null): boolean =>
  trump !== null && rankOf(card) === 'J' && suitOf(card) === SAME_COLOUR[trump];

/** The suit a card counts as. The left bower is a trump in every way, whatever is printed on it. */
export const playSuit = (card: Card, trump: Suit | null): Suit => (trump !== null && isLeftBower(card, trump) ? trump : suitOf(card));

export const isTrump = (card: Card, trump: Suit | null): boolean => trump !== null && playSuit(card, trump) === trump;

/** How high a card is among the cards of the suit it counts as: 9 to 14 (ace), left bower 15, right bower 16. */
export function cardHeight(card: Card, trump: Suit | null): number {
  if (trump !== null && rankOf(card) === 'J' && isTrump(card, trump)) return suitOf(card) === trump ? 16 : 15;
  return rankValue(card);
}

/** What may be played once `lead` is the suit led: that suit if you have any, or else anything. */
export function followPlays(hand: readonly Card[], lead: Suit, trump: Suit | null): Card[] {
  const following = hand.filter((c) => playSuit(c, trump) === lead);
  return following.length ? following : hand.slice();
}

/** What may be played on the trick in progress. Anything may be led. */
export function legalPlays(hand: readonly Card[], current: Pick<Trick, 'plays'>, trump: Suit | null): Card[] {
  return current.plays.length ? followPlays(hand, playSuit(current.plays[0].card, trump), trump) : hand.slice();
}

/** Whether `card` would take the trick from `best`, the card winning it so far. Trumps beat everything; other suits only win when led. */
export function beats(card: Card, best: Card, trump: Suit | null): boolean {
  if (playSuit(card, trump) === playSuit(best, trump)) return cardHeight(card, trump) > cardHeight(best, trump);
  return isTrump(card, trump);
}

/** The play winning a trick so far. It needs at least one card. */
export function winningPlay(plays: readonly TrickPlay[], trump: Suit | null): TrickPlay {
  return plays.reduce((best, p) => (beats(p.card, best.card, trump) ? p : best));
}

/** Partners sit opposite. */
export const partnerOf = (seat: number): number => (seat + 2) % 4;

/** The seat sitting the hand out, when its partner goes alone. */
export const sittingOut = (maker: number | null, alone: boolean): number | null => (alone && maker !== null ? partnerOf(maker) : null);

/** The suits left to right by trump: trumps last, and colours alternating so neighbours are easy to tell apart. */
const SHOWN: Record<Suit, readonly Suit[]> = {
  C: ['D', 'S', 'H', 'C'],
  D: ['C', 'H', 'S', 'D'],
  S: ['D', 'C', 'H', 'S'],
  H: ['C', 'D', 'S', 'H'],
};

/** A hand in the order it's shown: low to high in each suit, like Hearts, with the bowers among the trumps. */
export function sortHand(cards: readonly Card[], trump: Suit | null): Card[] {
  const order = trump === null ? SUITS : SHOWN[trump];
  const place = (card: Card) => order.indexOf(playSuit(card, trump)) * 20 + cardHeight(card, trump);
  return cards.slice().sort((a, b) => place(a) - place(b));
}
