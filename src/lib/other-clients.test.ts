import { describe, expect, it } from 'vitest';
import { dominoBoard, dominoLines, finishDominoes, justScored, predictDominoes, totalsAfter } from './dominoes-client';
import type { Rng } from './engine/cards';
import { dominoes } from './engine/dominoes/engine';
import { DEFAULT_DOMINO_RULES, type DominoRules, type DominoSummary } from './engine/dominoes/types';
import { packBoard, unpackBoard } from './engine/dominoes/wire';
import { euchre } from './engine/euchre/engine';
import { DEFAULT_EUCHRE_RULES, type EuchreRules } from './engine/euchre/types';
import type { Engine, MoveContext } from './engine/table';
import { euchreBoard, euchreLines, finishEuchre, predictEuchre } from './euchre-client';
import type { GameView } from './types';

/**
 * Ground rule 1: your own move shows at once, before the server answers. So what the browser draws has to be
 * what the server then says, or the table jumps. These play whole games and compare the two after every move.
 */
function seeded(seed: number): Rng {
  let s = seed >>> 0;
  return (n) => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return Math.floor((s / 2 ** 32) * n);
  };
}

/** One seat's view, with the fields the browser's half reads (as otherView and buildView in games.ts make them). */
function viewOf(engine: Engine, state: any, seat: number, rules: unknown, scoreLimit: number): GameView {
  const board = state.over ? null : engine.board(state, seat, rules);
  const toAct = engine.seatsToAct(state);
  return {
    kind: engine.kind,
    rules,
    settings: { scoreLimit },
    board: board && engine.kind === 'dominoes' ? packBoard(board as any) : board,
    teams: engine.teams(rules, state.numPlayers),
    players: engine.totals(state).map((score, s) => ({ seat: s, score, name: `P${s}` })),
    me: { seat, userId: seat, isOwner: false },
    toAct,
    yourTurn: toAct.includes(seat),
    round: state.lastHand ? engine.summary(state.lastHand) : null,
  } as unknown as GameView;
}

/** Plays a game with the cats' choices, handing over every seat's view before and after each move. */
function playOut(engine: Engine, players: number, rules: unknown, seed: number, limit: number, each: (step: Step) => void) {
  const rng = seeded(seed);
  const state: any = engine.newGame(players, rules, rng);
  const ctx: MoveContext<unknown> = { rules, scoreLimit: limit, rng };
  for (let i = 0; !state.over; i++) {
    if (i > 5000) throw new Error('never ended');
    const seat = engine.seatsToAct(state)[0];
    const views = () => Array.from({ length: players }, (_, s) => viewOf(engine, state, s, rules, limit));
    const before = views();
    const move = engine.botMove(engine.board(state, seat, rules)!, rules, rng);
    const { completed } = engine.move(state, seat, move, ctx);
    each({ seat, move, before, after: views(), ended: !!completed });
  }
}
interface Step {
  seat: number;
  move: unknown;
  before: GameView[];
  after: GameView[];
  ended: boolean;
}

const D = dominoes as unknown as Engine;
const E = euchre as unknown as Engine;

const DOMINO_TABLES: [number, Partial<DominoRules>][] = [
  [2, {}],
  [3, { spinner: 'every', draw: true }],
  [4, { teams: true, tiles: 7 }],
  [4, { spinner: 'none', scoring: 'fives', draw: true }],
  [5, { spinner: 'every', scoring: 'threes', leftovers: false }],
];

