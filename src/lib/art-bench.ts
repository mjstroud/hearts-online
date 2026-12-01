/**
 * The art bench (/dev/art): every drawing in ART.md, at the sizes the site draws it and with where each
 * size comes from, so the owner can try a drawing in place before any code uses it. Only the page's
 * server side reads this; its script just swaps pictures in.
 */

import { BUBBLE_R, LAUNCH, STUCK, THROW_PX } from './taunt-client';
import { TAUNTS } from './taunts';
import { themeStyle } from './themes';

// ----- Where sizes come from

/**
 * A size the bench copies from the app's CSS: the rule it's in and the declaration itself.
 * art-bench.test.ts checks each one is still there, so a change to the game's CSS shows up here.
 */
export interface CssFact {
  file: string;
  selector: string;
  decl: string;
}

const TABLE = 'src/components/game/Table.svelte';
const TAUNT_LAYER = 'src/components/game/TauntLayer.svelte';
const GLOBAL = 'src/styles/global.css';

export const CSS = {
  trayButton: { file: TAUNT_LAYER, selector: '.grid button', decl: 'font-size: 28px' },
  trayDisabled: { file: TAUNT_LAYER, selector: '.grid button:disabled', decl: 'opacity: 0.4' },
  bubble: { file: TAUNT_LAYER, selector: '.b', decl: 'width: 44px' },
  bubbleGlyph: { file: TAUNT_LAYER, selector: '.b', decl: 'font-size: 28px' },
  avatar: { file: TABLE, selector: '.seat-avatar', decl: '--av: 38px' },
  avatarNarrow: { file: TABLE, selector: '.seat-avatar', decl: '--av: 34px' },
  avatarSideways: { file: TABLE, selector: '.seat-avatar', decl: '--av: 30px' },
  avatarRing: { file: TABLE, selector: '.seat-avatar', decl: 'padding: 2px' },
  facts: { file: TABLE, selector: '.facts', decl: 'font-size: 13px' },
  heart: { file: TABLE, selector: '.heart', decl: 'font-size: 20px' },
  heartQ: { file: TABLE, selector: '.heart.q', decl: 'font-size: 15px' },
  counter: { file: TABLE, selector: '.counter', decl: 'background: var(--counter-bg)' },
  marks: { file: 'src/pages/games/[id]/scoreboard.astro', selector: '.marks', decl: 'font-size: 10.5px' },
  banner: { file: 'src/components/game/HandResult.svelte', selector: '.banner .icon', decl: 'font-size: 30px' },
  glow: { file: 'src/components/game/WatchGlow.svelte', selector: '.glow', decl: 'width: calc(100% + 36px)' },
  orb: { file: 'src/components/game/HandEndCelebration.svelte', selector: '.orb', decl: 'width: 90vmin' },
  feltRadius: { file: TABLE, selector: '.felt', decl: 'border-radius: 34px' },
  trickCard: { file: TABLE, selector: '.felt', decl: '--tw: max(56px, min(124px, 11cqw, 24cqh))' },
  msg: { file: TABLE, selector: '.msg', decl: 'font-size: 13px' },
  bigArrow: { file: TABLE, selector: '.big-arrow', decl: 'font-size: 30px' },
  tag: { file: TABLE, selector: '.tag', decl: 'font-size: 10.5px' },
  myClock: { file: TABLE, selector: '.my-clock', decl: 'font-size: 14px' },
  badge: { file: GLOBAL, selector: '.badge', decl: 'font-size: 12px' },
  btnSm: { file: GLOBAL, selector: '.btn-sm', decl: 'font-size: 13px' },
  chat: { file: 'src/components/game/ChatButton.svelte', selector: '.icon', decl: 'font-size: 15px' },
  pip: { file: 'src/components/game/Lobby.svelte', selector: '.pip', decl: 'width: 22px' },
  pipGlyph: { file: 'src/components/game/Lobby.svelte', selector: '.pip', decl: 'font-size: 12px' },
  award: { file: 'src/pages/games/[id]/stats.astro', selector: '.sup-icon', decl: 'width: 40px' },
  awardGlyph: { file: 'src/pages/games/[id]/stats.astro', selector: '.sup-icon', decl: 'font-size: 18px' },
  feature: { file: 'src/pages/index.astro', selector: '.icon', decl: 'width: 38px' },
  featureGlyph: { file: 'src/pages/index.astro', selector: '.icon', decl: 'font-size: 18px' },
  crown: { file: 'src/components/game/FinalResults.svelte', selector: '.crown', decl: 'font-size: 44px' },
  catFallback: { file: GLOBAL, selector: '.avatar', decl: 'font-size: calc(var(--size) * 0.38)' },
  brandMark: { file: 'src/layouts/Layout.astro', selector: '.brand-mark', decl: 'width: 30px' },
  authMark: { file: 'src/components/AuthCard.astro', selector: '.mark', decl: 'width: 44px' },
  emptySuits: { file: 'src/pages/games/index.astro', selector: '.suits', decl: 'font-size: 28px' },
  body: { file: GLOBAL, selector: 'body', decl: 'font-size: 15px' },
  creamFelt: {
    file: GLOBAL,
    selector: ':root',
    decl: '--felt-bg: var(--paper-grain), radial-gradient(ellipse at 50% 35%, #f4f0e8, #e6e0d4 70%, #dcd5c7)',
  },
  dinerFelt: { file: TABLE, selector: '.diner', decl: '--felt-bg: radial-gradient(ellipse at 50% 35%, #e2f2e9, #d3eadf 70%, #c9e4d6)' },
  dinerRim: {
    file: TABLE,
    selector: '.diner',
    decl: '--felt-shadow: inset 0 0 0 1px #7b858e, inset 0 0 0 2px #f3f6f8, inset 0 0 0 5px #c3cad0, inset 0 0 0 6px #8c969f, 0 30px 70px -24px rgb(0 0 0 / 0.85)',
  },
  dinerInk: { file: TABLE, selector: '.diner', decl: '--felt-ink: #24443a' },
  dinerStrong: { file: TABLE, selector: '.diner', decl: '--felt-strong: #102a21' },
  dinerArrow: { file: TABLE, selector: '.diner', decl: '--felt-arrow: #b8282f' },
} satisfies Record<string, CssFact>;

