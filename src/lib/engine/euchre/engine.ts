/**
 * Euchre, behind the Engine interface: four players in two pairs, 24 cards, five tricks. The rules are in
 * `move`, and what one seat may see is in `board`; the cats get nothing but that board.
 */
import { type Card, type Rng, SUITS, SUIT_NAME, type Suit, cardLabel, isCard, shuffle, sortCards, suitOf } from '../cards';
import { RuleError, type Trick } from '../hand';
import { type Engine, type MoveResult, emptyTable, scoreRound } from '../table';
import type { TableEvent } from '../table-events';
import { chooseEuchreMove } from './bot';
import { EUCHRE_TRICKS, euchreDeck, isLeftBower, legalPlays, partnerOf, sittingOut, sortHand, winningPlay } from './cards';
import {
  type Bid,
  DEFAULT_EUCHRE_RULES,
  type EuchreBoard,
  type EuchreHand,
  type EuchreMove,
  type EuchreRecord,
  type EuchreRules,
  type EuchreState,
  type EuchreSummary,
} from './types';

const SEATS = 4;
const nextSeat = (seat: number) => (seat + 1) % SEATS;

/** Each result's points: to the makers, except being euchred, which pays the other pair. */
const POINTS: Record<EuchreRecord['result'], number> = { made: 1, march: 2, alone: 4, euchred: 2 };
/** How the cats take each result: every trick is like a Sun in Hearts, and being euchred like taking the queen. */
const ENDINGS: Record<EuchreRecord['result'], 'jack' | 'sun' | 'queen'> = { made: 'jack', march: 'sun', alone: 'sun', euchred: 'queen' };

