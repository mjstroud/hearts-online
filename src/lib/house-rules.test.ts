import { describe, expect, it } from 'vitest';
import { DEFAULT_DOMINO_RULES, type DominoRules } from './engine/dominoes/types';
import { DEFAULT_EUCHRE_RULES } from './engine/euchre/types';
import { houseRules } from './house-rules';

const settings = { scoreLimit: 250, moveTimer: null };
const lines = (some: Partial<DominoRules>, seated: number) => houseRules('dominoes', { ...DEFAULT_DOMINO_RULES, ...some }, settings, seated).join('\n');

describe('house rules in words', () => {
  it('says how many tiles everyone really gets, and what happens when nothing fits', () => {
    expect(lines({}, 1)).toContain('7 each with 2 players');
    expect(lines({}, 4)).toContain('7 each with 4 players');
    expect(lines({}, 5)).toContain('5 each with 5 players');
    expect(lines({ tiles: 7 }, 5)).toContain('5 each with 5 players');
    expect(lines({ tiles: 7, draw: true }, 3)).toContain('You draw until you can play');
    // Four with seven each have all 28.
    expect(lines({ tiles: 7, draw: true }, 4)).toContain('every tile is dealt');
    expect(lines({}, 2)).toContain('You pass. The tiles nobody was dealt stay face down.');
    expect(lines({ tiles: 7 }, 4)).toMatch(/You pass\.$/m);
  });

  it('says the game can end in the middle of a hand, where it can', () => {
    expect(lines({}, 2)).toContain('First player to 250 wins, and the game ends the moment they get there.');
    expect(lines({ scoring: 'none' }, 2)).toMatch(/First player to 250 wins\.$/m);
    expect(houseRules('euchre', DEFAULT_EUCHRE_RULES, { scoreLimit: 10, moveTimer: null }, 4)).toContain('First pair to 10 wins.');
  });

  it('says where doubles can be played on, and that their ends count where the ends score at all', () => {
    expect(lines({}, 2)).toContain('from all four sides, and any double after it only from its two pip ends. Each pip end of a double counts until somebody plays on it.');
    expect(lines({ spinner: 'none' }, 2)).not.toContain('pip end of a double counts');
    expect(lines({ scoring: 'none' }, 2)).not.toContain('pip end of a double counts');
  });

  it('mentions partners however many have sat down', () => {
    expect(lines({}, 4)).not.toMatch(/partner|pair/i);
    for (const seated of [1, 2, 3, 5]) {
      expect(lines({ teams: true }, seated)).toContain('Partners if four of you play');
      expect(lines({ teams: true }, seated)).toContain('First player to 250');
    }
    expect(lines({ teams: true }, 4)).toContain('Two pairs');
    expect(lines({ teams: true }, 4)).toContain('First pair to 250');
  });

  it('covers Euchre and an open-ended game', () => {
    const said = houseRules('euchre', DEFAULT_EUCHRE_RULES, { scoreLimit: null, moveTimer: 60 }, 1).join('\n');
    expect(said).toContain('Stick the dealer');
    expect(said).toContain('No score limit');
    expect(said).toContain('per move');
  });
});
