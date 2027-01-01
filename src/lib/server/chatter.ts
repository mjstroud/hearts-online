/**
 * The cats' light chatter (Phase 4a): now and then a real cat at the table answers a face-up moment,
 * or a throw that hit it, with an emote or a throw of its own. At most one cat per moment, under a
 * 15s cooldown of its own: longer than people's, so the chatter stays light. How often each cat speaks
 * up, what it says and whom it cheers or jeers is its personality (cats.ts). What a cat says depends only on the moment, who sits
 * where and the dice, never on its own hand, its pass, the crib, its legal plays or a queued card, or
 * the table could read hidden cards from it (ground rule 7). It runs after a change is saved, so
 * nothing here ever throws.
 */
import { type Rng, secureRng } from '../engine/cards';
import type { TableEvent } from '../engine/table-events';
import { summarizeHand } from '../engine/view';
import { LEFT_MS, SHOT_MS, finalTrickHoldMs } from '../moments';
import { THROW_LANDS_MS } from '../taunt-client';
import { tauntById } from '../taunts';
import { type CatPersonality, FEELINGS, type Feeling, type Moment, feelingFor, personalityOf } from './cats';
import { sql } from './db';
import { type SeatedPlayer, getPlayers, loadGame } from './games';
import { subscribers } from './hub';
import { CAT_COOLDOWN_MS, catCoolingDown, sendTaunt, takeTauntCooldown } from './taunting';

/**
 * When a person eats the Q♠ or shoots, some cat has a word about 1 time in 8, however many cats sit
 * there. Which cat it is goes by their onlooker weights.
 */
const ONLOOKER_ONE_IN = 8;

/**
 * When nobody else has spoken about a moment, the cats who feel something about whoever it's about may:
 * feelings whose weights add up to w speak about w times in N (always, from N up). Plain tricks come
 * every trick, so they get the biggest N.
 */
const FEELING_OUT_OF: Readonly<Record<Moment, number>> = { shot: 4, queen: 8, jack: 8, hearts: 24, trick: 96 };
/** A cat's two kinds of feeling, in the order they're drawn from. */
const FEELING_KINDS: readonly Feeling[] = ['rival', 'friend'];

/** Biggest first: only the biggest moment of a change gets a reaction. */
const PRIORITY: readonly Moment[] = ['shot', 'queen', 'hearts', 'jack', 'trick'];

type Range = readonly [number, number];
/** An ordinary moment, once the card has landed (ms). */
const MOMENT_MS: Range = [700, 1500];
/** A reply to a throw: after it has landed on every screen (the slowest lands at THROW_LANDS_MS). */
const HIT_MS: Range = [THROW_LANDS_MS + 200, THROW_LANDS_MS + 900];
/** Added after the hand-end sequence, so every screen has shown the result first. */
const HAND_END_MARGIN_MS = 1000;
/** The same wait at any other game, whose hand ends with a short pause and then the result. */
const OTHER_HAND_END_MS = 3500;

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
  /** Seats playing together. Partners share a moment, so a cat stays quiet about its partner's. */
  teams?: readonly number[][] | null;
}
type Lookup = NonNullable<Choosing['cats']>;
type Cooling = NonNullable<Choosing['cooling']>;

/** 1 in 1 is every time, with nothing to roll. */
const chance = (rng: Rng, oneIn: number) => oneIn <= 1 || rng(oneIn) === 0;
const pick = <T>(rng: Rng, list: readonly T[]): T => list[list.length > 1 ? rng(list.length) : 0];
const between = (rng: Rng, [min, max]: Range) => min + rng(max - min + 1);
const momentOf = (e: TableEvent): Moment => (e.kind === 'sun' || e.kind === 'moon' ? 'shot' : e.kind === 'bold' ? 'hearts' : e.kind);

/** One of the list, likelier the bigger its whole-number weight. With only one, there's nothing to roll. */
function weighted<T extends { weight: number }>(rng: Rng, list: readonly T[]): T {
  if (list.length === 1) return list[0];
  let roll = rng(list.reduce((sum, x) => sum + x.weight, 0));
  return list.find((x) => (roll -= x.weight) < 0) ?? list[list.length - 1];
}

/** The one moment of a change worth a reaction: the biggest, and the latest of those. */
export function biggest(events: readonly TableEvent[]): TableEvent | null {
  let best: TableEvent | null = null;
  for (const e of events) if (!best || PRIORITY.indexOf(momentOf(e)) <= PRIORITY.indexOf(momentOf(best))) best = e;
  return best;
}

/**
 * Which cat (if any) reacts to a moment, and how. It's handed the moment, who sits where, who each cat
 * is and who's cooling down, nothing else, so no reaction can hang on a hidden card. Only real cats
 * react: a seat on autopilot is still a person's (isBot is false), and so is a seat in the final trick
 * the server plays for people. A cat's own moment is its own to answer first, and a person's goes to
 * the onlookers; if that comes to nothing, the cats with feelings about whoever it is may have a go.
 */
export function reactionTo(
  event: TableEvent,
  players: readonly Seat[],
  rng: Rng,
  { cats = personalityOf, cooling = () => false, teams = null }: Choosing = {},
): Reaction | null {
  const moment = momentOf(event);
  const subject = players.find((p) => p.seat === event.seat);
  const pair = teams?.find((t) => t.includes(event.seat)) ?? [];
  const others = pair.length ? players.filter((p) => p.seat === event.seat || !pair.includes(p.seat)) : players;
  const first = subject?.isBot ? ownReaction(subject, moment, rng, cats, cooling) : onlookerReaction(moment, others, rng, cats, cooling);
  return first ?? (subject ? feelingReaction(subject, moment, others, rng, cats, cooling) : null);
}

