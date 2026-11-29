import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { finalHandChip, finalHandWords } from './diner';
import { THEME_KEYS, type ThemeColors, themeStyle } from './themes';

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

describe('a restaurant table, whatever your own colours', () => {
  // A theme sets its colours on <html>, and everything inherits them. The diner sets its own felt on the whole
  // arena, which wins inside it, but only for the properties it names: one it leaves out would show yours.
  it('sets every felt property a theme can, so the mint laminate always shows', () => {
    const table = read('components/game/Table.svelte');
    expect(table).toMatch(/<div class="arena"[^>]*class:diner=\{view\.settings\.restaurant\}/);
    const rule = /^\s*\.diner\s*\{([^}]*)\}/m.exec(table.slice(table.indexOf('<style')));
    expect(rule).not.toBeNull();
    const diner = [...rule![1].matchAll(/(--[a-z0-9-]+)\s*:/g)].map((m) => m[1]);

    // Every colour changed, so every property themeStyle can write is written.
    const colors: ThemeColors = {};
    for (const key of THEME_KEYS) colors[key] = '#123456';
    const written = themeStyle({ v: 1, colors })
      .split(';')
      .map((d) => d.split(':')[0]);
    const felt = written.filter((name) => name.startsWith('--felt-'));
    expect(felt).toEqual(expect.arrayContaining(['--felt-bg', '--felt-ink', '--felt-strong']));
    for (const name of felt) expect(diner, `.diner needs ${name}`).toContain(name);
  });
});
