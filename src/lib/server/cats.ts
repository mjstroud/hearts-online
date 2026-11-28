/**
 * Who each cat is (Phase 5): how often it speaks up and what it says, kept by username because user
 * ids differ between the dev and real databases. Only the chatter reads it, next to a face-up moment
 * or a throw, so a personality can never hang on a hidden card (ground rule 7). Server only: nothing
 * the browser loads may import this, or it would count against the game page's budget.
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

export interface CatPersonality {
  /** How often it speaks up: about 1 time in N, in whole numbers. */
  oneIn: {
    /** Its own moment: it took the Q♠ or the J♦, broke hearts, shot the Sun or Moon, or was hit. */
    involved: number;
    /** It won a plain trick. */
    trick: number;
    /** Hit by something it throws back (throwsBack): throw it straight back, rather than an emote. */
    throwBack: number;
  };
  /**
   * Its share of the table's chance when a person eats the Q♠ or shoots, in whole numbers: a cat with
   * 2 is the one who speaks twice as often as a cat with 1, and a cat with 0 never does.
   */
  onlooker: number;
  /** Emotes for each moment. */
  says: Readonly<Record<Moment, Says>>;
  /** Emotes when a throw hits it, by throw id. A throw left out gets no answer. */
  hit: Readonly<Record<string, Ids>>;
  /** Throws it may send straight back at whoever threw them. Each needs a `hit` entry too. */
  throwsBack: Ids;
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
};

/** How one cat differs from DEFAULT_CAT. A moment's `own` or `other`, a throw's answer or the throw-back list replaces the default's whole. */
export interface CatTraits {
  oneIn?: Partial<CatPersonality['oneIn']>;
  onlooker?: number;
  says?: Partial<Record<Moment, Partial<Says>>>;
  hit?: CatPersonality['hit'];
  throwsBack?: Ids;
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
  };
}

/**
 * The real cats, by username. They're all alike until the owner says who each one is; then only
 * their traits here change.
 */
export const CATS: Readonly<Record<string, CatPersonality>> = {
  'bot-1': withTraits(), // Rosie
  'bot-2': withTraits(), // Raul
  'bot-3': withTraits(), // Pippi
  'bot-4': withTraits(), // Dash
  'bot-5': withTraits(), // Carlito
  'bot-6': withTraits(), // Serena
  'bot-7': withTraits(), // Cali
};

/** A cat's personality. Any other computer player (the dev site's long-named ones, dev:long-N) is the default cat. */
export const personalityOf = (username: string): CatPersonality => (Object.hasOwn(CATS, username) ? CATS[username] : DEFAULT_CAT);