/** A cat's own moment: it may say something about it, unless it's cooling down. */
function ownReaction(cat: Seat, moment: Moment, rng: Rng, cats: Lookup, cooling: Cooling): Reaction | null {
  const who = cats(cat.username);
  const own = who.says[moment].own;
  if (!own.length || cooling(cat.userId)) return null;
  if (!chance(rng, moment === 'trick' ? who.oneIn.trick : who.oneIn.involved)) return null;
  return { cat: cat.userId, taunt: pick(rng, own), to: null };
}

/** A person's moment (the Q♠ or a shot): one of the cats with a word for it may say it. */
function onlookerReaction(moment: Moment, players: readonly Seat[], rng: Rng, cats: Lookup, cooling: Cooling): Reaction | null {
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

/**
 * Nobody has spoken about the moment yet: another cat who likes or spars with whoever it's about may.
 * Each feeling has its own share, so a cat who feels both ways about someone may cheer or jeer. A throw
 * goes at whoever the moment is about. With no such feelings at the table, nothing is rolled.
 */
function feelingReaction(subject: Seat, moment: Moment, players: readonly Seat[], rng: Rng, cats: Lookup, cooling: Cooling): Reaction | null {
  const feelings = players.flatMap((p) => {
    if (!p.isBot || p.seat === subject.seat || cooling(p.userId)) return [];
    const who = cats(p.username);
    return FEELING_KINDS.flatMap((kind) => {
      const weight = feelingFor(kind === 'rival' ? who.rivals : who.friends, subject);
      const says = FEELINGS[kind][moment];
      return weight > 0 && says.length ? [{ cat: p.userId, weight, says }] : [];
    });
  });
  if (!feelings.length) return null;
  if (rng(FEELING_OUT_OF[moment]) >= feelings.reduce((sum, f) => sum + f.weight, 0)) return null;
  const feeling = weighted(rng, feelings);
  const taunt = pick(rng, feeling.says);
  return { cat: feeling.cat, taunt, to: tauntById(taunt)?.kind === 'throw' ? subject.userId : null };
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
 * for its messages (finalTrickHoldMs, as Game.svelte works it out), everyone's last cards if it ended
 * early, then any Sun or Moon banner.
 * Null once the game is over, as taunts are for play only.
 */
function handEndDelay(gameId: string): number | null {
  const game = loadGame(gameId);
  if (game?.status === 'active' && game.play) return OTHER_HAND_END_MS;
  const record = game?.status === 'active' ? game.state?.lastHand : null;
  if (!record) return null;
  const s = summarizeHand(record);
  // With no earlier view, every card of the final trick counts as still to land: the longest wait.
  const hold = s.finalTrick ? finalTrickHoldMs(null, s.finalTrick, s, { names: [], me: null, jack: s.jackScored }) : 0;
  return hold + (s.left ? LEFT_MS : 0) + ((s.sun ?? s.moon) !== null ? SHOT_MS : 0) + HAND_END_MARGIN_MS;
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
    if (!watching(gameId, players) || !takeTauntCooldown(gameId, r.cat, CAT_COOLDOWN_MS).ok) return;
    sendTaunt(gameId, { taunt: r.taunt, from: r.cat, to: r.to });
  } catch (err) {
    console.error(`Failed to send a cat’s taunt in game ${gameId}`, err);
  }
}

/**
 * The face-up moments a saved change made (tableEvents): maybe one cat reacts, a moment later. Called
 * after publish() by both places that play cards. Never throws.
 */
export function catsReact(gameId: string, events: readonly TableEvent[], teams: readonly number[][] | null = null): void {
  try {
    const { off, rng = secureRng, cats = personalityOf } = g.__heartsChatter ?? {};
    // This runs after every move, so the quick ways out come first.
    if (off || !events.length || timers.has(gameId) || !subscribers(gameId).length) return;
    const event = biggest(events)!;
    const players = getPlayers(gameId);
    if (!watching(gameId, players)) return;
    const reaction = reactionTo(event, players, rng, { cats, teams, cooling: (cat) => catCoolingDown(gameId, cat) });
    if (!reaction) return;
    const delay = event.handEnd ? handEndDelay(gameId) : between(rng, MOMENT_MS);
    if (delay !== null) later(gameId, reaction, delay);
  } catch (err) {
    console.error(`Failed to plan a cat’s reaction in game ${gameId}`, err);
  }
}

/**
 * A seated cat was just hit by a throw sent through the taunt route. It may answer, under its own
 * per-game cooldown. A cat's own throw (say) never comes here, so two cats can't keep throwing back
 * and forth. Never throws.
 */
export function catHit(gameId: string, catUserId: number, fromUserId: number, tauntId: string): void {
  try {
    const { off, rng = secureRng, cats = personalityOf } = g.__heartsChatter ?? {};
    const thrown = tauntById(tauntId);
    if (off || thrown?.kind !== 'throw' || timers.has(gameId) || !subscribers(gameId).length) return;
    const players = getPlayers(gameId);
    const cat = players.find((p) => p.userId === catUserId && p.isBot);
    // A cat still cooling down stays quiet, and leaves the game's one slot free for another.
    if (!cat || catCoolingDown(gameId, catUserId) || !watching(gameId, players)) return;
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
