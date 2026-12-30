import { QUEEN_OF_SPADES } from '../engine/cards';
import { type HandRecord, tableTricksWon } from '../engine/scoring';
import type { GameStatus } from '../types';
import { sql } from './db';
import {
  type Occupant,
  type OccupantOf,
  type RemovedPlayer,
  type SeatedPlayer,
  getPlayers,
  occupants,
  removedPlayers,
} from './games';

export type { RemovedPlayer };

/** Display names by seat for one finished hand: the people who played it, not who sits there now. */
export function handNames(gameId: string, record: Pick<HandRecord, 'number' | 'numPlayers' | 'players'>): string[] {
  const occupant = occupants(getPlayers(gameId), removedPlayers(gameId));
  return Array.from({ length: record.numPlayers }, (_, seat) => occupant(record, seat)?.displayName ?? '');
}

/**
 * What the stats pages need from one finished hand: everything but the cards. User ids only (the
 * record's own `players`), never names, which are looked up fresh on every view.
 */
export interface HandFacts
  extends Pick<
    HandRecord,
    | 'number'
    | 'numPlayers'
    | 'passOffset'
    | 'scores'
    | 'hearts'
    | 'queen'
    | 'jack'
    | 'jackScored'
    | 'cribWinner'
    | 'cribPoints'
    | 'moon'
    | 'sun'
    | 'players'
  > {
  /** Tricks each seat won in play. Tricks played out on their own once nothing could score aren't anyone's doing. */
  tricks: number[];
  /** The seats the Q♠ was passed from and to, when it was passed. */
  queenPass: { from: number; to: number } | null;
  queenInCrib: boolean;
}

export function handFacts(r: HandRecord): HandFacts {
  const from = r.passes ? r.passes.findIndex((cards) => cards.includes(QUEEN_OF_SPADES)) : -1;
  return {
    number: r.number,
    numPlayers: r.numPlayers,
    passOffset: r.passOffset,
    scores: r.scores,
    hearts: r.hearts,
    queen: r.queen,
    jack: r.jack,
    jackScored: r.jackScored,
    cribWinner: r.cribWinner,
    cribPoints: r.cribPoints,
    moon: r.moon,
    sun: r.sun,
    players: r.players,
    tricks: tableTricksWon(r),
    queenPass: from < 0 ? null : { from, to: (from + r.passOffset) % r.numPlayers },
    queenInCrib: r.crib.includes(QUEEN_OF_SPADES),
  };
}

/*
 * Reading and parsing every stored hand on each view of /stats or a scoreboard costs more as the
 * season goes on, so each game's hands are worked out once and kept here, one entry per game.
 *
 * Hands are only ever added after the newest one, or cut from the end (a playtest's undo). So the
 * newest hand's stored record tells whether anything changed, and the record we last had tells
 * whether only new hands came since: then only those are read. Anything else reads the game afresh.
 * Seats and removals aren't part of it: who played a seat is worked out on each view.
 *
 * Module state, not on globalThis like the bot timers: after a reload in dev it should start afresh.
 */
interface StoredRow {
  number: number;
  record: string;
  completedAt: number;
}
interface MemoEntry {
  newest: StoredRow;
  hands: readonly HandFacts[];
}

/** Games kept at most, far more than the family will ever have; the one viewed longest ago goes first. */
const MEMO_GAMES = 500;
const memo = new Map<string, MemoEntry>();

// The time as well as the text: a playtest undo can take back several hands and replay the newest one word for word.
const sameRow = (a: StoredRow, b: StoredRow | undefined) =>
  !!b && a.number === b.number && a.completedAt === b.completedAt && a.record === b.record;

function readHands(gameId: string, after: number): HandFacts[] {
  const rows = sql('SELECT record FROM hands WHERE game_id = ? AND number > ? ORDER BY number').all(gameId, after) as { record: string }[];
  return rows.map((r) => handFacts(JSON.parse(r.record) as HandRecord));
}

const storedRow = (gameId: string, number: number) =>
  sql('SELECT number, record, completed_at AS completedAt FROM hands WHERE game_id = ? AND number = ?').get(gameId, number) as StoredRow | undefined;

