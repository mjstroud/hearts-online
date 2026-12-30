/**
 * The cats' Euchre: sensible, not a shark. Everything is worked out from one seat's own board, so a cat
 * knows no more than a person sitting there would. It doesn't look back at tricks already played.
 */
import { type Card, type Rng, type Suit, rankValue, suitOf } from '../cards';
import type { TrickPlay } from '../hand';
import { beats, cardHeight, isTrump, partnerOf, playSuit, sameColour, winningPlay } from './cards';
import type { EuchreBoard, EuchreMove } from './types';

/** What cards are worth, with trumps by height: 9 to ace, then the left and right bowers. */
interface Worth {
  trumps: Record<number, number>;
  ace: number;
  king: number;
  /** A suit you haven't got, so you can trump it. */
  void: number;
}

/** For making trump with a partner's help: mostly how many trumps there are. Set by playing cats against each other. */
const CALLING: Worth = { trumps: { 9: 0.6, 10: 0.6, 12: 0.65, 13: 0.65, 14: 0.65, 15: 0.7, 16: 1 }, ace: 0.25, king: 0.05, void: 0.1 };
/** For taking tricks single-handed, where the high cards count for more: going alone, and what the dealer keeps. */
const WINNING: Worth = { trumps: { 9: 0.35, 10: 0.4, 12: 0.45, 13: 0.55, 14: 0.75, 15: 0.9, 16: 1 }, ace: 0.6, king: 0.15, void: 0.4 };

/** What a hand must be worth to order the card up or to call a suit, from left of the dealer around to the dealer. */
const TO_ORDER = [2.5, 1.7, 2.5, 1.75];
const TO_CALL = [1.7, 1.5, 1.7, 1.7];
/** A high bar on purpose: a cat goes alone on roughly one hand in eleven. */
const TO_GO_ALONE = 3.6;
/** For the suit of the same colour as the one turned down: the dealer’s side let it go, so its jacks are likelier with the others. */
const NEXT = 0.4;

function worthOf(cards: readonly Card[], trump: Suit, value: Worth): number {
  let total = 0;
  for (const c of cards) {
    if (isTrump(c, trump)) total += value.trumps[cardHeight(c, trump)];
    else if (rankValue(c) === 14) total += value.ace;
    else if (rankValue(c) === 13) total += value.king;
  }
  // Trumping a missing suit takes a trump to spare.
  const spare = cards.filter((c) => isTrump(c, trump)).length >= 2;
  return spare ? total + value.void * (4 - new Set(cards.map((c) => playSuit(c, trump))).size) : total;
}

/** The card the dealer puts down: never a trump if there's a choice, and otherwise whichever leaves the best five. */
function chooseDiscard(cards: readonly Card[], trump: Suit): Card {
  const left = (card: Card) =>
    worthOf(
      cards.filter((c) => c !== card),
      trump,
      WINNING,
    ) -
    cardHeight(card, trump) / 100 -
    (isTrump(card, trump) ? 10 : 0);
  return cards.reduce((best, c) => (left(c) > left(best) ? c : best));
}

function chooseBid(b: EuchreBoard, rng: Rng): EuchreMove {
  const { bid, seat, dealer, upCard } = b;
  if (!bid || seat === null) throw new Error('A cat was asked to bid out of turn');
  /** 0 is left of the dealer, 3 the dealer. */
  const place = (seat - dealer + 3) % 4;
  // Close calls go either way, so cats aren't too easy to read.
  const mood = (rng(21) - 10) / 100;

  if (bid.order && upCard) {
    const trump = suitOf(upCard);
    let hand: readonly Card[] = b.myHand;
    let gift = 0;
    if (seat === dealer) {
      const six = [...hand, upCard];
      const buried = chooseDiscard(six, trump);
      hand = six.filter((c) => c !== buried);
    } else {
      // Ordering it hands the dealer a trump: the higher it is, the better from a partner and the worse from the others.
      gift = (WINNING.trumps[cardHeight(upCard, trump)] - 0.6) * (partnerOf(seat) === dealer ? 0.3 : -0.3);
    }
    if (worthOf(hand, trump, CALLING) + gift + mood < TO_ORDER[place]) return { type: 'pass' };
    return { type: 'order', alone: worthOf(hand, trump, WINNING) >= TO_GO_ALONE };
  }

  const next = b.turnedDown && sameColour(b.turnedDown);
  const dealers = seat === dealer || partnerOf(seat) === dealer;
  const value = (suit: Suit) => worthOf(b.myHand, suit, CALLING) + (suit !== next ? 0 : dealers ? -NEXT : NEXT);
  const suit = bid.suits.reduce((best, s) => (value(s) > value(best) ? s : best));
  if (bid.pass && value(suit) + mood < TO_CALL[place]) return { type: 'pass' };
  return { type: 'call', suit, alone: worthOf(b.myHand, suit, WINNING) >= TO_GO_ALONE };
}

