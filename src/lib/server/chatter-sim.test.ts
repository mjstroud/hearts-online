import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Rng } from '../engine/cards';
import { type GameState, aiStep } from '../engine/game';
import { dealHand } from '../engine/hand';
import { DEFAULT_SETTINGS } from '../engine/rules';
import { faceUpMark, tableEvents } from '../engine/table-events';
import { CATS, type CatPersonality, DEFAULT_CAT, personalityOf } from './cats';

// A throwaway database, set before the server modules open it: chatter.ts brings db.ts along, though nothing here uses it.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hearts-chatter-sim-'));
process.env.DATABASE_PATH = path.join(dir, 'test.db');
const { biggest, reactionTo } = await import('./chatter');

/** The same dice every run, so the numbers below never wobble. */
function seeded(seed: number): Rng {
  let x = seed >>> 0 || 1;
  return (max) => {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    return (x >>> 0) % max;
  };
}

const USERNAMES = Object.keys(CATS);

interface Tally {
  hands: number;
  said: number;
  thrown: number;
}

/**
 * Whole hands at a table of `players`, through the real engine and reactionTo, with no cooldowns and
 * nothing waiting (both only ever make a cat quieter). Each hand seats a fresh line-up of `cats(rng)`
 * real cats in random seats, with people in the rest, each the personality `who` gives it. How often
 * each cat speaks per hand it sat in, how many of those were throws, and the whole table's reactions
 * per hand.
 */
function simulate(players: number, hands: number, cats: (rng: Rng) => number, seed: number, who: (username: string) => CatPersonality = personalityOf) {
  const rng = seeded(seed);
  const tally = new Map(USERNAMES.map((u): [string, Tally] => [u, { hands: 0, said: 0, thrown: 0 }]));
  const settings = DEFAULT_SETTINGS;
  let said = 0;
  for (let n = 1; n <= hands; n++) {
    const pool = [...USERNAMES];
    const lineUp: (string | null)[] = Array.from({ length: players }, () => null);
    for (let k = cats(rng); k > 0; k--) {
      const empty = lineUp.flatMap((u, seat) => (u === null ? [seat] : []));
      lineUp[empty[rng(empty.length)]] = pool.splice(rng(pool.length), 1)[0];
    }
    const seats = lineUp.map((u, seat) => ({ seat, userId: 100 + seat, username: u ?? `person-${seat}`, isBot: u !== null }));
    for (const s of seats) if (s.isBot) tally.get(s.username)!.hands++;
    // Hand n, so the passes go round as in a real game (every fourth or fifth hand a keep).
    const hand = dealHand(n, players, rng);
    const game: GameState = { numPlayers: players, hand, scores: seats.map(() => 0), handsPlayed: n - 1, lastHand: null, over: false };
    while (game.hand === hand) {
      const mark = faceUpMark(game);
      aiStep(game, settings, () => true, rng);
      const event = biggest(tableEvents(mark, game, settings));
      const r = event && reactionTo(event, seats, rng, { cats: who });
      if (!r) continue;
      const t = tally.get(seats.find((s) => s.userId === r.cat)!.username)!;
      t.said++;
      if (r.to !== null) t.thrown++;
      said++;
    }
  }
  return { tally, table: said / hands };
}

/** A line-up from one cat to all but one seat (someone has to be watching for a cat to speak). */
const anyCats = (players: number) => (rng: Rng) => 1 + rng(players - 1);
/** The chattiest table there is: one person and every other seat a cat. */
const allButOne = (players: number) => () => players - 1;

const perHand = (t: Tally) => t.said / t.hands;
const throwShare = (t: Tally) => (t.said ? t.thrown / t.said : 0);

/** CHATTER_SIM=1 prints the numbers (with the verbose reporter), for a look at how chatty the cats are. */
function report(label: string, { tally, table }: ReturnType<typeof simulate>) {
  if (!process.env.CHATTER_SIM) return;
  const rows = [...tally].map(([u, t]) => `  ${u.padEnd(6)} ${String(t.hands).padStart(5)} hands  ${perHand(t).toFixed(2)} a hand  ${(100 * throwShare(t)).toFixed(0).padStart(3)}% throws`);
  console.log(`${label}: ${table.toFixed(2)} reactions a hand at the table\n${rows.join('\n')}`);
}

describe('the cats over many hands, before cooldowns', () => {
  for (const players of [4, 5]) {
    it(`at ${players} players, every cat speaks now and then, and lightly`, () => {
      const mixed = simulate(players, 1000, anyCats(players), players);
      const crowded = simulate(players, 1000, allButOne(players), players * 10);
      report(`${players} players, 1 to ${players - 1} cats`, mixed);
      report(`${players} players, ${players - 1} cats`, crowded);
      // The Phase 4a cat in every seat, to compare.
      if (process.env.CHATTER_SIM) report(`${players} players, ${players - 1} Phase 4a cats`, simulate(players, 1000, allButOne(players), players * 10, () => DEFAULT_CAT));
      for (const [username, t] of [...mixed.tally, ...crowded.tally]) {
        expect(t.hands, username).toBeGreaterThan(100);
        expect(perHand(t), username).toBeGreaterThan(0.05);
        // "Lightly" (decision 22): never as much as one reaction in every few tricks, even at the chattiest table.
        expect(perHand(t), username).toBeLessThan(1.5);
        expect(throwShare(t), username).toBeLessThan(0.6);
      }
      // A whole table of cats, between them, still speaks only a few times a hand.
      expect(crowded.table).toBeLessThan(5);
      // The mild and the timid say less than the aggressive one.
      for (const username of ['bot-2', 'bot-5']) expect(perHand(mixed.tally.get(username)!)).toBeLessThan(perHand(mixed.tally.get('bot-3')!));
      // Under a second by itself, but the suite plays thousands of games at once.
    }, 20_000);
  }
});
