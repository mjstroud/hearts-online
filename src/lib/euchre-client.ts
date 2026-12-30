/** What the browser works out for itself at a Euchre table: your own bid or card shown at once, and the last trick. */
import { SUIT_NAME, SUIT_SYMBOL, suitOf } from './engine/cards';
import { followPlays, playSuit, sittingOut, sortHand, winningPlay } from './engine/euchre/cards';
import type { Bid, EuchreBoard, EuchreMove, EuchreSummary } from './engine/euchre/types';
import type { Trick } from './engine/hand';
import type { Line } from './say.svelte';
import type { GameView } from './types';

export const euchreBoard = (view: GameView): EuchreBoard | null => (view.board?.kind === 'euchre' ? view.board : null);

const SEATS = 4;
/** Who plays after `seat`, stepping over the partner of somebody going alone. */
function after(seat: number, out: number | null): number {
  const next = (seat + 1) % SEATS;
  return next === out ? (next + 1) % SEATS : next;
}

/** The trick's winner so far, or null before any card. */
export const topSeat = (trick: Trick, trump: EuchreBoard['trump']): number | null => (trick.plays.length ? winningPlay(trick.plays, trump).seat : null);

/** Your own bid, discard or card, shown the moment it's tapped. */
export function predictEuchre(view: GameView, input: unknown): GameView | null {
  const board = euchreBoard(view);
  const move = input as EuchreMove;
  const seat = view.me.seat;
  if (!board || seat === null || board.turn !== seat) return null;
  const next = moved(board, seat, move);
  if (!next) return null;
  return {
    ...view,
    board: { ...next, bid: null },
    toAct: next.turn < 0 ? [] : [next.turn],
    // Taking up the card yourself leaves you with a card to put down.
    yourTurn: next.turn === seat,
    moveClock: null,
  };
}

/** The board after `seat`'s move, as far as that seat can know. A turn of -1: only the server knows who's next. */
function moved(b: EuchreBoard, seat: number, move: EuchreMove): EuchreBoard | null {
  const bidding = b.phase === 'order' || b.phase === 'call';
  const bid = (kind: Bid['bid']): Bid[] => [...b.bids, { seat, bid: kind, round: b.phase === 'call' ? 2 : 1 }];
  switch (move.type) {
    case 'pass': {
      if (!bidding) return null;
      const passed = { ...b, bids: bid('pass'), turn: (seat + 1) % SEATS };
      if (seat !== b.dealer) return passed;
      // The dealer's own pass turns the card down. In the second round it throws the hand in, which is the server's to show.
      return b.upCard ? { ...passed, phase: 'call', upCard: null, turnedDown: suitOf(b.upCard) } : null;
    }
    case 'order': {
      if (b.phase !== 'order' || !b.upCard) return null;
      const trump = suitOf(b.upCard);
      const myHand = sortHand(seat === b.dealer ? [...b.myHand, b.upCard] : b.myHand, trump);
      const alone = !!move.alone;
      return {
        ...b,
        bids: bid('order'),
        trump,
        maker: seat,
        alone,
        out: sittingOut(seat, alone),
        phase: 'discard',
        // Even a dealer about to sit out picks it up and puts a card down.
        turn: b.dealer,
        upCard: null,
        pickedUp: b.upCard,
        myHand,
        legal: seat === b.dealer ? myHand : [],
        handSizes: b.handSizes.map((n, s) => (s === b.dealer ? n + 1 : n)),
      };
    }
    case 'call': {
      if (b.phase !== 'call') return null;
      const out = sittingOut(seat, !!move.alone);
      const turn = after(b.dealer, out);
      const myHand = sortHand(b.myHand, move.suit);
      return {
        ...b,
        bids: bid('call'),
        trump: move.suit,
        maker: seat,
        alone: !!move.alone,
        out,
        phase: 'playing',
        turn,
        trickNumber: 1,
        current: { leader: turn, plays: [], winner: null },
        myHand,
        legal: turn === seat ? myHand : [],
      };
    }
    case 'discard': {
      if (b.phase !== 'discard' || !b.legal.includes(move.card)) return null;
      const turn = after(b.dealer, b.out);
      const myHand = b.myHand.filter((c) => c !== move.card);
      return {
        ...b,
        phase: 'playing',
        turn,
        trickNumber: 1,
        current: { leader: turn, plays: [], winner: null },
        myHand,
        legal: turn === seat ? myHand : [],
        handSizes: b.handSizes.map((n, s) => (s === seat ? n - 1 : n)),
      };
    }
    case 'play': {
      if (b.phase !== 'playing' || !b.current || !b.legal.includes(move.card)) return null;
      const plays = [...b.current.plays, { seat, card: move.card }];
      const full = plays.length === (b.alone ? SEATS - 1 : SEATS);
      return {
        ...b,
        current: { ...b.current, plays },
        // The trick's winner leads next; the server's answer closes it.
        turn: full ? -1 : after(seat, b.out),
        myHand: b.myHand.filter((c) => c !== move.card),
        handSizes: b.handSizes.map((n, s) => (s === seat ? n - 1 : n)),
        legal: [],
      };
    }
  }
}

