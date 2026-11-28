/**
 * The cats' light chatter (Phase 4a): now and then a real cat at the table answers a face-up moment,
 * or a throw that hit it, with an emote or a throw of its own. At most one cat per moment, under the
 * same 15s cooldown as everyone's taunts. How often each cat speaks up, and what it says, is its
 * personality (cats.ts). What a cat says depends only on the moment, who sits where and the dice,
 * never on its own hand, its pass, the crib, its legal plays or a queued card, or the table could read
 * hidden cards from it (ground rule 7). It runs after a change is saved, so nothing here ever throws.
 */
import { type Rng, secureRng } from '../engine/cards';
import type { TableEvent } from '../engine/table-events';
import { summarizeHand } from '../engine/view';
import { SHOT_MS, finalTrickHoldMs } from '../moments';
import { THROW_LANDS_MS } from '../taunt-client';
import { tauntById } from '../taunts';
import { type CatPersonality, type Moment, personalityOf } from './cats';
import { sql } from './db';
import { type SeatedPlayer, getPlayers, loadGame } from './games';
import { subscribers } from './hub';
import { sendTaunt, takeTauntCooldown, tauntCoolingDown } from './taunting';

/**
 * When a person eats the Q♠ or shoots, some cat has a word about 1 time in 8, however many cats sit
 * there. Which cat it is goes by their onlooker weights.
 */
const ONLOOKER_ONE_IN = 8;

/** Biggest first: only the biggest moment of a change gets a reaction. */
const PRIORITY: readonly Moment[] = ['shot', 'queen', 'hearts', 'jack', 'trick'];

type Range = readonly [number, number];
/** An ordinary moment, once the card has landed (ms). */
const MOMENT_MS: Range = [700, 1500];
/** A reply to a throw: after it has landed on every screen (the slowest lands at THROW_LANDS_MS). */
const HIT_MS: Range = [THROW_LANDS_MS + 200, THROW_LANDS_MS + 900];
/** Added after the hand-end sequence, so every screen has shown the result first. */
const HAND_END_MARGIN_MS = 1000;

/**
 * Tests switch the chatter off (vitest.setup.ts), or on with dice they script, through this. Nothing
 * sets it in production, where the chatter is on with secure dice.
 */
interface ChatterControl {
  off?: boolean;
  rng?: Rng;
  /** Who each cat is, by username: cats sit down at random, so tests pin their personalities here. */
  cats?: (username: string) => CatPersonality;
}

const g = globalThis as typeof globalThis & {
  __heartsChatter?: ChatterControl;
  __heartsCatTimers?: Map<string, ReturnType<typeof setTimeout>>;
};
/** One pending reaction per game, on timers of its own: rescheduleBots clears botTimers on every move. */
const timers: Map<string, ReturnType<typeof setTimeout>> = (g.__heartsCatTimers ??= new Map());

/** What one cat will say: an emote (`to` null) or a throw at someone. */
export interface Reaction {
  cat: number;
  taunt: string;
  to: number | null;
}

type Seat = Pick<SeatedPlayer, 'seat' | 'userId' | 'username' | 'isBot'>;

/** What reactionTo is told besides the moment and the seats. */
export interface Choosing {
  /** Who each cat is, by username. */
  cats?: (username: string) => CatPersonality;
  /** A cat still under its 15s cooldown here, so it's passed over rather than taking the game's one slot to say nothing. */
  cooling?: (userId: number) => boolean;
}

const chance = (rng: Rng, oneIn: number) => rng(oneIn) === 0;
const pick = <T>(rng: Rng, list: readonly T[]): T => list[list.length > 1 ? rng(list.length) : 0];
const between = (rng: Rng, [min, max]: Range) => min + rng(max - min + 1);
const momentOf = (e: TableEvent): Moment => (e.kind === 'sun' || e.kind === 'moon' ? 'shot' : e.kind);

/** One of the list, likelier the bigger its whole-number weight. With only one, there's nothing to roll. */
function weighted<T extends { weight: number }>(rng: Rng, list: readonly T[]): T {
  if (list.length === 1) return list[0];
  let roll = rng(list.reduce((sum, x) => sum + x.weight, 0));
  return list.find((x) => (roll -= x.weight) < 0) ?? list[list.length - 1];
}

/** The one moment of a change worth a reaction: the biggest, and the latest of those. */
function biggest(events: readonly TableEvent[]): TableEvent | null {
  let best: TableEvent | null = null;
  for (const e of events) if (!best || PRIORITY.indexOf(momentOf(e)) <= PRIORITY.indexOf(momentOf(best))) best = e;
  return best;
}

/**
 * Which cat (if any) reacts to a moment, and how. It's handed the moment, who sits where, who each cat
 * is and who's cooling down, nothing else, so no reaction can hang on a hidden card. Only real cats
 * react: a seat on autopilot is still a person's (isBot is false), and so is a seat in the final trick
 * the server plays for people.
 */
export function reactionTo(
  event: TableEvent,
  players: readonly Seat[],
  rng: Rng,
  { cats = personalityOf, cooling = () => false }: Choosing = {},
): Reaction | null {
  const moment = momentOf(event);
  const subject = players.find((p) => p.seat === event.seat);
  if (subject?.isBot) {
    // The cat's own moment is for that cat alone: if it's cooling down, or the dice say no, nobody speaks.
    const who = cats(subject.username);
    const own = who.says[moment].own;
    if (!own.length || cooling(subject.userId)) return null;
    if (!chance(rng, moment === 'trick' ? who.oneIn.trick : who.oneIn.involved)) return null;
    return { cat: subject.userId, taunt: pick(rng, own), to: null };
  }
  // A person's moment (the Q♠ or a shot, for the Phase 4a cat): one of the cats with a word for it may say it.
  const onlookers = players.flatMap((p) => {
    if (!p.isBot || cooling(p.userId)) return [];
    const who = cats(p.username);
    const other = who.says[moment].other ?? [];
    return other.length && who.onlooker > 0 ? [{ cat: p.userId, weight: who.onlooker, other }] : [];
  });
  if (!onlookers.length || !chance(rng, ONLOOKER_ONE_IN)) return null;
  const onlooker = weighted(rng, onlookers);
  return { cat: onlooker.cat, taunt: pick(rng, onlooker.other), to: null };
}