/** One line for a caption: the file (short, but telling games/[id]/stats.astro from stats.astro), the rule and the declaration. */
export const cite = (key: keyof typeof CSS) => {
  const f: CssFact = CSS[key];
  return `${f.file.replace(/^src\/(components\/(game\/)?|pages\/)?/, '')} ${f.selector} { ${f.decl} }`;
};

// ----- Sizes worked out from the code

/** Table.svelte's --av for each layout, plus its 2px ring each side: the box a throw sticks to. */
export const AVATARS = [
  { layout: 'Desktop', av: 38 },
  { layout: 'Phone', av: 34 },
  { layout: 'Sideways', av: 30 },
].map((a) => ({ ...a, box: a.av + 4 }));

/** How big a throw is once it sticks on an avatar (taunt-client's lob(): STUCK × the avatar's box). */
export const landedPx = (box: number) => Math.round(Math.min(0.8 * THROW_PX, STUCK * box) * 10) / 10;
export const LAUNCH_PX = THROW_PX * LAUNCH;
/** WatchGlow reaches 18px past the avatar's box on every side. */
export const glowPx = (box: number) => box + 36;

/** The felt, measured in a browser (Table.svelte's .felt), with the trick cards' width (--tw) there. */
export const FELTS_AT = [
  { name: 'Phone upright', w: 275, h: 274, tw: 56, from: 'Measured on a 375×548 window (an iPhone SE in a browser)' },
  { name: 'Phone sideways', w: 523, h: 278, tw: 67, from: 'Measured on a 667×325 window (an iPhone SE on its side)' },
  { name: 'Desktop', w: 948, h: 456, tw: 118, from: 'Measured on a 1440×940 window' },
] as const;

// ----- The felt switch

/** CSS custom properties as a style attribute, in themeStyle's "--a:b;--c:d" form. */
const vars = (list: Record<string, string>) =>
  Object.entries(list)
    .map(([k, v]) => `--${k}:${v}`)
    .join(';');
const themed = (felt: string) => themeStyle({ v: 1, colors: { felt } });
const declValue = (key: keyof typeof CSS) => CSS[key].decl.replace(/^[^:]+:\s*/, '');

/**
 * The felts the switch puts behind the felt slots. Each sets every --felt-* token a theme can write, so
 * the viewer's own theme never shows through; the rim (--felt-shadow) only differs at a diner table.
 */
export const FELTS = [
  {
    id: 'cream',
    label: 'Cream',
    title: 'Cream paper, the default (global.css)',
    style: vars({ 'felt-bg': declValue('creamFelt'), 'felt-ink': 'rgb(30 28 26 / 0.7)', 'felt-strong': '#1d1b19' }),
  },
  {
    id: 'diner',
    label: 'Diner',
    title: 'Diner mint (Table.svelte’s .diner)',
    style: vars({
      'felt-bg': declValue('dinerFelt'),
      'felt-shadow': declValue('dinerRim'),
      'felt-ink': declValue('dinerInk'),
      'felt-strong': declValue('dinerStrong'),
      'felt-arrow': declValue('dinerArrow'),
    }),
  },
  { id: 'dark', label: 'Dark', title: 'A dark theme felt, #12301f (themes.ts)', style: themed('#12301f') },
  { id: 'bright', label: 'Bright', title: 'A bright theme felt, #e5383b (themes.ts)', style: themed('#e5383b') },
] as const;

