/**
 * Personal themes (Phase 5c): your own colours for the table, the seat plates, the cards and the page. Only
 * you see them. They're kept with your account and the server writes them into a style attribute on <html>,
 * so a page never flashes the default look first. With no theme, nothing is written and Color Block shows.
 *
 * A theme is only ever a few #rrggbb colours, checked on the way in and on the way out: the site's
 * Content-Security-Policy doesn't limit styles, so anything else here would be CSS anyone could slip into their own pages.
 * Shared by the server and the builder page; never imported by the game page.
 */

export const THEME_KEYS = ['felt', 'plaque', 'back', 'cardInk', 'red', 'black', 'fourD', 'fourC', 'page'] as const;
export type ThemeKey = (typeof THEME_KEYS)[number];
export type ThemeColors = Partial<Record<ThemeKey, string>>;
export interface Theme {
  v: 1;
  colors: ThemeColors;
}

/** Color Block: what each colour is when a theme leaves it alone (global.css's :root). */
export const DEFAULT_COLORS: Record<ThemeKey, string> = {
  felt: '#e6e0d4',
  plaque: '#1d1b19',
  back: '#22201e',
  cardInk: '#ffffff',
  red: '#e5383b',
  black: '#2e2b28',
  fourD: '#2f6fdf',
  fourC: '#1f9d55',
  page: '#0f0e0d',
};

/** What the builder calls each colour, in the order it shows them. */
export const THEME_LABELS: Record<ThemeKey, string> = {
  felt: 'Table',
  plaque: 'Seat plates',
  back: 'Card backs',
  cardInk: 'Card numbers and symbols',
  red: 'Hearts and diamonds',
  black: 'Spades and clubs',
  fourD: 'Diamonds (4-colour deck)',
  fourC: 'Clubs (4-colour deck)',
  page: 'Page background',
};

const HEX = /^#[0-9a-f]{6}$/i;
const isKey = (k: string): k is ThemeKey => (THEME_KEYS as readonly string[]).includes(k);

/** Only the colours that differ from Color Block, lower case; null when nothing does. */
function tidy(colors: ThemeColors): Theme | null {
  const out: ThemeColors = {};
  for (const key of THEME_KEYS) {
    const c = colors[key]?.toLowerCase();
    if (c && c !== DEFAULT_COLORS[key]) out[key] = c;
  }
  return Object.keys(out).length ? { v: 1, colors: out } : null;
}

/**
 * A stored theme, forgivingly: whatever isn't a known key with a #rrggbb colour is dropped, so a bad row
 * shows Color Block (or most of the theme) rather than breaking the page.
 */
