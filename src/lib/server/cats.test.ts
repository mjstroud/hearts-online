import { describe, expect, it } from 'vitest';
import { type TauntKind, tauntById } from '../taunts';
import { CATS, CAT_NAMES, type CatPersonality, DEFAULT_CAT, personalityOf, withTraits } from './cats';

const EVERY_CAT: [string, CatPersonality][] = [['the default cat', DEFAULT_CAT], ...Object.entries(CATS)];

/** Every id is on the taunt list, and of the kind given. */
function allOfKind(ids: readonly string[], kind: TauntKind) {
  for (const id of ids) expect(tauntById(id)?.kind, id).toBe(kind);
}

describe('the cats’ personalities', () => {
  it('has one for each real cat, bot-1 to bot-7, keyed by username', () => {
    expect(CAT_NAMES).toHaveLength(7);
    expect(Object.keys(CATS)).toEqual(CAT_NAMES.map((_, i) => `bot-${i + 1}`));
  });

  it('gives any other computer player the default cat', () => {
    expect(personalityOf('bot-1')).toBe(CATS['bot-1']);
    // The dev site's long-named players, cats that don't exist, people, and names an object already has.
    for (const username of ['dev:long-1', 'bot-8', 'bot-0', 'Bot-1', 'rosie', '', 'constructor', 'toString', '__proto__']) {
      expect(personalityOf(username), username).toBe(DEFAULT_CAT);
    }
  });

  it('keeps every cat the Phase 4a cat until the owner says who each one is', () => {
    // This branch is plumbing only (2026-11-28). Drop this test once the owner's traits are in.
    for (const who of Object.values(CATS)) expect(who).toEqual(DEFAULT_CAT);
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

  it.each(EVERY_CAT)('%s: speaks up in whole-number chances between 1 in 2 and 1 in 60', (_, who) => {
    expect(Object.keys(who.oneIn).sort()).toEqual(['involved', 'throwBack', 'trick']);
    for (const [name, n] of Object.entries(who.oneIn)) {
      expect(Number.isInteger(n), name).toBe(true);
      expect(n, name).toBeGreaterThanOrEqual(2);
      expect(n, name).toBeLessThanOrEqual(60);
    }
    expect(Number.isInteger(who.onlooker)).toBe(true);
    expect(who.onlooker).toBeGreaterThanOrEqual(0);
    expect(who.onlooker).toBeLessThanOrEqual(10);
  });

  it('builds a cat from the default and only what makes it different', () => {
    const cat = withTraits({
      oneIn: { trick: 10 },
      onlooker: 2,
      says: { queen: { other: ['clap'] } },
      hit: { rose: ['sleepy'] },
      throwsBack: [],
    });
    expect(cat).toEqual({
      oneIn: { involved: 4, trick: 10, throwBack: 3 },
      onlooker: 2,
      says: { ...DEFAULT_CAT.says, queen: { own: ['sob', 'shock'], other: ['clap'] } },
      hit: { ...DEFAULT_CAT.hit, rose: ['sleepy'] },
      throwsBack: [],
    });
    // The default itself is left alone.
    expect(withTraits()).toEqual(DEFAULT_CAT);
    expect(DEFAULT_CAT.says.queen.other).toEqual(['laugh']);
    expect(DEFAULT_CAT.hit.rose).toEqual(['heart']);
  });
});