function dealHand(number: number, deal: number, dealer: number, rng: Rng): EuchreHand {
  const deck = shuffle(euchreDeck(), rng);
  const dealt = Array.from({ length: SEATS }, (_, s) => sortCards(deck.slice(s * EUCHRE_TRICKS, (s + 1) * EUCHRE_TRICKS)));
  return {
    number,
    deal,
    dealer,
    phase: 'order',
    turn: nextSeat(dealer),
    dealt,
    hands: dealt.map((h) => h.slice()),
    kitty: deck.slice(SEATS * EUCHRE_TRICKS),
    bids: [],
    trump: null,
    maker: null,
    alone: false,
    discard: null,
    tricks: [],
    current: null,
  };
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** A move as a browser sent it, or a RuleError. Only a move's own fields are read, and every one is checked. */
function readMove(input: unknown): EuchreMove {
  const field = (key: string): unknown => (isObject(input) && Object.hasOwn(input, key) ? input[key] : undefined);
  const card = (): Card => {
    const value = field('card');
    if (!isCard(value)) throw new RuleError('Choose a card from your hand.');
    return value;
  };
  const alone = (): boolean => {
    const value = field('alone');
    if (value !== undefined && typeof value !== 'boolean') throw new RuleError('Choose whether to go alone or with your partner.');
    return value === true;
  };
  const type = field('type');
  switch (type) {
    case 'pass':
      return { type };
    case 'order':
      return { type, alone: alone() };
    case 'call': {
      const suit = SUITS.find((s) => s === field('suit'));
      if (!suit) throw new RuleError('Choose a suit for trump.');
      return { type, suit, alone: alone() };
    }
    case 'discard':
    case 'play':
      return { type, card: card() };
    default:
      throw new RuleError('That isn’t a move in Euchre.');
  }
}

/** What the seat on turn may bid. */
function bidsFor(hand: EuchreHand, rules: EuchreRules): NonNullable<EuchreBoard['bid']> | null {
  if (hand.phase === 'order') return { order: true, pass: true, suits: [] };
  if (hand.phase !== 'call') return null;
  const stuck = rules.stickDealer && hand.turn === hand.dealer;
  return { order: false, pass: !stuck, suits: SUITS.filter((s) => s !== suitOf(hand.kitty[0])) };
}

/** Why a move can't be made at this point of the hand, or null. */
function wrongTime(move: EuchreMove, hand: EuchreHand): string | null {
  switch (hand.phase) {
    case 'order':
      if (move.type === 'order' || move.type === 'pass') return null;
      return move.type === 'call' ? 'For now, trump can only be the suit that’s turned up.' : 'Trump hasn’t been chosen yet.';
    case 'call':
      if (move.type === 'call' || move.type === 'pass') return null;
      return move.type === 'order' ? 'That card has been turned down.' : 'Trump hasn’t been chosen yet.';
    case 'discard':
      return move.type === 'discard' ? null : 'Put a card down first.';
    case 'playing':
      if (move.type === 'play') return null;
      return move.type === 'discard' ? 'There’s nothing to put down now.' : 'The bidding is over.';
  }
}

const nothingYet = (): MoveResult<EuchreRecord> => ({ completed: null, gameOver: false, events: [] });

function startPlay(hand: EuchreHand) {
  const out = sittingOut(hand.maker, hand.alone);
  const first = nextSeat(hand.dealer);
  const leader = first === out ? nextSeat(first) : first;
  hand.phase = 'playing';
  hand.turn = leader;
  hand.current = { leader, plays: [], winner: null };
}

function pass(state: EuchreState, hand: EuchreHand, rules: EuchreRules, rng: Rng): MoveResult<EuchreRecord> {
  if (!bidsFor(hand, rules)?.pass) throw new RuleError('Everyone else passed, so you have to choose trump.');
  hand.bids.push({ seat: hand.turn, bid: 'pass', round: hand.phase === 'order' ? 1 : 2 });
  if (hand.turn !== hand.dealer) hand.turn = nextSeat(hand.turn);
  else if (hand.phase === 'order') {
    hand.phase = 'call';
    hand.turn = nextSeat(hand.dealer);
  } else {
    // Nobody wants it: the next dealer deals this hand again, and nothing is scored.
    state.hand = dealHand(hand.number, hand.deal + 1, nextSeat(hand.dealer), rng);
  }
  return nothingYet();
}

function makeTrump(hand: EuchreHand, trump: Suit, alone: boolean): MoveResult<EuchreRecord> {
  const ordered = hand.phase === 'order';
  hand.bids.push({ seat: hand.turn, bid: ordered ? 'order' : 'call', round: ordered ? 1 : 2 });
  hand.trump = trump;
  hand.maker = hand.turn;
  hand.alone = alone;
  if (ordered) {
    // The dealer picks it up even when they're about to sit out: the card put down comes from their hand.
    hand.hands[hand.dealer].push(hand.kitty[0]);
    hand.phase = 'discard';
    hand.turn = hand.dealer;
  } else startPlay(hand);
  const result = nothingYet();
  if (alone) result.events.push({ kind: 'bold', seat: hand.maker, handEnd: false });
  return result;
}

function discard(hand: EuchreHand, card: Card): MoveResult<EuchreRecord> {
  if (!hand.hands[hand.turn].includes(card)) throw new RuleError('That card isn’t in your hand.');
  hand.hands[hand.turn] = hand.hands[hand.turn].filter((c) => c !== card);
  hand.discard = card;
  startPlay(hand);
  return nothingYet();
}

/** The left bower catches people out, so say so when it's part of the problem: led, held or tried. */
function followReason(trick: Trick, trump: Suit | null, legal: readonly Card[], card: Card): string {
  const left = [trick.plays[0].card, card, ...legal].find((c) => isLeftBower(c, trump));
  return left ? `You have to follow suit, and the ${cardLabel(left)} counts as a trump.` : 'You have to follow suit.';
}

function play(state: EuchreState, hand: EuchreHand, card: Card, scoreLimit: number | null, rng: Rng): MoveResult<EuchreRecord> {
  const seat = hand.turn;
  const trick = hand.current;
  if (!trick) throw new RuleError('Trump hasn’t been chosen yet.');
  if (!hand.hands[seat].includes(card)) throw new RuleError('That card isn’t in your hand.');
  const legal = legalPlays(hand.hands[seat], trick, hand.trump);
  if (!legal.includes(card)) throw new RuleError(followReason(trick, hand.trump, legal, card));

  hand.hands[seat] = hand.hands[seat].filter((c) => c !== card);
  trick.plays.push({ seat, card });
  const out = sittingOut(hand.maker, hand.alone);
  if (trick.plays.length < (out === null ? SEATS : SEATS - 1)) {
    hand.turn = nextSeat(seat) === out ? nextSeat(out) : nextSeat(seat);
    return nothingYet();
  }

  const winner = winningPlay(trick.plays, hand.trump).seat;
  trick.winner = winner;
  hand.tricks.push(trick);
  if (hand.tricks.length < EUCHRE_TRICKS) {
    hand.turn = winner;
    hand.current = { leader: winner, plays: [], winner: null };
    return { completed: null, gameOver: false, events: [{ kind: 'trick', seat: winner, handEnd: false }] };
  }

  const record = scoreHand(hand);
  const gameOver = scoreRound(state, record, scoreLimit);
  if (!gameOver) state.hand = dealHand(hand.number + 1, 1, nextSeat(hand.dealer), rng);
  const events: TableEvent[] = [
    { kind: 'trick', seat: winner, handEnd: true },
    { kind: ENDINGS[record.result], seat: record.maker, handEnd: true },
  ];
  return { completed: record, gameOver, events };
}

function countTricks(tricks: readonly Trick[]): number[] {
  const won = [0, 0, 0, 0];
  for (const t of tricks) if (t.winner !== null) won[t.winner] += 1;
  return won;
}

function scoreHand(hand: EuchreHand): EuchreRecord {
  const maker = hand.maker!;
  const tricksWon = countTricks(hand.tricks);
  const made = tricksWon[maker] + tricksWon[partnerOf(maker)];
  const result = made < 3 ? 'euchred' : made < EUCHRE_TRICKS ? 'made' : hand.alone ? 'alone' : 'march';
  const points = POINTS[result];
  const side = (result === 'euchred' ? maker + 1 : maker) % 2;
  return {
    number: hand.number,
    numPlayers: SEATS,
    scores: Array.from({ length: SEATS }, (_, seat) => (seat % 2 === side ? points : 0)),
    dealer: hand.dealer,
    upCard: hand.kitty[0],
    ordered: hand.bids.at(-1)?.round === 1,
    trump: hand.trump!,
    maker,
    alone: hand.alone,
    bids: hand.bids,
    dealt: hand.dealt,
    kitty: hand.kitty,
    discard: hand.discard,
    tricks: hand.tricks,
    tricksWon,
    result,
    points,
    winners: [side, side + 2],
  };
}

/** A copy, so a board stays as it was when the hand moves on. */
const copyTrick = (trick: Trick | null | undefined): Trick | null =>
  trick ? { ...trick, plays: trick.plays.map((p) => ({ ...p })) } : null;

function boardFor(state: EuchreState, seat: number | null, rules: EuchreRules): EuchreBoard | null {
  const hand = state.hand;
  if (!hand) return null;
  const me = seat !== null && Number.isInteger(seat) && seat >= 0 && seat < SEATS ? seat : null;
  const myHand = me === null ? [] : sortHand(hand.hands[me], hand.trump);
  const myTurn = me === hand.turn;
  let legal: Card[] = [];
  if (myTurn && hand.phase === 'discard') legal = myHand.slice();
  if (myTurn && hand.phase === 'playing' && hand.current) legal = legalPlays(myHand, hand.current, hand.trump);
  const upCard = hand.kitty[0];
  const ordered = hand.bids.some((b) => b.bid === 'order');
  // Everything below is spelled out field by field: the hand itself holds every hidden card.
  return {
    kind: 'euchre',
    handNumber: hand.number,
    deal: hand.deal,
    seat: me,
    phase: hand.phase,
    dealer: hand.dealer,
    turn: hand.turn,
    upCard: hand.phase === 'order' ? upCard : null,
    turnedDown: hand.phase !== 'order' && !ordered ? suitOf(upCard) : null,
    pickedUp: ordered ? upCard : null,
    bids: hand.bids.map((b): Bid => ({ ...b })),
    trump: hand.trump,
    maker: hand.maker,
    alone: hand.alone,
    out: sittingOut(hand.maker, hand.alone),
    myHand,
    legal,
    bid: myTurn ? bidsFor(hand, rules) : null,
    handSizes: hand.hands.map((h) => h.length),
    current: copyTrick(hand.current),
    lastTrick: copyTrick(hand.tricks.at(-1)),
    trickNumber: hand.phase === 'playing' ? hand.tricks.length + 1 : 0,
    tricksWon: countTricks(hand.tricks),
    thrownIn: hand.deal > 1,
  };
}

export const euchre: Engine<EuchreState, EuchreMove, EuchreBoard, EuchreRecord, EuchreSummary, EuchreRules> = {
  kind: 'euchre',

  normalizeRules(input) {
    const stick = isObject(input) && Object.hasOwn(input, 'stickDealer') ? input.stickDealer : undefined;
    return { stickDealer: typeof stick === 'boolean' ? stick : DEFAULT_EUCHRE_RULES.stickDealer };
  },

  checkRules(input) {
    return isObject(input) && Object.entries(input).every(([key, value]) => key === 'stickDealer' && typeof value === 'boolean');
  },

  newGame(numPlayers, _rules, rng) {
    if (numPlayers !== SEATS) throw new RuleError('Euchre needs exactly four players.');
    return { ...emptyTable(SEATS), hand: dealHand(1, 1, rng(SEATS), rng) };
  },

  dealOn(state, _rules, rng) {
    if (!state.over) throw new RuleError('The game is still going.');
    state.over = false;
    // Or the next hand would end the game again.
    delete state.endAfterHand;
    const dealer = state.lastHand ? nextSeat(state.lastHand.dealer) : rng(SEATS);
    // A hand thrown away by "End now" was never recorded, so dealing its number again is safe.
    state.hand = dealHand(state.handsPlayed + 1, 1, dealer, rng);
  },

  move(state, seat, input, { rules, scoreLimit, rng }) {
    const hand = state.hand;
    if (state.over || !hand) throw new RuleError('The game is over.');
    if (seat !== hand.turn) {
      const out = sittingOut(hand.maker, hand.alone);
      throw new RuleError(out !== null && seat === out ? 'Your partner is playing this hand alone.' : 'It isn’t your turn.');
    }
    const move = readMove(input);
    const problem = wrongTime(move, hand);
    if (problem) throw new RuleError(problem);
    switch (move.type) {
      case 'pass':
        return pass(state, hand, rules, rng);
      case 'order':
        return makeTrump(hand, suitOf(hand.kitty[0]), !!move.alone);
      case 'call':
        if (move.suit === suitOf(hand.kitty[0])) throw new RuleError(`${SUIT_NAME[move.suit]} was turned down, so choose another suit.`);
        return makeTrump(hand, move.suit, !!move.alone);
      case 'discard':
        return discard(hand, move.card);
      case 'play':
        return play(state, hand, move.card, scoreLimit, rng);
    }
  },

  seatsToAct: (state) => (state.over || !state.hand ? [] : [state.hand.turn]),

  turnKey(state) {
    const h = state.hand;
    if (state.over || !h) return '';
    return [h.number, h.deal, h.phase, h.bids.length, h.tricks.length, h.current?.plays.length ?? 0].join(':');
  },

  started: (state) => !!state.hand && state.hand.bids.length > 0,

  pace(state) {
    const h = state.hand;
    if (!h) return 'move';
    if (!h.bids.length) return h.number === 1 && h.deal === 1 ? 'move' : 'dealt';
    // The bidding has only just ended: at the dealer's discard, or in the second round, at the first lead.
    if (h.phase === 'discard') return 'closed';
    if (h.phase !== 'playing' || h.current?.plays.length) return 'move';
    return h.tricks.length || h.discard === null ? 'closed' : 'move';
  },

  forced(state) {
    const h = state.hand;
    if (state.over || !h) return null;
    const out = sittingOut(h.maker, h.alone);
    // Their partner ordered it up to go alone, so it doesn't matter which card this dealer puts down.
    if (h.phase === 'discard' && h.turn === out) return { type: 'discard', card: h.hands[out][0] };
    if (h.phase !== 'playing') return null;
    if (h.hands.some((cards, seat) => seat !== out && cards.length > 1) || h.hands[h.turn].length !== 1) return null;
    return { type: 'play', card: h.hands[h.turn][0] };
  },

  isDown(state, seat, move) {
    const { type, card } = (move ?? {}) as { type?: unknown; card?: unknown };
    const h = state.hand;
    if (type !== 'play' || h?.hands[seat]?.includes(card as Card)) return false;
    const tricks = [...(h?.tricks ?? []), ...(h?.current ? [h.current] : []), ...(state.lastHand?.tricks ?? [])];
    return tricks.some((t) => t.plays.some((p) => p.seat === seat && p.card === card));
  },

  botMove: (board, _rules, rng) => chooseEuchreMove(board, rng),

  board: boardFor,

  totals: (state) => state.scores.slice(),

  summary: (record) => ({
    number: record.number,
    scores: record.scores,
    dealer: record.dealer,
    trump: record.trump,
    maker: record.maker,
    alone: record.alone,
    tricksWon: record.tricksWon,
    result: record.result,
    points: record.points,
    winners: record.winners,
    finalTrick: record.tricks[record.tricks.length - 1],
  }),

  reveal: (state) => state.hand?.hands.map((h) => sortHand(h, state.hand!.trump)) ?? [],

  teams: () => [
    [0, 2],
    [1, 3],
  ],
};
