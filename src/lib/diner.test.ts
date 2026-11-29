import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { finalHandChip, finalHandWords } from './diner';

const read = (file: string) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');

describe('the final hand, in the diner’s words', () => {
  it('says Check, please at a restaurant table, and the usual words everywhere else', () => {
    expect(finalHandChip(true)).toBe('Check, please');
    expect(finalHandChip(false)).toBe('Final hand');
    expect(finalHandWords(true)).toEqual({ ask: 'Check, please', set: 'The check is coming after this hand', notice: '“Check, please”' });
    expect(finalHandWords(false)).toEqual({ ask: 'Make this the final hand', set: 'This is the final hand', notice: 'a “final hand” notice' });
  });

  // The pages aren't rendered in tests, so check they take their words from here rather than writing the plain ones out.
  it('is where the settings page and the table chip get their words', () => {
    const settings = read('pages/games/[id]/settings.astro');
    expect(settings).toContain('finalHandWords(game.settings.restaurant)');
    for (const plain of Object.values(finalHandWords(false))) expect(settings).not.toContain(plain);
    const table = read('components/game/Table.svelte');
    expect(table).toContain('finalHandChip(view.settings.restaurant)');
    expect(table).not.toContain('⚑ Final hand');
  });
});
