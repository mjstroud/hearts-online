import { describe, expect, it } from 'vitest';
import { DEFAULT_COLORS, THEME_KEYS, type Theme, checkTheme, contrast, parseTheme, readThemeInput, themeColor, themeStyle } from './themes';

const theme = (colors: Theme['colors']): Theme => ({ v: 1, colors });
/** Every colour changed: a dark card-room table, as someone might well choose. */
const EVERYTHING = theme({
  felt: '#0b5d3b',
  plaque: '#2a1a40',
  back: '#0b3d91',
  cardInk: '#fff8e7',
  red: '#c1121f',
  black: '#14213d',
  fourD: '#1d4ed8',
  fourC: '#047857',
  page: '#101418',
});

describe('reading a stored theme', () => {
  it('keeps known colours, lower case, and drops what matches Color Block', () => {
    expect(parseTheme('{"v":1,"colors":{"red":"#C1121F","felt":"#e6e0d4"}}')).toEqual(theme({ red: '#c1121f' }));
    expect(parseTheme({ v: 1, colors: { ...DEFAULT_COLORS } })).toBeNull();
  });

  it('drops anything that isn’t a known colour, so a bad row shows Color Block, never anything else', () => {
    for (const raw of [null, undefined, '', 'nope', '{', '[]', '{"colors":[]}', '{"colors":"#ffffff"}', 42, { colors: null }]) {
      expect(parseTheme(raw)).toBeNull();
    }
    const parsed = parseTheme({
      colors: { red: 'red', black: '#fff', fourD: '#12345g', fourC: '#123456;}', page: 'url(x)', felt: '#123456 ', nope: '#123456', back: '#0b3d91' },
    });
    expect(parsed).toEqual(theme({ back: '#0b3d91' }));
  });
});

describe('saving a theme', () => {
  it('refuses anything unknown or not #rrggbb, rather than dropping it', () => {
    for (const input of [null, 'x', [], {}, { colors: [] }, { colors: 'red' }, { colors: { nope: '#123456' } }, JSON.parse('{"colors":{"__proto__":"#123456"}}')]) {
      expect(readThemeInput(input)).toEqual({ error: 'Invalid request.' });
    }
    for (const bad of ['red', '#fff', '#12345g', '#123456;}', ' #123456', '#1234567', 123456, null]) {
      expect(readThemeInput({ colors: { red: bad } })).toEqual({ error: 'Hearts and diamonds: pick a colour like #1d1b19.' });
    }
  });

  it('keeps only the changes, and nothing at all for Color Block', () => {
    expect(readThemeInput({ colors: { red: '#C1121F', black: DEFAULT_COLORS.black } })).toEqual({ theme: theme({ red: '#c1121f' }) });
    expect(readThemeInput({ colors: {} })).toEqual({ theme: null });
    expect(readThemeInput({ colors: { ...DEFAULT_COLORS } })).toEqual({ theme: null });
  });
});

describe('the CSS', () => {
  it('writes nothing for Color Block, so those pages are exactly as they were', () => {
    expect(themeStyle(null)).toBe('');
    expect(themeStyle(parseTheme({ colors: DEFAULT_COLORS }))).toBe('');
    expect(themeColor(null)).toBe('#0f0e0d');
  });

  it('writes only the colours a theme changes, and never the suit tokens the 4-colour deck switches', () => {
    expect(themeStyle(theme({ red: '#c1121f' }))).toBe('--card-red:#c1121f');
    // The plates only: the counter and the sideways action bar keep their dark box.
    expect(themeStyle(theme({ plaque: '#2a1a40' }))).toBe('--plaque-bg:#2a1a40');
    const style = themeStyle(EVERYTHING);
    expect(style).not.toContain('--suit-');
    const names = style.split(';').map((d) => d.split(':')[0]);
    expect(new Set(names).size).toBe(names.length);
    expect(names.every((n) => /^--[a-z0-9-]+$/.test(n))).toBe(true);
    expect(themeColor(EVERYTHING)).toBe('#101418');
  });

  it('stays small: it rides in every page’s HTML, where the CSS budget can’t see it', () => {
    expect(themeStyle(EVERYTHING).length).toBeLessThanOrEqual(600);
  });

  it('puts light writing on a dark table and dark writing on a light one', () => {
    expect(themeStyle(theme({ felt: '#0b5d3b' }))).toContain('--felt-strong:#f6f3ee');
    expect(themeStyle(theme({ felt: '#f2e8cf' }))).toContain('--felt-strong:#1d1b19');
  });
});