// ----- The test backgrounds (ART.md, "Test every piece against")

const DARK_INK = '#1d1b19';
const LIGHT_INK = '#f6f3ee';

/** `ink` tints one-colour art: dark on the light backgrounds, light on the rest. */
export const BACKGROUNDS = [
  { color: '#e6e0d4', label: 'Cream felt', ink: DARK_INK },
  { color: '#d3eadf', label: 'Diner felt', ink: DARK_INK },
  { color: '#f3ede2', label: 'Emote bubble', ink: DARK_INK },
  { color: '#1d1b19', label: 'Seat plate', ink: LIGHT_INK },
  { color: '#0f0e0d', label: 'Page', ink: LIGHT_INK },
  { color: '#12301f', label: 'Dark theme felt', ink: LIGHT_INK },
  { color: '#2f6fdf', label: 'Blue theme felt', ink: LIGHT_INK },
  { color: '#e5383b', label: 'Red theme felt', ink: LIGHT_INK },
  { color: null, label: 'A photo', ink: LIGHT_INK },
] as const;

/** A stand-in photo for avatars and the test strip: a face against a sky, drawn here so no real photo is needed. */
export const PHOTO =
  'data:image/svg+xml,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 60 60"><defs><linearGradient id="s" x2="0" y2="1"><stop offset="0" stop-color="#8fb9d6"/><stop offset=".6" stop-color="#e8d9bc"/><stop offset="1" stop-color="#6d7b4c"/></linearGradient></defs>' +
      '<rect width="60" height="60" fill="url(#s)"/><circle cx="44" cy="12" r="7" fill="#fff4d6" opacity=".8"/><ellipse cx="30" cy="58" rx="20" ry="16" fill="#3e5f8f"/>' +
      '<ellipse cx="30" cy="27" rx="11" ry="13" fill="#d7a080"/><path d="M18 25c0-11 6-15 12-15s13 4 12 15c-3-6-7-8-12-8s-9 2-12 8z" fill="#3b2a20"/></svg>',
  );

// ----- The slots

/** One place a drawing shows, rendered by ArtPlace.astro. `from` says where its size comes from. */
export type Place = { title: string; from: string[] } & (
  | { kind: 'tray' }
  | { kind: 'bubble' }
  | { kind: 'flight'; frames: { size: number; transform?: string }[] }
  | { kind: 'landed'; tilt?: number }
  | { kind: 'counter'; size: number; fact: 'heart' | 'queen' | 'watch'; color: string }
  | { kind: 'marks'; size: number; color: string }
  | { kind: 'banner'; tone: 'sun' | 'moon' }
  | { kind: 'glow' }
  | { kind: 'shot'; tone: 'sun' | 'moon' }
  | { kind: 'felt'; spot: number; diner?: boolean; cards?: boolean }
  | { kind: 'pill'; sizes: number[] }
  | { kind: 'at-avatar' }
  | { kind: 'card'; widths: number[] }
  | { kind: 'decor'; phone: number[]; desktop: number[]; faint?: number; phoneFaint?: number }
  | { kind: 'tabletop' }
  | { kind: 'napkin' }
  | { kind: 'receipt'; sizes: number[] }
  | { kind: 'inline'; look: 'chip' | 'chip-gold' | 'chip-sky' | 'tag' | 'tag-auto' | 'tag-done' | 'clock' | 'button' | 'chat' | 'birthday'; size: number; text: string }
  | { kind: 'tile'; box: number; size: number; radius: number; look: 'heart' | 'gold' | 'plain' }
  | { kind: 'plain'; w: number; h?: number; on: 'panel' | 'felt'; color?: string; text?: string; fs?: number }
  | { kind: 'avatars'; sizes: number[] }
  | { kind: 'brand' }
  | { kind: 'tab'; sizes: number[] }
  | { kind: 'app-icon' }
  | { kind: 'status-bar' }
  | { kind: 'og' }
);

