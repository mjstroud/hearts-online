import { describe, expect, it } from 'vitest';
import { type TauntKind, tauntById } from '../taunts';
import { CATS, CAT_NAMES, type CatPersonality, DEFAULT_CAT, FEELINGS, type Feelings, feelingFor, personalityOf, withTraits } from './cats';

const EVERY_CAT: [string, CatPersonality][] = [['the default cat', DEFAULT_CAT], ...Object.entries(CATS)];
const USERNAMES = CAT_NAMES.map((_, i) => `bot-${i + 1}`);

/** Every id is on the taunt list, and of the kind given. */
function allOfKind(ids: readonly string[], kind: TauntKind) {
  for (const id of ids) expect(tauntById(id)?.kind, id).toBe(kind);
}

describe('the cats’ personalities', () => {
  it('has one for each real cat, bot-1 to bot-7, keyed by username', () => {
    expect(CAT_NAMES).toHaveLength(7);
    expect(Object.keys(CATS)).toEqual(USERNAMES);
  });

  it('gives any other computer player the default cat', () => {
    expect(personalityOf('bot-1')).toBe(CATS['bot-1']);
    // The dev site's long-named players, cats that don't exist, people, and names an object already has.
    for (const username of ['dev:long-1', 'bot-8', 'bot-0', 'Bot-1', 'rosie', '', 'constructor', 'toString', '__proto__']) {
      expect(personalityOf(username), username).toBe(DEFAULT_CAT);
    }
  });

  it('gives each real cat a personality of its own', () => {
    const all = Object.values(CATS);
    for (const who of all) expect(who).not.toEqual(DEFAULT_CAT);
    for (const [i, who] of all.entries()) for (const other of all.slice(i + 1)) expect(who).not.toEqual(other);
  });

  it.each(EVERY_CAT)('%s: says only taunts on the list, emotes where it emotes and throws where it throws', (_, who) => {
    expect(Object.keys(who.says).sort()).toEqual(['hearts', 'jack', 'queen', 'shot', 'trick']);
    for (const { own, other = [] } of Object.values(who.says)) {
      allOfKind(own, 'emote');
      allOfKind(other, 'emote');
    }
    for (const [thrown, answers] of Object.entries(who.hit)) {
      allOfKind([thrown], 'throw');
      allOfKind(answers, 'emote');
    }
    allOfKind(who.throwsBack, 'throw');
    // A throw it may send back must be one it answers at all.
    for (const thrown of who.throwsBack) expect(who.hit[thrown]?.length, thrown).toBeGreaterThan(0);
  });

  it.each(EVERY_CAT)('%s: speaks up in whole-number chances between 1 in 2 and 1 in 60, or throws back every time', (_, who) => {
    expect(Object.keys(who.oneIn).sort()).toEqual(['involved', 'throwBack', 'trick']);
    for (const [name, n] of Object.entries(who.oneIn)) {
      expect(Number.isInteger(n), name).toBe(true);
      // Only a throw back may be a sure thing: it comes after the 1 in `involved` to answer at all.
      expect(n, name).toBeGreaterThanOrEqual(name === 'throwBack' ? 1 : 2);
      expect(n, name).toBeLessThanOrEqual(60);
    }
    expect(Number.isInteger(who.onlooker)).toBe(true);
    expect(who.onlooker).toBeGreaterThanOrEqual(0);
    expect(who.onlooker).toBeLessThanOrEqual(10);
  });

  it.each(Object.entries(CATS))('%s: has feelings only toward the real cats, never itself, in whole numbers from 0 to 10', (username, who) => {
    for (const f of [who.friends, who.rivals]) {
      expect(Object.keys(f).every((k) => ['cats', 'each', 'people'].includes(k))).toBe(true);
      for (const [other, weight] of Object.entries(f.each ?? {})) {
        expect(USERNAMES, other).toContain(other);
        expect(other).not.toBe(username);
        expect(Number.isInteger(weight) && weight >= 0 && weight <= 10, other).toBe(true);
      }
      for (const weight of [f.cats, f.people]) if (weight !== undefined) expect(Number.isInteger(weight) && weight >= 0 && weight <= 10).toBe(true);
    }
  });

  it('says only emotes and throws on the list when it feels something about someone', () => {
    const emotes = new Set(['laugh', 'sob', 'clap', 'devil']);
    for (const kind of ['rival', 'friend'] as const) {
      expect(Object.keys(FEELINGS[kind]).sort()).toEqual(['hearts', 'jack', 'queen', 'shot', 'trick']);
      for (const ids of Object.values(FEELINGS[kind])) for (const id of ids) expect(tauntById(id)?.kind, id).toBe(emotes.has(id) ? 'emote' : 'throw');
    }
    // A friend's throw is a rose, and a rival's never is.
    const thrown = (kind: 'rival' | 'friend') => Object.values(FEELINGS[kind]).flatMap((ids) => ids.filter((id) => tauntById(id)?.kind === 'throw'));
    expect(new Set(thrown('friend'))).toEqual(new Set(['rose']));
    expect(thrown('rival')).not.toContain('rose');
  });

  it('has everyone pick on Rosie but Cali and Serena (as the owner described them)', () => {
    const rosie = { username: 'bot-1', isBot: true };
    const bullies = Object.keys(CATS).filter((u) => u !== 'bot-1' && feelingFor(CATS[u].rivals, rosie) > 0);
    expect(bullies.sort()).toEqual(['bot-2', 'bot-3', 'bot-4', 'bot-5']);
  });

  it('feels toward a cat by its username, falling back to every cat, and toward every person alike', () => {
    const f: Feelings = { cats: 3, each: { 'bot-5': 5, 'bot-2': 0 }, people: 1 };
    const cat = (username: string) => ({ username, isBot: true });
    expect(feelingFor(f, cat('bot-5'))).toBe(5);
    expect(feelingFor(f, cat('bot-2'))).toBe(0);
    expect(feelingFor(f, cat('bot-7'))).toBe(3);
    expect(feelingFor(f, cat('constructor'))).toBe(3);
    // A person is never looked up by username, even one that looks like a cat's.
    expect(feelingFor(f, { username: 'bot-5', isBot: false })).toBe(1);
    expect(feelingFor({}, cat('bot-5'))).toBe(0);
    expect(feelingFor({}, { username: 'someone', isBot: false })).toBe(0);
  });

  it('builds a cat from the default and only what makes it different', () => {
    const cat = withTraits({
      oneIn: { trick: 10 },
      onlooker: 2,
      says: { queen: { other: ['clap'] } },
      hit: { rose: ['sleepy'] },
      throwsBack: [],
      rivals: { cats: 1 },
    });
    expect(cat).toEqual({
      oneIn: { involved: 4, trick: 10, throwBack: 3 },
      onlooker: 2,
      says: { ...DEFAULT_CAT.says, queen: { own: ['sob', 'shock'], other: ['clap'] } },
      hit: { ...DEFAULT_CAT.hit, rose: ['sleepy'] },
      throwsBack: [],
      friends: {},
      rivals: { cats: 1 },
    });
    // The default itself is left alone, and has no feelings at all.
    expect(withTraits()).toEqual(DEFAULT_CAT);
    expect(DEFAULT_CAT.says.queen.other).toEqual(['laugh']);
    expect(DEFAULT_CAT.hit.rose).toEqual(['heart']);
    expect(DEFAULT_CAT.friends).toEqual({});
    expect(DEFAULT_CAT.rivals).toEqual({});
  });
});
