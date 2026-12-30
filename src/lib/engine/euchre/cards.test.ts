import { describe, expect, it } from 'vitest';
import { type Card, SUITS, type Suit } from '../cards';
import type { TrickPlay } from '../hand';
import {
  beats,
  cardHeight,
  euchreDeck,
  followPlays,
  isLeftBower,
  isTrump,
  legalPlays,
  partnerOf,
  playSuit,
  sameColour,
  sittingOut,
  sortHand,
  winningPlay,
} from './cards';

const cards = (list: string) => list.split(' ') as Card[];
/** Seats in order from 0. */
const plays = (list: string): TrickPlay[] => cards(list).map((card, seat) => ({ seat, card }));

describe('the euchre deck', () => {
  it('has 24 different cards, 9 to ace', () => {
    const deck = euchreDeck();
    expect(new Set(deck).size).toBe(24);
    for (const suit of SUITS) for (const rank of '9TJQKA') expect(deck).toContain(`${rank}${suit}`);
  });
});

describe('bowers', () => {
  it('ranks trumps right bower, left bower, A K Q 10 9', () => {
    const pairs: [Suit, Suit][] = [
      ['C', 'S'],
      ['S', 'C'],
      ['H', 'D'],
      ['D', 'H'],
    ];
    for (const [trump, other] of pairs) {
      expect(sameColour(trump)).toBe(other);
      const order = [`J${trump}`, `J${other}`, `A${trump}`, `K${trump}`, `Q${trump}`, `T${trump}`, `9${trump}`] as Card[];
      expect(euchreDeck().filter((c) => isTrump(c, trump))).toHaveLength(7);
      for (let i = 0; i < order.length; i++) {
        expect(isTrump(order[i], trump)).toBe(true);
        for (let j = i + 1; j < order.length; j++) {
          expect(cardHeight(order[i], trump)).toBeGreaterThan(cardHeight(order[j], trump));
          expect(beats(order[i], order[j], trump)).toBe(true);
          expect(beats(order[j], order[i], trump)).toBe(false);
        }
      }
    }
  });

  it('makes the left bower a trump, and leaves the other two jacks alone', () => {
    expect(isLeftBower('JD', 'H')).toBe(true);
    expect(isLeftBower('JH', 'H')).toBe(false);
    expect(playSuit('JD', 'H')).toBe('H');
    expect(playSuit('JD', null)).toBe('D');
    expect(playSuit('JS', 'H')).toBe('S');
    expect(playSuit('JC', 'H')).toBe('C');
    // An ordinary jack sits between the 10 and the queen.
    expect(beats('JC', 'TC', 'H')).toBe(true);
    expect(beats('QC', 'JC', 'H')).toBe(true);
  });
});

describe('following suit', () => {
  it('has to play the left bower when trump is led', () => {
    expect(followPlays(cards('JD AD 9C AS KS'), 'H', 'H')).toEqual(['JD']);
    expect(followPlays(cards('JD 9H AD'), 'H', 'H')).toEqual(['JD', '9H']);
  });

  it('may not follow the suit printed on the left bower with it', () => {
    expect(followPlays(cards('JD AD 9C'), 'D', 'H')).toEqual(['AD']);
    // Holding no other diamond, it isn't a diamond: anything goes, the left bower included.
    expect(followPlays(cards('JD 9C AS'), 'D', 'H')).toEqual(['JD', '9C', 'AS']);
  });

  it('counts a left bower that was led as trump', () => {
    expect(legalPlays(cards('9H AD KD'), { plays: plays('JD') }, 'H')).toEqual(['9H']);
    expect(legalPlays(cards('AD KD 9S'), { plays: plays('JD') }, 'H')).toEqual(['AD', 'KD', '9S']);
  });

  it('may lead anything', () => {
    expect(legalPlays(cards('9H AD KD'), { plays: [] }, 'H')).toEqual(['9H', 'AD', 'KD']);
  });
});

describe('who wins a trick', () => {
  it.each([
    ['highest of the suit led', '9S AS KS QS', 'H', 1],
    ['other suits never win', '9S AC AD TS', 'H', 3],
    ['the smallest trump beats an ace', 'AS KS 9H QS', 'H', 2],
    ['the highest trump', 'AS 9H AH KH', 'H', 2],
    ['the left bower beats the ace of trump', 'AH JD KH QH', 'H', 1],
    ['the right bower beats the left', 'JD JH AH 9H', 'H', 1],
    ['the left bower trumps its own printed suit', 'AD JD KD QD', 'H', 1],
    ['three cards when somebody sits out', '9C TC 9S', 'H', 1],
  ])('%s', (_name, list, trump, winner) => {
    expect(winningPlay(plays(list), trump as Suit).seat).toBe(winner);
  });
});

describe('showing a hand', () => {
  it('sorts like Hearts until there is a trump', () => {
    expect(sortHand(cards('AH 9C JD KS TD'), null)).toEqual(cards('9C TD JD KS AH'));
  });

  it('puts trumps last with the bowers on top, and alternates the colours', () => {
    expect(sortHand(cards('JH AD 9C JD KS'), 'D')).toEqual(cards('9C KS AD JH JD'));
    expect(sortHand(cards('9D 9S 9H 9C JS'), 'C')).toEqual(cards('9D 9S 9H 9C JS'));
    expect(sortHand(cards('AS AH AD AC 9H'), 'H')).toEqual(cards('AC AD AS 9H AH'));
  });

  it('leaves the cards it was given alone', () => {
    const hand = cards('AH 9C');
    sortHand(hand, 'C');
    expect(hand).toEqual(cards('AH 9C'));
  });
});

describe('partners', () => {
  it('sit opposite, and sit out when their partner goes alone', () => {
    expect([0, 1, 2, 3].map(partnerOf)).toEqual([2, 3, 0, 1]);
    expect(sittingOut(1, true)).toBe(3);
    expect(sittingOut(1, false)).toBeNull();
    expect(sittingOut(null, false)).toBeNull();
  });
});