const highest = (cards: readonly Card[], trump: Suit | null) =>
  cards.reduce((a, c) => (cardHeight(c, trump) > cardHeight(a, trump) ? c : a));
const lowest = (cards: readonly Card[], trump: Suit | null) =>
  cards.reduce((a, c) => (cardHeight(c, trump) < cardHeight(a, trump) ? c : a));

function choosePlay(b: EuchreBoard): Card {
  const { seat, legal, current } = b;
  if (!legal.length || !current || seat === null) throw new Error('A cat was asked to play out of turn');
  if (legal.length === 1) return legal[0];
  return current.plays.length ? follow(b, seat, current.plays) : lead(b, seat);
}

function lead({ trump, maker, legal, trickNumber }: EuchreBoard, seat: number): Card {
  const trumps = legal.filter((c) => isTrump(c, trump));
  const side = legal.filter((c) => !isTrump(c, trump));
  if (!side.length) return highest(trumps, trump);

  // The makers draw the other trumps early. A maker with a single small one keeps it to trump something with.
  if (trumps.length) {
    const top = highest(trumps, trump);
    if (seat === maker && (trumps.length >= 2 || cardHeight(top, trump) >= 15)) return top;
    if (partnerOf(seat) === maker && trickNumber <= 2) return top;
  }
  // Then an ace, or else the top of a suit, from whichever is shortest: the others can follow, and you'll soon be out of it.
  const mates = (card: Card) => side.filter((c) => suitOf(c) === suitOf(card));
  const aces = side.filter((c) => rankValue(c) === 14);
  const choices = aces.length ? aces : side.filter((c) => c === highest(mates(c), trump));
  return choices.reduce((a, c) => (mates(c).length < mates(a).length ? c : a));
}

function follow(b: EuchreBoard, seat: number, plays: readonly TrickPlay[]): Card {
  const { trump, legal } = b;
  const best = winningPlay(plays, trump);
  const winners = legal.filter((c) => beats(c, best.card, trump));
  if (!winners.length) return cheapest(b);
  const following = playSuit(legal[0], trump) === playSuit(plays[0].card, trump);
  const toCome = (b.out === null ? 4 : 3) - plays.length - 1;
  const top = highest(winners, trump);

  if (best.seat === partnerOf(seat)) {
    // Partner has it. Only an ace of the suit led is worth adding, over a card that somebody still to play could easily beat.
    const safe = !toCome || isTrump(best.card, trump) || cardHeight(best.card, trump) >= 13;
    return following && !safe && cardHeight(top, trump) >= 14 ? top : cheapest(b);
  }
  // Last to play, or trumping in: as cheaply as possible.
  if (!toCome || !following) return lowest(winners, trump);
  // Third hand high; second hand low, unless an ace or a bower will probably hold.
  return toCome === 1 || cardHeight(top, trump) >= 14 ? top : cheapest(b);
}

/** The card that costs least to lose. Down to one of a suit, it goes first, so the next lead of that suit can be trumped. */
function cheapest({ trump, legal }: EuchreBoard): Card {
  const side = legal.filter((c) => !isTrump(c, trump));
  if (!side.length) return lowest(legal, trump);
  const holdsTrump = side.length < legal.length;
  const lastOne = (card: Card) => holdsTrump && rankValue(card) < 14 && side.filter((c) => suitOf(c) === suitOf(card)).length === 1;
  const cost = (card: Card) => rankValue(card) - (lastOne(card) ? 5 : 0);
  return side.reduce((a, c) => (cost(c) < cost(a) ? c : a));
}

/** The cat's move. The same board and the same dice always give the same one. */
export function chooseEuchreMove(b: EuchreBoard, rng: Rng): EuchreMove {
  if (b.phase === 'playing') return { type: 'play', card: choosePlay(b) };
  if (b.phase !== 'discard') return chooseBid(b, rng);
  if (!b.legal.length || !b.trump) throw new Error('A cat was asked to put a card down out of turn');
  return { type: 'discard', card: chooseDiscard(b.legal, b.trump) };
}