/** How a cat answers a throw that hit it, if it does. */
export function hitReaction(cat: number, from: number, thrown: string, rng: Rng, who: CatPersonality): Reaction | null {
  const says = who.hit[thrown];
  if (!says?.length || !chance(rng, who.oneIn.involved)) return null;
  if (who.throwsBack.includes(thrown) && chance(rng, who.oneIn.throwBack)) return { cat, taunt: thrown, to: from };
  return { cat, taunt: pick(rng, says), to: null };
}

/** Someone seated has the table open. Cats play on at tables nobody is watching, and that costs nothing. */
function watching(gameId: string, players: readonly Seat[]): boolean {
  const people = new Set(players.filter((p) => !p.isBot).map((p) => p.userId));
  return subscribers(gameId).some((s) => people.has(s.userId));
}

/**
 * A hand's end waits out the hand-end sequence every screen plays: the final trick held on the felt
 * for its messages (finalTrickHoldMs, as Game.svelte works it out), then any Sun or Moon banner.
 * Null once the game is over, as taunts are for play only.
 */
function handEndDelay(gameId: string): number | null {
  const game = loadGame(gameId);
  const record = game?.status === 'active' ? game.state?.lastHand : null;
  if (!record) return null;
  const s = summarizeHand(record);
  // With no earlier view, every card of the final trick counts as still to land: the longest wait.
  const hold = s.finalTrick ? finalTrickHoldMs(null, s.finalTrick, s, { names: [], me: null, jack: s.jackScored }) : 0;
  return hold + ((s.sun ?? s.moon) !== null ? SHOT_MS : 0) + HAND_END_MARGIN_MS;
}

function later(gameId: string, reaction: Reaction, delay: number) {
  timers.set(
    gameId,
    setTimeout(() => {
      timers.delete(gameId);
      say(gameId, reaction);
    }, delay),
  );
}

/**
 * Send a reaction whose time has come, if it still makes sense: the game still in play, the cat (and
 * whoever it throws at) still seated, someone still looking, and the cat off its cooldown here. The
 * cooldown starts only now: choosing the cat just peeked at it.
 */
function say(gameId: string, r: Reaction) {
  try {
    if (!subscribers(gameId).length) return;
    const row = sql('SELECT status FROM games WHERE id = ?').get(gameId) as { status: string } | undefined;
    if (row?.status !== 'active') return;
    const players = getPlayers(gameId);
    if (!players.some((p) => p.userId === r.cat && p.isBot)) return;
    if (r.to !== null && !players.some((p) => p.userId === r.to)) return;
    if (!watching(gameId, players) || !takeTauntCooldown(gameId, r.cat).ok) return;
    sendTaunt(gameId, { taunt: r.taunt, from: r.cat, to: r.to });
  } catch (err) {
    console.error(`Failed to send a cat’s taunt in game ${gameId}`, err);
  }
}

/**
 * The face-up moments a saved change made (tableEvents): maybe one cat reacts, a moment later. Called
 * after publish() by both places that play cards. Never throws.
 */
export function catsReact(gameId: string, events: readonly TableEvent[]): void {
  try {
    const { off, rng = secureRng, cats = personalityOf } = g.__heartsChatter ?? {};
    // This runs after every move, so the quick ways out come first.
    if (off || !events.length || timers.has(gameId) || !subscribers(gameId).length) return;
    const event = biggest(events)!;
    const players = getPlayers(gameId);
    if (!watching(gameId, players)) return;
    const reaction = reactionTo(event, players, rng, { cats, cooling: (cat) => tauntCoolingDown(gameId, cat) });
    if (!reaction) return;
    const delay = event.handEnd ? handEndDelay(gameId) : between(rng, MOMENT_MS);
    if (delay !== null) later(gameId, reaction, delay);
  } catch (err) {
    console.error(`Failed to plan a cat’s reaction in game ${gameId}`, err);
  }
}

/** A seated cat was just hit by a throw. It may answer, under its own per-game cooldown. Never throws. */
export function catHit(gameId: string, catUserId: number, fromUserId: number, tauntId: string): void {
  try {
    const { off, rng = secureRng, cats = personalityOf } = g.__heartsChatter ?? {};
    const thrown = tauntById(tauntId);
    if (off || thrown?.kind !== 'throw' || timers.has(gameId) || !subscribers(gameId).length) return;
    const players = getPlayers(gameId);
    const cat = players.find((p) => p.userId === catUserId && p.isBot);
    // A cat still cooling down stays quiet, and leaves the game's one slot free for another.
    if (!cat || tauntCoolingDown(gameId, catUserId) || !watching(gameId, players)) return;
    const reaction = hitReaction(catUserId, fromUserId, thrown.id, rng, cats(cat.username));
    if (reaction) later(gameId, reaction, between(rng, HIT_MS));
  } catch (err) {
    console.error(`Failed to plan a cat’s answer in game ${gameId}`, err);
  }
}

/** Drop a game's pending reaction: the game was deleted, or the playtest panel undid or redealt. */
export function clearCatReaction(gameId: string): void {
  const timer = timers.get(gameId);
  if (timer) clearTimeout(timer);
  timers.delete(gameId);
}