/** The table as the hand ended, from the last view of it: the last trick, finished. */
export function finishEuchre(before: GameView, round: NonNullable<GameView['round']>): GameView | null {
  const board = euchreBoard(before);
  const { finalTrick, tricksWon } = round as EuchreSummary;
  if (!board || board.handNumber !== round.number || board.phase !== 'playing') return null;
  // Only if this tab saw the last trick being played, or the picture would jump.
  if (board.current?.plays.length && board.current.plays[0].card !== finalTrick.plays[0].card) return null;
  if (board.trickNumber !== 5) return null;
  return {
    ...before,
    // The last trick too, so its winner is announced like any other's.
    board: { ...board, current: finalTrick, lastTrick: finalTrick, myHand: [], legal: [], tricksWon, handSizes: board.handSizes.map(() => 0) },
    toAct: [],
    yourTurn: false,
    moveClock: null,
  };
}

/** Whether a move was taken back: refused, lost on the way, or undone in a playtest. */
export function wentBack(prev: EuchreBoard, next: EuchreBoard): boolean {
  const tricks = (b: EuchreBoard) => b.tricksWon.reduce((sum, n) => sum + n, 0);
  return prev.handNumber === next.handNumber && prev.deal === next.deal && (tricks(next) < tricks(prev) || next.bids.length < prev.bids.length);
}

/** What to say about what just happened, from two boards in a row. Newest last. */
export function euchreLines(prev: EuchreBoard | null, next: EuchreBoard, nameOf: (seat: number) => string, me: number | null): Line[] {
  if (!prev) return [];
  if (next.thrownIn && (prev.handNumber !== next.handNumber || prev.deal !== next.deal)) return [{ name: 'Everyone passed', post: '. New deal' }];
  if (prev.handNumber !== next.handNumber || prev.deal !== next.deal || wentBack(prev, next)) return [];
  const lines: Line[] = [];
  const s = (seat: number) => (seat === me ? '' : 's');
  if (next.trump && !prev.trump && next.maker !== null) {
    lines.push({ name: nameOf(next.maker), post: ` call${s(next.maker)} ${SUIT_NAME[next.trump].toLowerCase()} ${SUIT_SYMBOL[next.trump]}\uFE0E${next.alone ? ', alone!' : ''}` });
  } else if (next.turnedDown && !prev.turnedDown) {
    lines.push({ name: nameOf(next.dealer), post: ` turn${s(next.dealer)} it down` });
  }
  const done = next.lastTrick;
  const winner = done?.winner ?? null;
  if (done && winner !== null && done.plays[0]?.card !== prev.lastTrick?.plays[0]?.card) lines.push({ name: nameOf(winner), post: ` take${s(winner)} it` });
  return lines;
}

/** The hint above your hand while it's your card. */
export function playHint(b: EuchreBoard): string {
  const led = b.current?.plays[0];
  if (!led) return 'Your lead.';
  const suit = playSuit(led.card, b.trump);
  const following = followPlays(b.myHand, suit, b.trump);
  if (!b.myHand.some((c) => playSuit(c, b.trump) === suit)) return `You’re out of ${SUIT_SYMBOL[suit]}\uFE0E. Play anything.`;
  const left = following.some((c) => suitOf(c) !== suit);
  return `Your turn. Follow with a ${suit === b.trump ? 'trump' : `${SUIT_SYMBOL[suit]}\uFE0E`}${left ? ' (the left bower counts)' : ''}.`;
}
