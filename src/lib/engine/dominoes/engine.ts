import { type Rng, shuffle } from '../cards';
import { RuleError } from '../hand';
import { type Engine, type TableState, emptyTable, scoreRound } from '../table';
import type { TableEvent } from '../table-events';
import { chooseDominoMove } from './bot';
import { fits, fullSet, isTile, openPlaces, openTotal, paysDouble, placesFor, tilePips, tilesEach, usedUp, withTile } from './line';
import {
  DEFAULT_DOMINO_RULES,
  type DominoBoard,
  type DominoHand,
  type DominoMove,
  type DominoRecord,
  type DominoRules,
  type DominoState,
  type DominoSummary,
  type Tile,
} from './types';

/** `totals` isn't told the rules, so a game in pairs says so in its own state. */
type SavedState = DominoState & { pairs?: true };

const CHOICES: { readonly [K in keyof DominoRules]: readonly DominoRules[K][] } = {
  scoring: ['both', 'fives', 'threes', 'none'],
  spinner: ['first', 'every', 'none'],
  draw: [true, false],
  tiles: ['auto', 5, 6, 7],
  leftovers: [true, false],
  teams: [true, false],
};
const RULE_KEYS = Object.keys(CHOICES) as (keyof DominoRules)[];

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
/** Only what the object itself holds, never something it inherits. */
const own = (from: Record<string, unknown>, key: string): unknown => (Object.hasOwn(from, key) ? from[key] : undefined);
const allowed = (key: keyof DominoRules, value: unknown): boolean => (CHOICES[key] as readonly unknown[]).includes(value);

const pipsIn = (tiles: readonly Tile[]): number => tiles.reduce((sum, t) => sum + tilePips(t), 0);

function dealHand(number: number, numPlayers: number, leader: number | null, rules: DominoRules, rng: Rng): DominoHand {
  const boneyard = shuffle(fullSet(), rng);
  const each = tilesEach(rules, numPlayers);
  const hands = Array.from({ length: numPlayers }, () => boneyard.splice(0, each));
  const first = leader ?? rng(numPlayers);
  return {
    number,
    leader: first,
    turn: first,
    dealt: hands.map((h) => h.slice()),
    hands,
    boneyard,
    line: [],
    points: hands.map(() => 0),
    acts: [],
  };
}

function dealNext(state: SavedState, rules: DominoRules, rng: Rng): void {
  notePairs(state, rules);
  // Whoever won the last hand leads. After a tie, or a game's first deal, it's drawn by lot.
  state.hand = dealHand(state.handsPlayed + 1, state.numPlayers, state.lastHand?.winner ?? null, rules, rng);
}

function pairsIn(rules: DominoRules, numPlayers: number): number[][] | null {
  return rules.teams && numPlayers === 4 ? [[0, 2], [1, 3]] : null;
}

function notePairs(state: SavedState, rules: DominoRules): void {
  if (pairsIn(rules, state.numPlayers)) state.pairs = true;
  else delete state.pairs;
}

const handOf = (state: TableState<DominoHand, DominoRecord>): DominoHand | null => (state.over ? null : state.hand);

/** What a seat with nothing to play has to do, or null if it can play. */
function stuck(hand: DominoHand, seat: number, rules: DominoRules, open = openPlaces(hand.line, rules.spinner)): 'draw' | 'pass' | null {
  if (!hand.line.length || hand.hands[seat].some((t) => open.some((p) => fits(t, p.pip)))) return null;
  return rules.draw && hand.boneyard.length ? 'draw' : 'pass';
}

/**
 * Whether nobody can ever go on: no open number has a tile left, or there's nothing to draw and nobody holds
 * one that fits. The second tells the table only what a round of passes would.
 */
function isBlocked(hand: DominoHand, rules: DominoRules): boolean {
  const open = openPlaces(hand.line, rules.spinner);
  return usedUp(hand.line, open) || hand.hands.every((_, seat) => stuck(hand, seat, rules, open) === 'pass');
}