describe('a domino table in the browser', () => {
  it.each(DOMINO_TABLES)('shows your own tile just as the server then does (%i players, %o)', (players, some) => {
    const rules = { ...DEFAULT_DOMINO_RULES, ...some };
    let plays = 0;
    let hands = 0;
    const ends = new Set<string>();
    for (let seed = 1; seed <= 6; seed++) {
      playOut(D, players, rules, seed, 150, ({ seat, move, before, after, ended }) => {
        const guess = predictDominoes(before[seat], move);
        if ((move as { type: string }).type !== 'play') return expect(guess).toBeNull();
        plays++;
        if (!ended) {
          expect(dominoBoard(guess!)).toEqual(dominoBoard(after[seat]));
          expect(guess!.players).toEqual(after[seat].players);
          expect([guess!.toAct, guess!.yourTurn]).toEqual([after[seat].toAct, after[seat].yourTurn]);
          return;
        }
        // Nobody's waited for, whether the hand is done or the limit was reached in the middle of it.
        const how = (after[seat].round as unknown as DominoSummary).how;
        ends.add(how);
        if (how !== 'blocked') expect(guess!.toAct).toEqual([]);
        // Everyone sees the hand end on the same line, whoever played the last tile.
        hands++;
        const round = after[seat].round!;
        const held = before.map((v, s) => finishDominoes(s === seat ? guess! : v, round));
        const line = dominoBoard(held[seat]!)!.line;
        expect(line).toHaveLength(dominoBoard(before[seat])!.line.length + 1);
        for (const h of held) {
          expect(dominoBoard(h!)!.line).toEqual(line);
          expect(h!.players.map((p) => p.score)).toEqual(held[seat]!.players.map((p) => p.score));
        }
      });
    }
    expect(plays).toBeGreaterThan(100);
    expect(hands).toBeGreaterThan(5);
    expect(ends).toContain('limit');
  });

  it.each(DOMINO_TABLES)('keeps the last hand’s totals still while the next is played (%i players, %o)', (players, some) => {
    let last: number[] | null = null;
    let moved = 0;
    playOut(D, players, { ...DEFAULT_DOMINO_RULES, ...some }, 3, 500, ({ after, ended }) => {
      const [view] = after;
      if (ended) last = view.players.map((p) => p.score);
      if (!last) return;
      expect(totalsAfter(view, view.round!.number)).toEqual(last);
      if (view.players.some((p, i) => p.score !== last![i])) moved++;
    });
    expect(moved).toBeGreaterThan(3);
  });

  it('says what each move did, once', () => {
    const names = (s: number) => (s === 0 ? 'You' : `P${s}`);
    const said = new Set<string>();
    playOut(D, 3, DEFAULT_DOMINO_RULES, 4, 1000, ({ before, after }) => {
      const [was, now] = [dominoBoard(before[0])!, dominoBoard(after[0])];
      if (!now) return;
      for (const l of dominoLines(was, now, names, 0)) said.add(`${l.name}${l.post}`.replace(/\d+/g, '#'));
      expect(dominoLines(now, now, names, 0)).toEqual([]);
      // Taken back: nobody has just scored.
      if (now.line.length > was.line.length) expect(dominoLines(now, was, names, 0)).toEqual([]);
    });
    expect([...said]).toEqual(
      expect.arrayContaining(['You score #', 'P# scores #', 'P# scores #, double for #', 'You have one tile left', 'P# has one tile left', 'P# scores #, one tile left']),
    );
  });

  it('pops up the points a tile made, once, for whoever made them', () => {
    let scores = 0;
    playOut(D, 3, DEFAULT_DOMINO_RULES, 4, 1000, ({ seat, move, before, after }) => {
      const [was, now] = [dominoBoard(before[0])!, dominoBoard(after[0])];
      if (!now || now.handNumber !== was.handNumber) return;
      const made = now.points[seat] - was.points[seat];
      const popped = justScored(was, now);
      expect(popped).toEqual(made ? { tile: (move as { tile: string }).tile, points: made } : null);
      if (!popped) return;
      scores++;
      // The server's word on your own tile, and a tile taken back, are no news.
      expect(justScored(now, now)).toBeNull();
      expect(justScored(now, was)).toBeNull();
      expect(justScored(null, now)).toBeNull();
    });
    expect(scores).toBeGreaterThan(3);
  });

  it('says a pass, and nothing when one is undone', () => {
    const names = (s: number) => (s === 0 ? 'You' : `P${s}`);
    let passes = 0;
    playOut(D, 3, DEFAULT_DOMINO_RULES, 4, 1000, ({ move, before, after }) => {
      const [was, now] = [dominoBoard(before[0])!, dominoBoard(after[0])];
      if (!now || now.handNumber !== was.handNumber || (move as { type: string }).type !== 'pass') return;
      passes++;
      expect(dominoLines(was, now, names, 0)).toHaveLength(1);
      // The tile before it is on top again, but it scored a while ago.
      if (was.recent.at(-1)?.type !== 'play') return;
      expect(justScored(now, was)).toBeNull();
      expect(dominoLines(now, was, names, 0)).toEqual([]);
    });
    expect(passes).toBeGreaterThan(3);
  });

  it('packs a board and puts it back together', () => {
    playOut(D, 5, { ...DEFAULT_DOMINO_RULES, spinner: 'every' }, 9, 200, ({ after }) => {
      for (const v of after) {
        const full = dominoBoard(v);
        if (full) expect(unpackBoard(JSON.parse(JSON.stringify(packBoard(full))))).toEqual(full);
      }
    });
  });
});

