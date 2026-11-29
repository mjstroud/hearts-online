/**
 * Who each cat is (Phase 5): how often it speaks up, what it says, and how it feels about the others
 * at the table, kept by username because user ids differ between the dev and real databases. Only the
 * chatter reads it, next to a face-up moment or a throw, so a personality can never hang on a hidden
 * card (ground rule 7). Server only: nothing the browser loads may import this, or it would count
 * against the game page's budget.
 */

/** The computer players are the family cats, bot-1 to bot-7 in this order. Each has its own account so their stats add up over the year. */
export const CAT_NAMES = ['Rosie', 'Raul', 'Pippi', 'Dash', 'Carlito', 'Serena', 'Cali'];

/** What a cat can react to. A shot is the Sun or the Moon. */
export type Moment = 'shot' | 'queen' | 'hearts' | 'jack' | 'trick';

/** Taunt ids from src/lib/taunts.ts. An id listed twice comes up twice as often. */
type Ids = readonly string[];

/** What a cat says about one moment: its own, and a person's (left out or empty, nothing). */
interface Says {
  own: Ids;
  other?: Ids;
}

/**
 * How strongly a cat feels about the others, in whole-number weights; 0 or left out, not at all.
 * People are all alike to a cat: nothing is ever keyed by a person's username or name.
 */
export interface Feelings {
  /** Toward every other cat. */
  cats?: number;
  /** Toward one cat, by username (bot-N), in place of `cats`. 0 leaves that cat alone. */
  each?: Readonly<Record<string, number>>;
  /** Toward the people at the table. */
  people?: number;
}

export interface CatPersonality {
  /** How often it speaks up: about 1 time in N, in whole numbers. */
  oneIn: {
    /** Its own moment: it took the Q♠ or the J♦, broke hearts, shot the Sun or Moon, or was hit. */
    involved: number;
    /** It won a plain trick. */
    trick: number;
    /** Hit by something it throws back (throwsBack): throw it straight back, rather than an emote. 1 is every time. */
    throwBack: number;
  };
  /**
   * Its share of the table's chance when a person eats the Q♠ or shoots, in whole numbers: a cat with
   * 2 is the one who speaks twice as often as a cat with 1, and a cat with 0 never does.
   */
  onlooker: number;
  /** Emotes for each moment. */
  says: Readonly<Record<Moment, Says>>;
  /** Emotes when a throw hits it, by throw id. A throw left out, or an empty list, gets no answer. */
  hit: Readonly<Record<string, Ids>>;
  /** Throws it may send straight back at whoever threw them. Each needs a `hit` entry too. */
  throwsBack: Ids;
  /** Whom it cheers on (FEELINGS.friend) when their moment comes and nobody else has spoken. */
  friends: Feelings;
  /** Whom it jeers (FEELINGS.rival) at the same moments. A cat can feel both ways about someone. */
  rivals: Feelings;
}

/** Every cat as Phase 4a made them. "Lightly" is the owner's call (2026-11-27). */
export const DEFAULT_CAT: CatPersonality = {
  oneIn: { involved: 4, trick: 20, throwBack: 3 },
  onlooker: 1,
  // Only the Q♠ and a shot have an `other`: cats never react to a person breaking hearts, taking the J♦ or a trick.
  says: {
    shot: { own: ['cool', 'devil'], other: ['shock', 'clap'] },
    queen: { own: ['sob', 'shock'], other: ['laugh'] },
    hearts: { own: ['devil'] },
    jack: { own: ['cool'] },
    trick: { own: ['cool'] },
  },
  hit: {
    tomato: ['sob', 'shock'],
    pie: ['sob', 'shock'],
    rose: ['heart'],
    fish: ['heart'],
  },
  throwsBack: ['tomato', 'pie'],
  // No feelings, so the Phase 4a cat never speaks about anyone else's moment but a person's Q♠ or shot.
  friends: {},
  rivals: {},
};

export type Feeling = 'rival' | 'friend';

/**
 * What a feeling says about someone else's moment, the same for every cat. Emotes show on the cat
 * itself; throws go at whoever the moment is about. An empty list says nothing: nobody cheers hearts
 * being broken.
 */
export const FEELINGS: Readonly<Record<Feeling, Readonly<Record<Moment, Ids>>>> = {
  rival: {
    shot: ['tomato', 'pie'],
    queen: ['laugh', 'laugh', 'tomato'],
    hearts: ['devil'],
    jack: ['tomato', 'fish'],
    trick: ['fish', 'tomato'],
  },
  friend: {
    shot: ['clap'],
    queen: ['rose', 'sob'],
    hearts: [],
    jack: ['clap'],
    trick: ['clap'],
  },
};

/** How strongly a cat feels about one player: another cat by its username, or any person alike. */
export function feelingFor(f: Feelings, player: { username: string; isBot: boolean }): number {
  if (!player.isBot) return f.people ?? 0;
  return f.each && Object.hasOwn(f.each, player.username) ? f.each[player.username] : (f.cats ?? 0);
}

/**
 * How one cat differs from DEFAULT_CAT. A moment's `own` or `other`, a throw's answer, the throw-back
 * list, and its friends or rivals each replace the default's whole.
 */
export interface CatTraits {
  oneIn?: Partial<CatPersonality['oneIn']>;
  onlooker?: number;
  says?: Partial<Record<Moment, Partial<Says>>>;
  hit?: CatPersonality['hit'];
  throwsBack?: Ids;
  friends?: Feelings;
  rivals?: Feelings;
}

const MOMENTS = Object.keys(DEFAULT_CAT.says) as Moment[];