/** A move from a browser, rebuilt from checked fields so nothing else that was sent gets any further. */
function readMove(input: unknown): DominoMove {
  const type = isObject(input) ? own(input, 'type') : null;
  if (type === 'draw' || type === 'pass') return { type };
  if (!isObject(input) || type !== 'play') throw new RuleError('That move didn’t make sense.');
  const tile = own(input, 'tile');
  const on = own(input, 'on');
  const exit = own(input, 'exit');
  if (!isTile(tile)) throw new RuleError('That isn’t a domino.');
  if (!Number.isInteger(on) || !Number.isInteger(exit)) throw new RuleError('Choose where the tile goes.');
  return { type, tile, on: on as number, exit: exit as number };
}

/** Play a tile and say what it did. Throws before changing anything. */
function playTile(hand: DominoHand, seat: number, move: DominoMove & { type: 'play' }, rules: DominoRules): TableEvent[] {
  const { tile, on, exit } = move;
  if (!hand.hands[seat].includes(tile)) throw new RuleError('That tile is not in your hand.');
  const place = placesFor(tile, hand.line, openPlaces(hand.line, rules.spinner)).find((p) => p.on === on && p.exit === exit);
  if (!place) throw new RuleError(hand.line.length ? 'That tile doesn’t fit there.' : 'The first tile goes in the middle.');

  const { line, total, points } = withTile(hand.line, seat, tile, place, rules);
  hand.line = line;
  hand.hands[seat] = hand.hands[seat].filter((t) => t !== tile);
  hand.points[seat] += points;
  hand.acts.push({ type: 'play', seat, tile, on, exit, points, total });
  hand.turn = (seat + 1) % hand.hands.length;

  const events: TableEvent[] = [];
  if (points) events.push({ kind: 'trick', seat, handEnd: false });
  if (paysDouble(total, rules.scoring)) events.push({ kind: 'jack', seat, handEnd: false });
  return events;
}

/** Draw until something fits or the boneyard is empty. It stays this seat's turn. */
function drawTiles(hand: DominoHand, seat: number, rules: DominoRules): void {
  const open = openPlaces(hand.line, rules.spinner);
  const most = hand.boneyard.length;
  let count = 0;
  while (count < most) {
    const tile = hand.boneyard.pop()!;
    // On the end, in order: `drew` on the board is the last few tiles of the hand.
    hand.hands[seat].push(tile);
    count += 1;
    if (open.some((p) => fits(tile, p.pip))) break;
  }
  hand.acts.push({ type: 'draw', seat, count });
}

/** `ender` is who went out or reached the limit. A blocked hand's winner is worked out here. */
function makeRecord(hand: DominoHand, how: DominoRecord['how'], ender: number | null, rules: DominoRules): DominoRecord {
  const numPlayers = hand.hands.length;
  const sides = pairsIn(rules, numPlayers) ?? hand.hands.map((_, seat) => [seat]);
  const pips = hand.hands.map(pipsIn);
  const add = (seats: number[], values: number[]) => seats.reduce((sum, s) => sum + values[s], 0);
  const held = sides.map((seats) => add(seats, pips));

  let winner = ender;
  if (how === 'blocked') {
    const lowest = sides.filter((_, i) => held[i] === Math.min(...held));
    if (lowest.length === 1) {
      // Partners level with each other: whoever's turn would have come first.
      const wait = (seat: number) => (seat - hand.turn + numPlayers) % numPlayers;
      winner = lowest[0].reduce((a, b) => (pips[b] - pips[a] || wait(b) - wait(a)) < 0 ? b : a);
    }
  }
  const won = sides.findIndex((seats) => winner !== null && seats.includes(winner));
  // Everyone else's pips, all of them: nothing comes off for what the winner still holds. Reaching the limit
  // ends the game where it is, so then nobody's count.
  const bonus = won >= 0 && rules.leftovers && how !== 'limit' ? add([...held.keys()].filter((i) => i !== won), held) : 0;
  const scores = hand.points.map((_, seat) => {
    const side = sides.findIndex((seats) => seats.includes(seat));
    return add(sides[side], hand.points) + (side === won ? bonus : 0);
  });
  return {
    number: hand.number,
    numPlayers,
    scores,
    leader: hand.leader,
    how,
    winner,
    played: hand.points,
    bonus,
    left: hand.hands,
    dealt: hand.dealt,
    acts: hand.acts,
  };
}