export interface Slot {
  /** The file's name in ART.md's hand-over (laugh, tomato, sun…), without .svg. */
  id: string;
  name: string;
  /** Today's stand-in, drawn as text; '' when nothing stands in yet. */
  standIn: string;
  /** Or an image that stands in today (the favicon, the home-screen icon). */
  standInSrc?: string;
  /** The smallest size it's drawn at, for the test-background strip. */
  min: number;
  /** One colour, which the code tints (ART.md): shown as a silhouette in the context's colour. */
  tint?: boolean;
  /** The artboard's shape, when it isn't square (width / height). */
  aspect?: number;
  /** A text stand-in's size against the box's height, when it isn't one glyph filling it. */
  standInScale?: number;
  note?: string;
  places: Place[];
}

export interface Section {
  n: number;
  title: string;
  note?: string;
  slots: Slot[];
}

const avatarFrom = [`${cite('avatar')}: 34px in a narrow arena and 30px sideways, inside a ${CSS.avatarRing.decl} ring`];

function taunt(id: string): Slot {
  const t = TAUNTS.find((x) => x.id === id);
  if (!t) throw new Error(`No taunt ${id}`);
  const tray: Place = {
    kind: 'tray',
    title: 'Tray, on its dark panel (and at 40% while you wait)',
    from: [cite('trayButton'), cite('trayDisabled')],
  };
  if (t.kind === 'emote') {
    return {
      id,
      name: t.label,
      standIn: t.emoji,
      min: 28,
      places: [
        tray,
        { kind: 'bubble', title: 'Bubble beside the sender’s avatar', from: [`${cite('bubble')} (taunt-client.ts BUBBLE_R = ${BUBBLE_R})`, cite('bubbleGlyph')] },
      ],
    };
  }
  const move = { tomato: 'tumble', pie: 'frisbee', fish: 'flop', rose: 'sway' }[id];
  const frames: Record<string, string[]> = {
    tumble: ['rotate(0deg)', 'rotate(90deg)', 'rotate(180deg)', 'rotate(270deg)'],
    frisbee: ['scale(1, 0.45)', 'scale(1, 0.45) rotate(120deg)', 'scale(1, 0.5) rotate(240deg)', 'none'],
    flop: ['rotate(-20deg)', 'rotate(18deg) scaleX(-1)', 'rotate(-16deg)', 'rotate(14deg) scaleX(-1)'],
    sway: ['rotate(-14deg)', 'rotate(12deg)', 'rotate(-8deg)', 'rotate(16deg)'],
  };
  const turns = frames[move ?? 'tumble'];
  return {
    id,
    name: t.label,
    standIn: t.emoji,
    min: LAUNCH_PX,
    places: [
      tray,
      {
        kind: 'flight',
        title: `In flight: ${LAUNCH_PX}px at launch, up to ${THROW_PX}px at the top, turning as it flies`,
        frames: [{ size: LAUNCH_PX, transform: turns[0] }, ...turns.map((transform) => ({ size: THROW_PX, transform }))],
        from: [`taunt-client.ts THROW_PX = ${THROW_PX}, LAUNCH = ${LAUNCH}`, `TauntLayer.svelte @keyframes ${move}`],
      },
      {
        kind: 'landed',
        title: `Landed on an avatar: ${AVATARS.map((a) => `${landedPx(a.box)}px ${a.layout.toLowerCase()}`).join(', ')}`,
        tilt: id === 'rose' ? 16 : undefined,
        from: [`taunt-client.ts STUCK = ${STUCK} × the avatar’s box`, ...avatarFrom, ...(id === 'rose' ? ['The rose lands tilted 16° (TauntLayer.svelte --tilt)'] : [])],
      },
    ],
  };
}

/** Small one-colour icons (ART.md section 5), each with the contexts it shows in. */
const icon = (id: string, name: string, standIn: string, places: Place[], min?: number): Slot => ({
  id,
  name,
  standIn,
  tint: true,
  min: min ?? Math.min(...places.map(placeSize)),
  places,
});

/** The size an icon is drawn at in a place, for the strip's smallest size. */
function placeSize(p: Place): number {
  if (p.kind === 'inline' || p.kind === 'tile' || p.kind === 'counter' || p.kind === 'marks') return p.size;
  if (p.kind === 'plain') return p.w;
  if (p.kind === 'avatars') return Math.min(...p.sizes) * 0.38;
  return 24;
}

const chipFrom = [cite('badge')];
const tagFrom = [cite('tag')];
const pipFrom = [cite('pip'), cite('pipGlyph')];
const awardFrom = [cite('award'), cite('awardGlyph')];
const featureFrom = [cite('feature'), cite('featureGlyph')];
const feltFrom = FELTS_AT.map((f) => `${f.name} ${f.w}×${f.h}: ${f.from}`);

