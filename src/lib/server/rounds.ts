/** The scoreboard of any game but Hearts, worked out from the hands it has stored (Hearts' is gameStats in stats.ts). */
import { SUIT_SYMBOL } from '../engine/cards';
import type { DominoRecord } from '../engine/dominoes/types';
import type { EuchreRecord } from '../engine/euchre/types';
import { KINDS, type OtherKind, placesOf } from '../kinds';
import { engineFor } from './engines';
import { type GameRecord, getPlayers, getRoundRecords, occupants, removedPlayers } from './games';

/** One score column: a player, or a pair who share a score. */
export interface Side {
  seats: number[];
  /** Who sits there now. */
  names: string[];
  /** Anyone the host took out of one of these seats, and the last hand that was theirs. */
  earlier: { name: string; throughHand: number }[];
  /** Running total after each hand. */
  totals: number[];
  place: number;
}

export interface SheetHand {
  number: number;
  /** By side. */
  scores: number[];
  /** What happened, in a few words. */
  note: string;
}

export interface RoundSheet {
  sides: Side[];
  /** Oldest first. */
  hands: SheetHand[];
  /** A few numbers about how each person has played, by seat, one per heading. */
  numbers: { headings: string[]; rows: { seat: number; name: string; values: (string | number)[] }[] };
}

const count = (records: readonly unknown[], test: (r: any) => boolean) => records.filter(test).length;

function noteFor(kind: OtherKind, record: unknown, name: (seat: number) => string, pairs: boolean): string {
  if (kind === 'dominoes') {
    const r = record as DominoRecord;
    if (r.how === 'out') return `${name(r.winner!)} went out`;
    if (r.how === 'limit') return `${name(r.winner!)} reached the limit`;
    return r.winner === null ? 'Blocked, a tie' : `Blocked, ${name(r.winner)}${pairs ? '’s pair' : ''} won it`;
  }
  const r = record as EuchreRecord;
  const words = { made: 'made it', march: 'took all five', alone: 'took all five alone', euchred: 'was euchred' }[r.result];
  return `${SUIT_SYMBOL[r.trump]}\uFE0E ${name(r.maker)} ${words}`;
}

export function roundSheet(game: GameRecord): RoundSheet {
  const kind = game.kind as OtherKind;
  const seated = getPlayers(game.id);
  const removed = removedPlayers(game.id);
  const occupant = occupants(seated, removed);
  const records = getRoundRecords(game.id);
  // In a waiting room that isn't full yet, half a pair is still just one person.
  const pairs = engineFor(kind)?.teams(game.rules, seated.length);
  const teams = pairs?.every((seats) => seats.every((s) => seated[s])) ? pairs : seated.map((p) => [p.seat]);

  const sides: Side[] = teams.map((seats) => {
    let total = 0;
    return {
      seats,
      names: seats.map((s) => seated[s].displayName),
      earlier: removed.filter((r) => seats.includes(r.seat) && r.throughHand > 0).map((r) => ({ name: r.displayName, throughHand: r.throughHand })),
      // Partners each hold the pair's whole score, so either seat's will do.
      totals: records.map((r) => (total += r.scores[seats[0]])),
      place: 1,
    };
  });
  placesOf(sides.map((s) => s.totals.at(-1) ?? 0), KINDS[kind].wins).forEach((place, i) => (sides[i].place = place));

  const hands = records.map((r) => ({
    number: r.number,
    scores: sides.map((s) => r.scores[s.seats[0]]),
    note: noteFor(kind, r, (seat) => occupant(r, seat)?.displayName ?? '', teams.some((t) => t.length > 1)),
  }));

  /** The hands this person really played in this seat: a cat's start fresh when they take over. */
  const theirs = (seat: number) => records.filter((r) => occupant(r, seat)?.userId === seated[seat].userId);
  const numbers =
    kind === 'dominoes'
      ? {
          headings: ['Hands won', 'From the ends', 'Best tile'],
          rows: seated.map((p) => {
            const mine = theirs(p.seat) as DominoRecord[];
            const plays = mine.flatMap((r) => r.acts).filter((a) => a.type === 'play' && a.seat === p.seat);
            return {
              seat: p.seat,
              name: p.displayName,
              values: [
                // Partners win a hand together.
                count(mine, (r) => teams.some((t) => t.includes(p.seat) && t.includes(r.winner))),
                mine.reduce((sum, r) => sum + r.played[p.seat], 0),
                Math.max(0, ...plays.map((a) => (a.type === 'play' ? a.points : 0))),
              ],
            };
          }),
        }
      : {
          headings: ['Tricks', 'Called', 'Made', 'Alone', 'Euchred'],
          rows: seated.map((p) => {
            const mine = theirs(p.seat) as EuchreRecord[];
            const called = mine.filter((r) => r.maker === p.seat);
            return {
              seat: p.seat,
              name: p.displayName,
              values: [
                mine.reduce((sum, r) => sum + r.tricksWon[p.seat], 0),
                called.length,
                count(called, (r) => r.result !== 'euchred'),
                count(called, (r) => r.alone),
                count(called, (r) => r.result === 'euchred'),
              ],
            };
          }),
        };
  return { sides, hands, numbers };
}