/** Every finished hand of a game, oldest first. Shared between views, so never change it in place. */
export function storedHands(gameId: string): readonly HandFacts[] {
  const had = memo.get(gameId);
  // Taken out and put back, so the Map's order runs from the game viewed longest ago.
  memo.delete(gameId);
  const newest = sql('SELECT number, record, completed_at AS completedAt FROM hands WHERE game_id = ? ORDER BY number DESC LIMIT 1').get(gameId) as StoredRow | undefined;
  if (!newest) return [];
  let hands: readonly HandFacts[];
  if (had && sameRow(had.newest, newest)) hands = had.hands;
  else if (had && newest.number > had.newest.number && sameRow(had.newest, storedRow(gameId, had.newest.number)))
    hands = [...had.hands, ...readHands(gameId, had.newest.number)];
  else hands = readHands(gameId, 0);
  memo.set(gameId, { newest, hands });
  if (memo.size > MEMO_GAMES) memo.delete(memo.keys().next().value!);
  return hands;
}

/** Forget every game's hands. For tests, which change stored hands behind the server's back. */
export function forgetStoredHands() {
  memo.clear();
}

export interface PlayerStats {
  userId: number;
  name: string;
  isBot: boolean;
  hands: number;
  total: number;
  queens: number;
  jacks: number;
  cribs: number;
  /** Sum of point values of the cribs this player won. */
  cribValue: number;
  moons: number;
  suns: number;
  /** Hands finished at zero points or better. */
  clean: number;
  hearts: number;
  tricks: number;
  best: number | null;
  worst: number | null;
  /** Hands where this player had the lowest score (ties count). */
  handWins: number;
  queenPassed: number;
  queenReceived: number;
  /** Times someone else shot the moon or sun on you. */
  shotOn: number;
}

function emptyStats(p: Occupant): PlayerStats {
  return {
    userId: p.userId,
    name: p.displayName,
    isBot: p.isBot,
    hands: 0,
    total: 0,
    queens: 0,
    jacks: 0,
    cribs: 0,
    cribValue: 0,
    moons: 0,
    suns: 0,
    clean: 0,
    hearts: 0,
    tricks: 0,
    best: null,
    worst: null,
    handWins: 0,
    queenPassed: 0,
    queenReceived: 0,
    shotOn: 0,
  };
}

function accumulate(stats: Map<number, PlayerStats>, hand: HandFacts, occupant: OccupantOf) {
  const n = hand.numPlayers;
  const low = Math.min(...hand.scores);
  const players = Array.from({ length: n }, (_, seat) => occupant(hand, seat));
  for (let seat = 0; seat < n; seat++) {
    const p = players[seat];
    if (!p) continue;
    let s = stats.get(p.userId);
    if (!s) stats.set(p.userId, (s = emptyStats(p)));
    const score = hand.scores[seat];
    s.hands += 1;
    s.total += score;
    if (hand.queen === seat) s.queens += 1;
    if (hand.jack === seat) s.jacks += 1;
    if (hand.cribWinner === seat) {
      s.cribs += 1;
      s.cribValue += hand.cribPoints;
    }
    if (hand.moon === seat) s.moons += 1;
    if (hand.sun === seat) s.suns += 1;
    const shooter = hand.sun ?? hand.moon;
    if (shooter !== null && shooter !== seat) s.shotOn += 1;
    if (score <= 0) s.clean += 1;
    s.hearts += hand.hearts[seat];
    s.tricks += hand.tricks[seat];
    s.best = s.best === null ? score : Math.min(s.best, score);
    s.worst = s.worst === null ? score : Math.max(s.worst, score);
    if (score === low) s.handWins += 1;
  }
  if (hand.queenPass) {
    const { from, to } = hand.queenPass;
    const giver = players[from] && stats.get(players[from].userId);
    const taker = players[to] && stats.get(players[to].userId);
    if (giver) giver.queenPassed += 1;
    if (taker) taker.queenReceived += 1;
  }
}

export interface ScoreSeries {
  userId: number;
  name: string;
  /** Running total after each hand (index 0 = after hand 1). */
  totals: number[];
}

export interface GameStats {
  /** Everyone seated, then anyone removed who finished a hand first. */
  players: PlayerStats[];
  /** By seat, whoever played it: a seat's total is the game's. */
  series: ScoreSeries[];
  hands: readonly HandFacts[];
  seated: SeatedPlayer[];
  /** People the host removed mid-game, earliest first. */
  removed: RemovedPlayer[];
}

export function gameStats(gameId: string): GameStats {
  const seated = getPlayers(gameId);
  const removed = removedPlayers(gameId);
  const hands = storedHands(gameId);
  const occupant = occupants(seated, removed);
  const stats = new Map<number, PlayerStats>();
  for (const p of seated) stats.set(p.userId, emptyStats(p));
  const departed = removed.filter((r) => r.throughHand > 0 && !stats.has(r.userId));
  for (const r of departed) stats.set(r.userId, emptyStats({ userId: r.userId, displayName: r.displayName, isBot: false }));
  for (const h of hands) accumulate(stats, h, occupant);
  const series = seated.map((p) => {
    let running = 0;
    return { userId: p.userId, name: p.displayName, totals: hands.map((h) => (running += h.scores[p.seat] ?? 0)) };
  });
  const players = [...seated.map((p) => p.userId), ...departed.map((r) => r.userId)].map((id) => stats.get(id)!);
  return { players, series, hands, seated, removed };
}