export const SECTIONS: Section[] = [
  {
    n: 1,
    title: 'Taunts',
    note: 'Start with the tomato and the laugh: with the Sun, they’re the three test pieces in ART.md’s section 0.',
    slots: ['laugh', 'cool', 'shock', 'sob', 'devil', 'sleepy', 'clap', 'heart', 'tomato', 'pie', 'fish', 'rose'].map(taunt),
  },
  {
    n: 2,
    title: 'The Sun, the Moon and the table moments',
    slots: [
      ...(['sun', 'moon'] as const).map(
        (kind): Slot => ({
          id: kind,
          name: kind === 'sun' ? 'Sun' : 'Moon',
          standIn: kind === 'sun' ? '☀︎' : '☾',
          tint: true,
          min: 10.5,
          places: [
            { kind: 'marks', title: 'Scoreboard mark, 10.5px', size: 10.5, color: 'var(--muted)', from: [cite('marks')] },
            { kind: 'counter', title: 'The corner counter’s watch, 13px', size: 13, fact: 'watch', color: kind === 'sun' ? 'var(--gold)' : 'var(--sky)', from: [cite('facts'), cite('counter')] },
            { kind: 'banner', title: 'Hand result banner, 30px', tone: kind, from: [cite('banner')] },
            { kind: 'glow', title: `Watch glow box behind the avatar: ${AVATARS.map((a) => `${glowPx(a.box)}px`).join(', ')}`, from: [cite('glow'), ...avatarFrom] },
          ],
        }),
      ),
      ...(['sun', 'moon'] as const).map(
        (kind): Slot => ({
          id: `${kind}-shot`,
          name: kind === 'sun' ? 'Sun shot (sunrise)' : 'Moon shot (moonrise)',
          standIn: '',
          min: 300,
          note: 'Today a soft glow (shown here); the 64px symbol above the name is text and stays.',
          places: [{ kind: 'shot', title: 'The full-screen shot: 90vmin, 338px on an iPhone SE, 846px on a 1440×940 window', tone: kind, from: [cite('orb')] }],
        }),
      ),
      {
        id: 'hearts-not-broken',
        name: 'Hearts not broken',
        standIn: '♡',
        min: 20,
        places: [{ kind: 'counter', title: 'The corner counter, 20px', size: 20, fact: 'heart', color: 'var(--heart)', from: [cite('heart'), cite('counter')] }],
      },
      {
        id: 'hearts-broken',
        name: 'Hearts broken',
        standIn: '♥︎',
        min: 20,
        places: [{ kind: 'counter', title: 'The corner counter, 20px', size: 20, fact: 'heart', color: 'var(--heart)', from: [cite('heart'), cite('counter')] }],
      },
      {
        id: 'hearts-broken-queen',
        name: 'Hearts broken by the Q♠',
        standIn: 'Q♠︎',
        min: 20,
        places: [{ kind: 'counter', title: 'The corner counter, 20px (the text Q♠ is 15px today)', size: 20, fact: 'queen', color: 'var(--counter-ink)', from: [cite('heart'), cite('heartQ'), cite('counter')] }],
      },
      {
        id: 'hearts-broken-felt',
        name: 'Hearts broken, on the felt',
        standIn: '',
        min: 200,
        note: 'A centred spot about 200 wide, under the trick cards. Shown 200px wide on a phone and growing with the cards on bigger tables; the code will settle its size.',
        places: [{ kind: 'felt', title: 'The felt, with a trick on it', spot: 200, cards: true, from: [cite('feltRadius'), cite('trickCard'), ...feltFrom] }],
      },
      {
        id: 'queen-eaten',
        name: 'The Queen eaten',
        standIn: '',
        min: 16,
        note: 'Either a small icon in the message pill or a drawing at the eater’s avatar.',
        places: [
          { kind: 'pill', title: 'In the dark message pill, 16px and 18px', sizes: [16, 18], from: [cite('msg')] },
          { kind: 'at-avatar', title: `At the eater’s avatar: ${AVATARS.map((a) => `${glowPx(a.box)}px`).join(', ')} boxes`, from: [cite('glow'), ...avatarFrom] },
        ],
      },
      {
        id: 'jd-glint',
        name: 'The J♦ glint',
        standIn: '',
        min: 56,
        aspect: 100 / 140,
        note: 'A 100 × 140 board over the whole card. The hatched boxes are where it mustn’t go: the rank corner (the left half of the top half) and the −10 tag.',
        places: [
          {
            kind: 'card',
            title: 'Over the real card, 56px, 82px and 118px wide',
            widths: [56, 82, 118],
            from: [cite('trickCard'), 'Measured: 56px on a phone, 83px on a 1024×768 window, 118px on a 1440×940 one'],
          },
        ],
      },
    ],
  },
  {
    n: 3,
    title: 'Restaurant mode',
    note: 'Always on the diner felt: a diner table sets its own felt over any theme. Positions and faintness here are guesses until the code places them.',
    slots: [
      {
        id: 'tabletop',
        name: 'The tabletop tile',
        standIn: '',
        min: 64,
        note: 'Repeated across the felt. Pick the tile’s size below.',
        places: [{ kind: 'tabletop', title: 'Tiled across the diner felt', from: [cite('dinerFelt'), ...feltFrom] }],
      },
      {
        id: 'glass-rings',
        name: 'Glass rings',
        standIn: '',
        tint: true,
        min: 35,
        places: [{ kind: 'decor', title: 'Faint, about a card across: 35–60px on phones, 70–120px on desktop', phone: [35, 60], desktop: [70, 120], faint: 0.3, from: ['ART.md section 3', cite('trickCard')] }],
      },
      ...(
        [
          ['salt-and-pepper', 'Salt and pepper shakers'],
          ['napkin-dispenser', 'Napkin dispenser'],
          ['sugar-caddy', 'Sugar caddy'],
          ['sweating-glass', 'Sweating glass with a straw'],
        ] as const
      ).map(
        ([id, name]): Slot => ({
          id,
          name,
          standIn: '',
          min: 48,
          places: [
            {
              kind: 'decor',
              title: 'A prop: about 80–100px in a desktop corner, faint and small under everything on a phone',
              phone: [48],
              desktop: [90],
              phoneFaint: 0.5,
              from: ['ART.md section 3: desktop corners have about 100–250 × 100–200px'],
            },
          ],
        }),
      ),
      ...(
        [
          ['napkin-top', 'Napkin scoreboard: top'],
          ['napkin-middle', 'Napkin scoreboard: middle (repeats)'],
          ['napkin-bottom', 'Napkin scoreboard: bottom'],
        ] as const
      ).map(
        ([id, name]): Slot => ({
          id,
          name,
          standIn: '',
          min: 268,
          aspect: 268 / 40,
          places: [{ kind: 'napkin', title: 'The napkin, 268px wide on desktop and 310px on a phone, with five rows', from: ['ART.md section 3: the side panel is 268px wide on desktop, about 310px on phones'] }],
        }),
      ),
      ...[1, 2, 3, 4, 5].map(
        (n): Slot => ({
          id: `tally-${n}`,
          name: `Tally mark ${n}`,
          standIn: '',
          tint: true,
          min: 18,
          aspect: 28 / 18,
          places: [{ kind: 'napkin', title: 'On the napkin, 18px tall (a guess)', from: ['ART.md section 3'] }],
        }),
      ),
      {
        id: 'order-up-bell',
        name: 'Order up! bell',
        standIn: '',
        min: 24,
        places: [{ kind: 'receipt', title: 'Beside the words in the diner check, 24px and 32px', sizes: [24, 32], from: ['ART.md section 3'] }],
      },
      {
        id: 'cat-waiter',
        name: 'Cat waiter',
        standIn: '',
        min: 40,
        aspect: 120 / 160,
        places: [{ kind: 'decor', title: '40–56px tall on phones, 80–120px on desktop', phone: [40, 56], desktop: [80, 120], from: ['ART.md section 3'] }],
      },
    ],
  },
  {
    n: 4,
    title: 'Brand',
    slots: [
      {
        id: 'mark',
        name: 'The mark',
        standIn: '♥',
        min: 16,
        places: [{ kind: 'brand', title: '16px in a browser tab, 30px in the header, 44px on the sign-in cards', from: [cite('brandMark'), cite('authMark')] }],
      },
      {
        id: 'favicon',
        name: 'The favicon',
        standIn: '',
        standInSrc: '/favicon.svg',
        min: 16,
        places: [{ kind: 'tab', sizes: [16, 32], title: 'In a browser tab at 16px (and 32px for sharp screens)', from: ['public/favicon.svg, linked from Layout.astro'] }],
      },
      {
        id: 'home-screen-icon',
        name: 'Home-screen icon',
        standIn: '',
        standInSrc: '/icons/apple-touch-icon.png',
        min: 60,
        note: 'An SVG to try the design, or a PNG. The page colour #0f0e0d behind it; iPhones ignore transparency.',
        places: [{ kind: 'app-icon', title: '180px, as an iPhone rounds it, with the maskable safe zone (the central 80%), and cropped to a circle', from: ['public/icons/apple-touch-icon.png (180px), ART.md section 4'] }],
      },
      {
        id: 'notification-badge',
        name: 'Notification badge',
        standIn: '',
        tint: true,
        min: 24,
        places: [{ kind: 'status-bar', title: 'A white silhouette: 24px in Android’s status bar, drawn about 96px', from: ['ART.md section 4'] }],
      },
      {
        id: 'link-preview',
        name: 'Link preview',
        standIn: '',
        min: 120,
        aspect: 1200 / 630,
        note: 'A PNG in the end. Some apps crop it to a square: keep the mark inside the dashed square.',
        places: [{ kind: 'og', title: '1200 × 630, scaled to fit', from: ['ART.md section 4'] }],
      },
      {
        id: 'home-screen-icon-dev',
        name: 'Optional: the dev site’s icon',
        standIn: '',
        standInSrc: '/icons/apple-touch-icon.png',
        min: 60,
        places: [{ kind: 'app-icon', title: '180px, as an iPhone rounds it, with the safe zone, and cropped to a circle', from: ['ART.md section 4'] }],
      },
    ],
  },
  {
    n: 5,
    title: 'Small icons',
    note: 'One colour each, which the code tints: shown here as a silhouette in each place’s colour (switch that off at the top to see the file’s own colours).',
    slots: [
      icon('chat', 'Chat', '💬', [{ kind: 'inline', look: 'chat', size: 15, text: '', title: 'The chat button, 15px', from: [cite('chat')] }]),
      icon('alerts-on', 'Alerts on', '🔔', [{ kind: 'inline', look: 'button', size: 13, text: 'Alerts on · Turn off', title: 'Under the table, 13px', from: [cite('btnSm')] }]),
      icon('alerts-off', 'Alerts off', '🔕', [{ kind: 'inline', look: 'button', size: 13, text: 'Alert me when it’s my turn', title: 'Under the table, 13px', from: [cite('btnSm')] }]),
      icon('move-timer', 'Move timer', '⏱', [
        { kind: 'inline', look: 'clock', size: 10.5, text: '0:42', title: 'A seat tag, 10.5px', from: tagFrom },
        { kind: 'inline', look: 'clock', size: 14, text: '0:42', title: 'Your own clock, 14px', from: [cite('myClock')] },
      ]),
      ...(
        [
          ['pass-left', 'Pass left', '←', 'Left'],
          ['pass-right', 'Pass right', '→', 'Right'],
          ['pass-across', 'Pass across', '↑', 'Across'],
          ['pass-left-across', 'Pass left-across', '↖', 'Left across'],
          ['pass-right-across', 'Pass right-across', '↗', 'Right across'],
        ] as const
      ).map(([id, name, arrow, label]) =>
        icon(id, name, arrow, [
          { kind: 'plain', w: 30, on: 'felt', color: 'var(--felt-arrow, var(--gold))', text: `Pass ${label.toLowerCase()}`, title: 'In the middle of the felt, 30px (gold, or diner red)', from: [cite('bigArrow'), cite('dinerArrow')] },
        ]),
      ),
      icon('passing', 'Passing', '⇄', [{ kind: 'inline', look: 'chip-gold', size: 12, text: 'Left', title: 'The chip above the table, 12px', from: chipFrom }]),
      icon('away', 'Away or computer player', '🐾', [{ kind: 'inline', look: 'tag-auto', size: 10.5, text: 'Away', title: 'A seat tag, 10.5px', from: tagFrom }]),
      icon('passed', 'Passed', '✓', [{ kind: 'inline', look: 'tag-done', size: 10.5, text: 'Passed', title: 'A seat tag, 10.5px', from: tagFrom }]),
      icon('final-hand', 'Final hand', '⚑', [
        { kind: 'inline', look: 'chip-gold', size: 12, text: 'Final hand', title: 'The chip above the table, 12px', from: chipFrom },
        { kind: 'inline', look: 'chip-gold', size: 12, text: 'Check, please', title: 'At a diner table', from: chipFrom },
      ]),
      icon('crib', 'Crib', '▣', [
        { kind: 'marks', size: 10.5, color: 'var(--sky)', title: 'Scoreboard mark, 10.5px', from: [cite('marks')] },
        { kind: 'tile', box: 22, size: 12, radius: 7, look: 'heart', title: 'House-rule tile, 12px in 22px', from: pipFrom },
        { kind: 'tile', box: 40, size: 18, radius: 12, look: 'gold', title: 'Award tile, 18px in 40px', from: awardFrom },
      ]),
      icon('watches-on', 'Watches on', '◎', [{ kind: 'tile', box: 22, size: 12, radius: 7, look: 'heart', title: 'House-rule tile, 12px in 22px', from: pipFrom }]),
      icon('first-trick-points', 'Points on the first trick', '!', [{ kind: 'tile', box: 22, size: 12, radius: 7, look: 'heart', title: 'House-rule tile, 12px in 22px', from: pipFrom }]),
      icon('squeaky-clean', 'Squeaky clean award', '✧', [{ kind: 'tile', box: 40, size: 18, radius: 12, look: 'gold', title: 'Award tile, 18px in 40px', from: awardFrom }]),
      ...(
        [
          ['lock', 'Lock (Private tables)', '🔒'],
          ['hourglass', 'Hourglass (Play at your own pace)', '⏳'],
          ['rising-chart', 'Rising chart (Stats that settle arguments)', '📈'],
        ] as const
      ).map(([id, name, glyph]) =>
        icon(id, name, glyph, [
          { kind: 'tile', box: 38, size: 18, radius: 11, look: 'plain', title: 'Landing-page tile, 18px in 38px', from: featureFrom },
          { kind: 'tile', box: 38, size: 22, radius: 11, look: 'plain', title: 'The same tile at 22px', from: ['ART.md section 5: 18–22px'] },
        ]),
      ),
      icon('crown', 'Game-won crown', '♛', [{ kind: 'plain', w: 44, on: 'panel', color: 'var(--gold)', title: 'The end screen, 44px in gold', from: [cite('crown')] }]),
      icon('cat', 'A cat without a photo', '🐱', [{ kind: 'avatars', sizes: [28, 38, 86], title: '0.38 × the avatar: on 28px, 38px and 86px avatars', from: [cite('catFallback')] }]),
      icon('playtest', 'Playtest', '⚗', [{ kind: 'inline', look: 'chip-sky', size: 12, text: 'Playtest', title: 'The chip above a playtest table, 12px', from: chipFrom }]),
      icon('shuffle-seats', 'Shuffle seats', '⤨', [{ kind: 'inline', look: 'button', size: 13, text: 'Shuffle seats', title: 'The host’s button in the waiting room, 13px', from: [cite('btnSm')] }]),
      icon('birthday-cake', 'Optional: birthday cake', '🎂', [{ kind: 'inline', look: 'birthday', size: 15, text: 'Happy birthday!', title: 'The birthday banner, 15px', from: [cite('body')] }]),
      icon('party-popper', 'Optional: party popper', '🎉', [{ kind: 'inline', look: 'birthday', size: 15, text: 'Happy birthday!', title: 'The birthday banner, 15px', from: [cite('body')] }]),
    ],
  },
  {
    n: 6,
    title: 'Empty states',
    slots: [
      {
        id: 'no-games',
        name: 'No games yet',
        standIn: '♠ ♥ ♣ ♦',
        min: 120,
        aspect: 160 / 120,
        standInScale: 28 / 120,
        places: [{ kind: 'plain', w: 160, h: 120, fs: 28, on: 'panel', text: 'No games yet', title: 'A spot about 160 × 120 on /games (today four 28px suits)', from: [cite('emptySuits'), 'ART.md section 6'] }],
      },
      {
        id: 'no-hands',
        name: 'No hands scored yet',
        standIn: '',
        min: 64,
        places: [
          { kind: 'plain', w: 64, on: 'panel', text: 'No hands have been scored yet.', title: '64px', from: ['ART.md section 6: 64–96px'] },
          { kind: 'plain', w: 96, on: 'panel', text: 'No hands have been scored yet.', title: '96px', from: ['ART.md section 6: 64–96px'] },
        ],
      },
      {
        id: 'no-chat',
        name: 'Optional: no chat messages yet',
        standIn: '',
        min: 64,
        places: [{ kind: 'plain', w: 80, on: 'panel', text: 'No messages yet.', title: 'In the chat sheet, about 80px (a guess)', from: ['ART.md section 6'] }],
      },
    ],
  },
  {
    n: 7,
    title: 'Optional extras',
    note: 'The rules diagrams, the app sketches and the later phases have no size yet, so they aren’t here.',
    slots: [
      {
        id: 'open-seat',
        name: 'Waiting room: an open seat',
        standIn: '',
        min: 36,
        places: [{ kind: 'plain', w: 36, on: 'panel', text: 'Open seat', title: '36px', from: ['ART.md section 7'] }],
      },
    ],
  },
];

/** Every slot, in page order. */
export const SLOTS: Slot[] = SECTIONS.flatMap((s) => s.slots);