/** DEFAULT_CAT with a cat's own traits on top, so each entry below only says what's different. */
export function withTraits(t: CatTraits = {}): CatPersonality {
  return {
    oneIn: { ...DEFAULT_CAT.oneIn, ...t.oneIn },
    onlooker: t.onlooker ?? DEFAULT_CAT.onlooker,
    says: Object.fromEntries(MOMENTS.map((m) => [m, { ...DEFAULT_CAT.says[m], ...t.says?.[m] }])) as CatPersonality['says'],
    hit: { ...DEFAULT_CAT.hit, ...t.hit },
    throwsBack: t.throwsBack ?? DEFAULT_CAT.throwsBack,
    friends: t.friends ?? DEFAULT_CAT.friends,
    rivals: t.rivals ?? DEFAULT_CAT.rivals,
  };
}

/**
 * The real cats, by username, from the owner's descriptions (2026-11-28). Each says only what makes
 * it different from DEFAULT_CAT. A feeling toward one cat names it by username, with its name beside.
 */
export const CATS: Readonly<Record<string, CatPersonality>> = {
  // Rosie, the dumb cat: her answers come out a bit muddled. Everyone but Cali and Serena picks on her
  // (see their rivals), and she has it in for Serena.
  'bot-1': withTraits({
    says: {
      shot: { own: ['shock', 'clap'] },
      queen: { own: ['laugh', 'heart', 'cool'] },
      jack: { own: ['shock'] },
      trick: { own: ['shock', 'sleepy'] },
    },
    hit: { tomato: ['heart', 'laugh', 'sob'], pie: ['heart', 'laugh', 'sob'] },
    rivals: { each: { 'bot-6': 6 } }, // Serena
  }),
  // Raul: mild, sometimes a little grouchy. Speaks up less than most, and joins in on Rosie now and then.
  'bot-2': withTraits({
    oneIn: { involved: 6, trick: 40, throwBack: 4 },
    says: { queen: { own: ['sob', 'devil'] }, trick: { own: ['sleepy', 'cool'] } },
    hit: { tomato: ['devil', 'sleepy'], pie: ['devil', 'sleepy'] },
    rivals: { each: { 'bot-1': 1 } }, // Rosie
  }),
  // Pippi, the aggressive one: goes for every other cat, Carlito most and Rosie next, but leaves Raul
  // be. A tomato, pie or fish she answers goes straight back.
  'bot-3': withTraits({
    oneIn: { involved: 3, throwBack: 1 },
    says: {
      shot: { own: ['devil', 'cool'] },
      queen: { own: ['devil', 'sob'] },
      trick: { own: ['cool', 'devil'] },
    },
    hit: { fish: ['devil'] },
    throwsBack: ['tomato', 'pie', 'fish'],
    rivals: { cats: 3, each: { 'bot-5': 5, 'bot-1': 4, 'bot-2': 0 } }, // Carlito, Rosie, Raul
  }),
  // Dash, the friendliest: cheers on everyone, cat or person, and is sorry rather than amused when a
  // person eats the Q♠. He still scraps with Pippi and Rosie now and then: about one time in three, a tomato
  // instead of a rose.
  'bot-4': withTraits({
    oneIn: { involved: 3 },
    onlooker: 2,
    says: { shot: { other: ['clap', 'clap', 'shock'] }, queen: { other: ['sob', 'shock'] } },
    friends: { cats: 2, people: 1 },
    rivals: { each: { 'bot-3': 1, 'bot-1': 1 } }, // Pippi, Rosie
  }),
  // Carlito, the most timid: rarely speaks up, never about a person, never throws back, and is sweet on Dash.
  'bot-5': withTraits({
    oneIn: { involved: 8, trick: 60 },
    onlooker: 0,
    says: {
      shot: { own: ['shock'] },
      queen: { own: ['shock', 'sob'] },
      hearts: { own: ['shock'] },
      jack: { own: ['shock'] },
      trick: { own: ['shock'] },
    },
    hit: { tomato: ['shock', 'sob'], pie: ['shock', 'sob'] },
    throwsBack: [],
    friends: { each: { 'bot-4': 6 } }, // Dash
    rivals: { each: { 'bot-1': 1 } }, // Rosie
  }),
  // Serena: friendly and a little timid. Quietly cheers everyone on, and never throws back.
  'bot-6': withTraits({
    oneIn: { involved: 5, trick: 40 },
    says: { shot: { other: ['clap'] }, queen: { other: ['shock'] }, hearts: { own: ['shock'] } },
    throwsBack: [],
    friends: { cats: 1, people: 1 },
  }),
  // Cali, the outsider: likes nobody, cat or person, though she leaves Rosie be. A throw she answers always goes straight back
  // (each still needs a `hit` answer, hence the devils), and a rose gets nothing at all.
  'bot-7': withTraits({
    oneIn: { throwBack: 1 },
    onlooker: 2,
    says: { shot: { other: ['devil'] }, queen: { own: ['devil'], other: ['laugh', 'devil'] } },
    hit: { tomato: ['devil'], pie: ['devil'], fish: ['devil'], rose: [] },
    throwsBack: ['tomato', 'pie', 'fish'],
    rivals: { cats: 2, people: 2, each: { 'bot-1': 0 } }, // Rosie
  }),
};

/** A cat's personality. Any other computer player (the dev site's long-named ones, dev:long-N) is the default cat. */
export const personalityOf = (username: string): CatPersonality => (Object.hasOwn(CATS, username) ? CATS[username] : DEFAULT_CAT);