/** The fewest pips in one hand worth the cats' sympathy when a hand ends. */
const STUCK_WITH = 15;

/** Whoever was left holding the most, now the hands are face up. Nobody in pairs, or when it's a tie. */
function mostLeft(record: DominoRecord, rules: DominoRules): number | null {
  if (pairsIn(rules, record.numPlayers)) return null;
  const pips = record.left.map(pipsIn);
  const most = Math.max(...pips);
  return most >= STUCK_WITH && pips.filter((p) => p === most).length === 1 ? pips.indexOf(most) : null;
}

export const dominoes: Engine<DominoState, DominoMove, DominoBoard, DominoRecord, DominoSummary, DominoRules> = {
  kind: 'dominoes',

  normalizeRules(input) {
    const rules = { ...DEFAULT_DOMINO_RULES };
    if (!isObject(input)) return rules;
    const good = RULE_KEYS.filter((key) => allowed(key, own(input, key)));
    Object.assign(rules, Object.fromEntries(good.map((key) => [key, input[key]])));
    // Without points for going out either, nobody could ever score and the game would never end.
    if (rules.scoring === 'none') rules.leftovers = true;
    return rules;
  },

  checkRules(input) {
    if (!isObject(input)) return false;
    return Object.keys(input).every((key) => Object.hasOwn(CHOICES, key) && allowed(key as keyof DominoRules, input[key]));
  },

  newGame(numPlayers, rules, rng) {
    const state: DominoState = emptyTable(numPlayers);
    dealNext(state, rules, rng);
    return state;
  },

  dealOn(state, rules, rng) {
    if (!state.over) throw new RuleError('The game is still going.');
    state.over = false;
    // Or the next hand would end the game again.
    delete state.endAfterHand;
    dealNext(state, rules, rng);
  },

  move(state, seat, input, { rules, scoreLimit, rng }) {
    const hand = handOf(state);
    if (!hand) throw new RuleError('The game is over.');
    if (seat !== hand.turn) throw new RuleError('It is not your turn.');
    const move = readMove(input);
    let events: TableEvent[] = [];
    if (move.type === 'play') events = playTile(hand, seat, move, rules);
    else {
      const next = stuck(hand, seat, rules);
      if (!next) throw new RuleError('You have a tile that fits, so you have to play.');
      if (move.type !== next) throw new RuleError(next === 'draw' ? 'Draw before you pass.' : 'There’s nothing to draw, so you have to pass.');
      if (next === 'draw') drawTiles(hand, seat, rules);
      else {
        hand.acts.push({ type: 'pass', seat });
        hand.turn = (seat + 1) % state.numPlayers;
      }
    }

    const totals = dominoes.totals(state);
    const top = Math.max(...totals);
    // The limit first, so a blocked hand's leftover pips can't overtake whoever got to the limit.
    const how = !hand.hands[seat].length ? 'out' : scoreLimit !== null && top >= scoreLimit ? 'limit' : isBlocked(hand, rules) ? 'blocked' : null;
    if (!how) return { completed: null, gameOver: false, events };

    // Almost always whoever just played. A limit the host has lowered can be behind somebody else already.
    const ahead = totals[seat] === top ? seat : totals.indexOf(top);
    const record = makeRecord(hand, how, how === 'out' ? seat : how === 'limit' ? ahead : null, rules);
    if (how !== 'blocked') events.push({ kind: 'sun', seat: record.winner!, handEnd: true });
    else if (move.type === 'play') events.push({ kind: 'bold', seat, handEnd: true });
    const loser = how === 'limit' ? null : mostLeft(record, rules);
    if (loser !== null) events.push({ kind: 'queen', seat: loser, handEnd: true });

    const gameOver = scoreRound(state, record, scoreLimit);
    if (!gameOver) dealNext(state, rules, rng);
    return { completed: record, gameOver, events: events.map((e) => ({ ...e, handEnd: true })) };
  },

  seatsToAct(state) {
    const hand = handOf(state);
    return hand ? [hand.turn] : [];
  },

  turnKey(state) {
    const hand = handOf(state);
    return hand ? `${hand.number}:${hand.acts.length}` : '';
  },

  started: (state) => !!handOf(state)?.acts.length,

  pace(state) {
    const hand = handOf(state);
    return hand && hand.number > 1 && !hand.acts.length ? 'dealt' : 'move';
  },

  forced(state, rules) {
    const hand = handOf(state);
    // Never a lone playable tile: playing it by itself would tell the table there was no choice.
    const type = hand && stuck(hand, hand.turn, rules);
    return type ? { type } : null;
  },

  isDown(state, seat, move) {
    const { type, tile } = (move ?? {}) as { type?: unknown; tile?: unknown };
    const hand = handOf(state);
    if (type !== 'play' || hand?.hands[seat]?.includes(tile as Tile)) return false;
    return [...(hand?.acts ?? []), ...(state.lastHand?.acts ?? [])].some((a) => a.type === 'play' && a.seat === seat && a.tile === tile);
  },

  botMove: chooseDominoMove,

  board(state, asked, rules) {
    const hand = handOf(state);
    if (!hand) return null;
    // Anything but a real seat sees what somebody watching would.
    const seat = asked !== null && Object.hasOwn(hand.hands, asked) ? asked : null;
    const mine = seat === null ? [] : hand.hands[seat];
    const open = openPlaces(hand.line, rules.spinner);
    const onTurn = seat !== null && seat === hand.turn;
    const last = hand.acts.findLast((a) => a.seat === seat);
    return {
      kind: 'dominoes',
      handNumber: hand.number,
      seat,
      turn: hand.turn,
      leader: hand.leader,
      line: hand.line.map((p) => ({ ...p })),
      open,
      total: openTotal(hand.line, rules.spinner),
      myHand: mine.slice(),
      legal: onTurn ? mine.map((tile) => ({ tile, places: placesFor(tile, hand.line, open) })).filter((l) => l.places.length) : [],
      stuck: onTurn ? stuck(hand, seat, rules, open) : null,
      counts: hand.hands.map((h) => h.length),
      boneyard: hand.boneyard.length,
      points: hand.points.slice(),
      recent: hand.acts.slice(-state.numPlayers).map((a) => ({ ...a })),
      drew: last?.type === 'draw' ? mine.slice(-last.count) : [],
    };
  },

  totals(state) {
    const points = handOf(state)?.points;
    if (!points) return state.scores.slice();
    const pairs = !!(state as SavedState).pairs;
    return state.scores.map((total, seat) => total + points[seat] + (pairs ? points[(seat + 2) % 4] : 0));
  },

  summary(record) {
    const last = record.acts.at(-1);
    return {
      number: record.number,
      scores: record.scores.slice(),
      how: record.how,
      winner: record.winner,
      played: record.played.slice(),
      bonus: record.bonus,
      left: record.left.map((h) => h.slice()),
      pips: record.left.map(pipsIn),
      last: last?.type === 'play' ? { seat: last.seat, tile: last.tile, on: last.on, exit: last.exit, points: last.points, total: last.total } : null,
    };
  },

  reveal: (state) => handOf(state)?.hands.map((h) => h.slice()) ?? [],

  teams: pairsIn,
};