export interface GameSummary {
  id: string;
  name: string;
  status: GameStatus;
  handsPlayed: number;
  playerCount: number;
  myScore: number;
  rank: number;
  won: boolean;
  updatedAt: number;
  /** The host took you out of this game. Its numbers are then only the hands you played. */
  removed: boolean;
  /** Hands credited to you in this game. */
  myHands: number;
}

export interface UserOverview {
  me: PlayerStats;
  everyone: PlayerStats[];
  games: GameSummary[];
  gamesFinished: number;
  gamesWon: number;
}

/** Lifetime stats for a user, plus everyone they've shared a table with. */
export function userOverview(userId: number, displayName: string): UserOverview {
  // The games you're seated at, and any you were removed from (rp is set only for those). Only the
  // two things needed from each game's state, rather than the whole of it with the hand in progress.
  const rows = sql(
    `SELECT g.id, g.name, g.status, json_extract(g.state, '$.scores') AS scores, json_extract(g.state, '$.handsPlayed') AS hands_played,
       g.updated_at, rp.through_hand, rp.removed_at FROM games g
     LEFT JOIN removed_players rp ON rp.game_id = g.id AND rp.user_id = ?
     WHERE g.id IN (SELECT game_id FROM game_players WHERE user_id = ? UNION SELECT game_id FROM removed_players WHERE user_id = ?)
       AND g.status != 'lobby' AND g.mode = 'normal' AND (g.kind = 'hearts' OR g.state IS NOT NULL)
     ORDER BY COALESCE(rp.removed_at, g.updated_at) DESC`,
  ).all(userId, userId, userId) as {
    id: string;
    name: string;
    status: GameStatus;
    /** JSON text of the running totals, or null. */
    scores: string | null;
    hands_played: number | null;
    updated_at: number;
    through_hand: number | null;
    removed_at: number | null;
  }[];

  const stats = new Map<number, PlayerStats>();
  const games: GameSummary[] = [];
  for (const row of rows) {
    const seated = getPlayers(row.id);
    const occupant = occupants(seated, removedPlayers(row.id));
    const mySeat = seated.find((p) => p.userId === userId)?.seat;
    // Removed: only the hands you were there for, as you shared them with the rest of the table.
    const through = mySeat === undefined ? (row.through_hand ?? 0) : Infinity;
    let myHands = 0;
    let myTotal = 0;
    for (const h of storedHands(row.id)) {
      if (h.number > through) continue;
      accumulate(stats, h, occupant);
      for (let seat = 0; seat < h.numPlayers; seat++) {
        if (occupant(h, seat)?.userId !== userId) continue;
        myHands += 1;
        myTotal += h.scores[seat];
      }
    }
    if (mySeat === undefined) {
      games.push({
        id: row.id,
        name: row.name,
        status: row.status,
        handsPlayed: through,
        playerCount: seated.length,
        myScore: myTotal,
        rank: 0,
        won: false,
        updatedAt: row.removed_at ?? row.updated_at,
        removed: true,
        myHands,
      });
      continue;
    }
    const scores: number[] = row.scores ? JSON.parse(row.scores) : [];
    const myScore = scores[mySeat] ?? 0;
    const handsPlayed = row.hands_played ?? 0;
    const rank = 1 + scores.filter((s) => s < myScore).length;
    games.push({
      id: row.id,
      name: row.name,
      status: row.status,
      handsPlayed,
      playerCount: seated.length,
      myScore,
      rank,
      won: row.status === 'finished' && handsPlayed > 0 && rank === 1,
      updatedAt: row.updated_at,
      removed: false,
      myHands,
    });
  }
  const me = stats.get(userId) ?? emptyStats({ userId, displayName, isBot: false });
  const everyone = [...stats.values()].sort((a, b) => b.hands - a.hands || a.name.localeCompare(b.name));
  // A game you were removed from isn't one you finished, or could win.
  const finished = games.filter((g) => !g.removed && g.status === 'finished' && g.handsPlayed > 0);
  return { me, everyone, games, gamesFinished: finished.length, gamesWon: finished.filter((g) => g.won).length };
}

export const pct = (part: number, whole: number) => (whole ? (100 * part) / whole : 0);
export const avg = (sum: number, count: number) => (count ? sum / count : 0);