describe('the checks', () => {
  it('passes Color Block itself, and a whole dark card-room theme', () => {
    expect(checkTheme(null)).toEqual({ errors: [], warnings: [] });
    expect(checkTheme(EVERYTHING)).toEqual({ errors: [], warnings: [] });
  });

  it('warns, and only warns, about card numbers that are hard to read on a suit (under 3:1)', () => {
    const { warnings } = checkTheme(theme({ red: '#ffd60a' }));
    expect(checkTheme(theme({ red: '#ffd60a' })).errors).toEqual([]);
    expect(warnings).toHaveLength(1);
    expect(warnings[0].keys).toEqual(['cardInk', 'red']);
    expect(contrast('#ffffff', '#ffd60a')).toBeLessThan(3);
    // Every suit counts, the 4-colour deck's too, since that switch is per device.
    expect(checkTheme(theme({ fourC: '#9ef01a' })).warnings[0].keys).toEqual(['cardInk', 'fourC']);
    expect(checkTheme(theme({ cardInk: '#5a5a5a' })).warnings.map((w) => w.keys[1])).toEqual(['red', 'black', 'fourD', 'fourC']);
  });

  it('warns about seat plates whose names would be hard to read', () => {
    expect(checkTheme(theme({ plaque: '#9a9a9a' })).warnings[0].keys).toEqual(['plaque']);
    expect(checkTheme(theme({ plaque: '#2a1a40' })).warnings).toEqual([]);
    // Names read fine on a mid blue, but the points taken this hand (pink and mint) wouldn't.
    expect(checkTheme(theme({ plaque: '#3a64c4' })).warnings.map((w) => w.message)).toEqual([
      'The points on the seat plates are hard to read: try a darker colour.',
    ]);
  });

  it('warns about a table no writing reads well on, and a page too light for the site’s text', () => {
    expect(checkTheme(theme({ felt: '#808080' })).warnings[0].keys).toEqual(['felt']);
    expect(checkTheme(theme({ page: '#2a2a2a' })).warnings[0].keys).toEqual(['page']);
    // Light pages too: contrast works both ways, and the site's text is light.
    for (const page of ['#ffffff', '#f6f3ee', '#f0e6d2', '#dddddd']) expect(checkTheme(theme({ page })).warnings[0].keys).toEqual(['page']);
    expect(checkTheme(theme({ page: '#161616' })).warnings).toEqual([]);
  });

  it('only warns when suits look alike', () => {
    const result = checkTheme(theme({ red: '#2f6fdf', fourD: '#2f6fdf' }));
    expect(result.errors).toEqual([]);
    expect(result.warnings.map((w) => w.keys)).toEqual([['red', 'fourD']]);
  });

  it('has a label and a default for every colour', () => {
    for (const key of THEME_KEYS) expect(DEFAULT_COLORS[key]).toMatch(/^#[0-9a-f]{6}$/);
  });
});

describe('the card back', () => {
  it('gives its spades corner the spades colour, and leaves it gold otherwise', () => {
    expect(themeStyle(theme({ black: '#7b2ff7' }))).toContain('--back-spade:#7b2ff7');
    expect(themeStyle(theme({ red: '#c1121f' }))).not.toContain('back-spade');
  });
});