export function parseTheme(raw: unknown): Theme | null {
  let data = raw;
  if (typeof raw === 'string') {
    try {
      data = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  const colors = (data as { colors?: unknown } | null)?.colors;
  if (!colors || typeof colors !== 'object' || Array.isArray(colors)) return null;
  const kept: ThemeColors = {};
  for (const [key, value] of Object.entries(colors)) {
    if (isKey(key) && typeof value === 'string' && HEX.test(value)) kept[key] = value;
  }
  return tidy(kept);
}

/** A theme someone is saving, strictly: anything unknown or not #rrggbb is refused rather than dropped. */
export function readThemeInput(input: unknown): { theme: Theme | null } | { error: string } {
  const colors = (input as { colors?: unknown } | null)?.colors;
  if (!colors || typeof colors !== 'object' || Array.isArray(colors)) return { error: 'Invalid request.' };
  const kept: ThemeColors = {};
  for (const [key, value] of Object.entries(colors)) {
    if (!isKey(key)) return { error: 'Invalid request.' };
    if (typeof value !== 'string' || !HEX.test(value)) return { error: `${THEME_LABELS[key]}: pick a colour like #1d1b19.` };
    kept[key] = value;
  }
  return { theme: tidy(kept) };
}

// ----- Colour sums

type RGB = [number, number, number];
const rgb = (hex: string): RGB => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as RGB;
const toHex = (c: RGB) => '#' + c.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('');
/** `a` moved toward `b` by `t` (0 to 1). */
export const mix = (a: string, b: string, t: number) => {
  const x = rgb(a);
  const y = rgb(b);
  return toHex([0, 1, 2].map((i) => x[i] + (y[i] - x[i]) * t) as RGB);
};

/** WCAG relative luminance. */
function luminance(hex: string): number {
  const [r, g, b] = rgb(hex).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio, 1 to 21. */
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** How different two colours look (CIE76 distance in Lab): under about 20, easy to mix up at a glance. */
function distance(a: string, b: string): number {
  const lab = (hex: string) => {
    const [r, g, b] = rgb(hex).map((v) => {
      const s = v / 255;
      return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    });
    const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
    const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047);
    const y = f(0.2126 * r + 0.7152 * g + 0.0722 * b);
    const z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
    return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
  };
  const p = lab(a);
  const q = lab(b);
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
}

// ----- The fixed colours a theme has to stay readable against (global.css)

const TEXT = '#f6f3ee';
/** The points each seat took this hand, on its plate (the lighter of the two is --mint). */
const HEART_INK = '#ff98a4';
const FAINT = '#77716a';
/** Text on the table: dark on a light table, light on a dark one. Each is [the felt ink, its colour at full strength, its opacity]. */
const FELT_INKS = {
  dark: { ink: 'rgb(30 28 26 / 0.7)', strong: '#1d1b19', solid: '#1e1c1a', alpha: 0.7 },
  light: { ink: 'rgb(246 243 238 / 0.9)', strong: '#f6f3ee', solid: '#f6f3ee', alpha: 0.9 },
} as const;

/** `hex` with `d` added to each channel. */
const shift = (hex: string, d: number) => toHex(rgb(hex).map((v) => v + d) as RGB);
/** The table's gradient: a little lighter in the middle and darker at the edge, as Color Block's paper is. */
const feltStops = (felt: string) => [shift(felt, 14), felt, shift(felt, -10)];

/** Which ink reads best on this table, and how well (the worst contrast across the table's gradient). */
function feltInk(felt: string) {
  const stops = feltStops(felt);
  const score = (k: keyof typeof FELT_INKS) => {
    const { solid, alpha } = FELT_INKS[k];
    return Math.min(...stops.map((s) => contrast(mix(s, solid, alpha), s)));
  };
  const dark = score('dark');
  const light = score('light');
  return dark >= light ? { ...FELT_INKS.dark, ratio: dark } : { ...FELT_INKS.light, ratio: light };
}

// ----- Checks

export interface ThemeProblem {
  /** The colours involved, so the builder can mark them. */
  keys: ThemeKey[];
  message: string;
}

const round = (n: number) => Math.floor(n * 10) / 10;
const SUITS: { key: ThemeKey; name: string }[] = [
  { key: 'red', name: 'hearts and diamonds' },
  { key: 'black', name: 'spades and clubs' },
  { key: 'fourD', name: 'diamonds' },
  { key: 'fourC', name: 'clubs' },
];

/**
 * What might be hard to read, as warnings only: nothing stops a theme being saved (the owner's call,
 * 2026-11-28), since it's only ever seen by whoever picked it. `errors` stays, always empty, for callers
 * that still ask.
 */
export function checkTheme(theme: Theme | null): { errors: ThemeProblem[]; warnings: ThemeProblem[] } {
  const c = { ...DEFAULT_COLORS, ...theme?.colors };
  const errors: ThemeProblem[] = [];
  const warnings: ThemeProblem[] = [];
  for (const s of SUITS) {
    const r = contrast(c.cardInk, c[s.key]);
    if (r < 3) warnings.push({ keys: ['cardInk', s.key], message: `The numbers on ${s.name} are hard to read (${round(r)}:1; 3:1 or more reads well).` });
  }
  const onPlate = contrast(TEXT, c.plaque);
  if (onPlate < 4.5) warnings.push({ keys: ['plaque'], message: `Names on the seat plates are hard to read (${round(onPlate)}:1; 4.5:1 or more reads well).` });
  // The points taken this hand sit on the plates too; whoever's turn it is shows in gold, which a plate that
  // passes both checks always carries.
  else if (contrast(HEART_INK, c.plaque) < 3) warnings.push({ keys: ['plaque'], message: 'The points on the seat plates are hard to read: try a darker colour.' });
  const ink = feltInk(c.felt);
  if (ink.ratio < 4.5) warnings.push({ keys: ['felt'], message: `Writing on the table is hard to read in any colour (${round(ink.ratio)}:1; 4.5:1 or more reads well). Try a lighter or darker table.` });
  // Darker than the faintest text, and far enough below it: contrast() alone can't tell a white page from a dark one.
  if (luminance(c.page) >= luminance(FAINT) || contrast(FAINT, c.page) < 3.5) warnings.push({ keys: ['page'], message: 'The page background is too light: the site’s text is made for a dark page.' });
  const pairs: [ThemeKey, ThemeKey][] = [['red', 'black'], ['red', 'fourD'], ['red', 'fourC'], ['black', 'fourD'], ['black', 'fourC'], ['fourD', 'fourC']];
  for (const [a, b] of pairs) {
    if (distance(c[a], c[b]) < 20) warnings.push({ keys: [a, b], message: `${THEME_LABELS[a]} and ${THEME_LABELS[b].toLowerCase()} look alike.` });
  }
  return { errors, warnings };
}

// ----- The CSS

const channels = (hex: string) => rgb(hex).join(' ');

/**
 * The custom properties a theme sets, for the style attribute on <html>: only the colours it changes, never
 * --suit-* (global.css builds those from these, and the 4-colour deck switch has to keep working).
 * '' for no theme, so a page without one is exactly as it always was.
 */
export function themeStyle(theme: Theme | null): string {
  const c = theme?.colors;
  if (!c) return '';
  const out: string[] = [];
  const set = (name: string, value: string) => out.push(`--${name}:${value}`);
  if (c.felt) {
    const [mid, at70, edge] = feltStops(c.felt);
    const ink = feltInk(c.felt);
    set('felt-bg', `var(--paper-grain),radial-gradient(ellipse at 50% 35%,${mid},${at70} 70%,${edge})`);
    set('felt-ink', ink.ink);
    set('felt-strong', ink.strong);
  }
  if (c.plaque) {
    // Only the plates: the counter, and the action bar and chips on a sideways phone, keep their dark
    // box, since grey and coloured text sits on it.
    set('plaque-bg', c.plaque);
  }
  if (c.back) set('back-bg', c.back);
  // The card back's fourth corner is spades': gold in Color Block (its own black would vanish on the back).
  if (c.black) set('back-spade', c.black);
  if (c.cardInk) set('card-ink', c.cardInk);
  if (c.red) set('card-red', c.red);
  if (c.black) set('card-black', c.black);
  if (c.fourD) set('four-d', c.fourD);
  if (c.fourC) set('four-c', c.fourC);
  if (c.page) {
    set('bg', c.page);
    set('bg-2', mix(c.page, '#ffffff', 0.017));
    set('surface', mix(c.page, '#ffffff', 0.034));
    set('surface-2', mix(c.page, '#ffffff', 0.059));
    set('surface-3', mix(c.page, '#ffffff', 0.097));
    set('header-bg', `rgb(${channels(c.page)} / 0.96)`);
  }
  return out.join(';');
}

/** The browser's own bar colour (theme-color) for a theme. */
export const themeColor = (theme: Theme | null) => theme?.colors.page ?? DEFAULT_COLORS.page;