describe('a Euchre table in the browser', () => {
  it.each([[true], [false]])('shows your own bid, discard and card just as the server then does (stick the dealer: %s)', (stickDealer) => {
    const rules: EuchreRules = { ...DEFAULT_EUCHRE_RULES, stickDealer };
    const seen: Record<string, number> = {};
    let hands = 0;
    for (let seed = 1; seed <= 25; seed++) {
      playOut(E, 4, rules, seed, 10, ({ seat, move, before, after, ended }) => {
        const type = (move as { type: string }).type;
        const guess = predictEuchre(before[seat], move);
        const was = euchreBoard(before[seat])!;
        // Only a hand thrown in is left to the server.
        if (!guess) return expect([type, was.dealer, was.phase]).toEqual(['pass', seat, 'call']);
        seen[type] = (seen[type] ?? 0) + 1;
        const g = euchreBoard(guess)!;
        if (ended) {
          hands++;
          const round = after[seat].round!;
          const held = before.map((v, s) => finishEuchre(s === seat ? guess : v, round));
          for (const h of held) expect(euchreBoard(h!)!.current).toEqual((round as any).finalTrick);
          return;
        }
        const now = euchreBoard(after[seat])!;
        if (g.turn < 0) {
          // The trick is full: the server says who took it.
          expect(g.current!.plays).toEqual(now.lastTrick!.plays);
          expect([g.myHand, g.handSizes]).toEqual([now.myHand, now.handSizes]);
          return;
        }
        // Whether you may bid is the server's to say.
        expect({ ...g, bid: null }).toEqual({ ...now, bid: null });
        expect([guess.toAct, guess.yourTurn]).toEqual([after[seat].toAct, after[seat].yourTurn]);
      });
    }
    expect(Object.keys(seen).sort()).toEqual(['call', 'discard', 'order', 'pass', 'play']);
    expect(hands).toBeGreaterThan(100);
  });

  it('says who called, and who took each trick', () => {
    const said = new Set<string>();
    for (let seed = 1; seed <= 10; seed++) {
      playOut(E, 4, DEFAULT_EUCHRE_RULES, seed, 10, ({ before, after }) => {
        const [was, now] = [euchreBoard(before[0])!, euchreBoard(after[0])];
        const names = (s: number) => (s ? `P${s}` : 'You');
        if (now) for (const l of euchreLines(was, now, names, 0)) said.add(`${l.name}${l.post}`);
        // Taken back (refused, or lost on the way): nobody has just done anything.
        if (now && now.handNumber === was.handNumber) expect(euchreLines(now, was, names, 0)).toEqual([]);
      });
    }
    const all = [...said].join('|');
    expect(all).toMatch(/You take it/);
    expect(all).toMatch(/P\d takes it/);
    expect(all).toMatch(/P\d calls (hearts|spades|clubs|diamonds)/);
  });
});
