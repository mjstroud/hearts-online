import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { AVATARS, BACKGROUNDS, CSS, FELTS, LAUNCH_PX, SECTIONS, SLOTS, cite, glowPx, landedPx } from './art-bench';
import { BUBBLE_R, THROW_PX, lob } from './taunt-client';
import { TAUNTS } from './taunts';
import { themeStyle } from './themes';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const read = (file: string) => readFileSync(`${ROOT}${file}`, 'utf8');
const squash = (s: string) => s.replace(/\s+/g, ' ').trim();

/** The body of every rule whose selector list ends with `selector` (rules here never nest braces). */
function ruleBodies(css: string, selector: string): string[] {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return [...css.matchAll(new RegExp(`(?:^|[\\s,}])${escaped}\\s*\\{`, 'g'))].map((m) => {
    const start = m.index + m[0].length;
    return squash(css.slice(start, css.indexOf('}', start)));
  });
}

describe('the sizes the art bench copies from the app', () => {
  // A change to the game's CSS fails here, so the bench (and its captions) can be brought up to date.
  it.each(Object.entries(CSS))('%s is still in its rule', (_, fact) => {
    const bodies = ruleBodies(read(fact.file), fact.selector);
    expect(bodies.length, `${fact.file} has no ${fact.selector} rule`).toBeGreaterThan(0);
    expect(bodies.some((b) => b.includes(squash(fact.decl))), `${fact.file} ${fact.selector} lost ${fact.decl}`).toBe(true);
  });

  it('draws each avatar at a size Table.svelte gives it', () => {
    const bodies = ruleBodies(read(CSS.avatar.file), '.seat-avatar');
    for (const { av } of AVATARS) expect(bodies.some((b) => b.includes(`--av: ${av}px`))).toBe(true);
  });

  it('works out a landed throw just as the lob does', () => {
    const from = { x: 50, y: 300, size: 42 };
    for (const { box } of AVATARS) {
      const l = lob(from, { x: 400, y: 60, size: box }, 800);
      expect(landedPx(box)).toBe(Math.round(l.land * THROW_PX * 10) / 10);
      expect(LAUNCH_PX).toBe(l.launch * THROW_PX);
    }
    // About 22px on a phone, 20px sideways and 24px on desktop, as ART.md says.
    expect(AVATARS.map((a) => Math.round(landedPx(a.box)))).toEqual([24, 22, 20]);
  });

  it('agrees with the code’s own constants', () => {
    expect(CSS.bubble.decl).toBe(`width: ${BUBBLE_R * 2}px`);
    expect(CSS.glow.decl).toBe('width: calc(100% + 36px)');
    expect(AVATARS.map((a) => glowPx(a.box))).toEqual([78, 74, 70]);
  });

  it('cites a file by a name that can’t be mistaken for another', () => {
    expect(cite('award')).toBe('games/[id]/stats.astro .sup-icon { width: 40px }');
    expect(cite('heart')).toBe('Table.svelte .heart { font-size: 20px }');
    expect(cite('badge')).toBe('styles/global.css .badge { font-size: 12px }');
  });
});

describe('the felt switch', () => {
  // The page sets these as a style attribute, so they must be custom properties and nothing else.
  it('only ever sets --felt-* custom properties', () => {
    for (const f of FELTS) {
      for (const decl of f.style.split(';')) expect(decl).toMatch(/^--felt-[a-z]+:[^;{}<>"]+$/);
    }
  });

  // Otherwise a viewer's own theme would show through the "default" felt.
  it('sets every felt token a theme can write', () => {
    const themed = themeStyle({ v: 1, colors: { felt: '#123456' } })
      .split(';')
      .map((d) => d.split(':')[0]);
    for (const f of FELTS) for (const name of themed) expect(f.style).toContain(`${name}:`);
  });

  // A custom property that names itself is invalid, and would take the felt's shadow away.
  it('never points a token at itself', () => {
    for (const f of FELTS) for (const decl of f.style.split(';')) expect(decl.slice(decl.indexOf(':'))).not.toContain(`var(${decl.split(':')[0]})`);
  });
});

describe('the slots', () => {
  it('have unique, plain file names', () => {
    const ids = SLOTS.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    // Lower case, as "Choose files…" lowercases a file's name to find its card.
    for (const id of ids) expect(id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
  });

  it('give every taunt a card, named for its id', () => {
    const taunts = SECTIONS[0].slots.map((s) => s.id).sort();
    expect(taunts).toEqual(TAUNTS.map((t) => t.id).sort());
  });

  it('each show somewhere, and say where every size comes from', () => {
    for (const slot of SLOTS) {
      expect(slot.places.length, slot.id).toBeGreaterThan(0);
      expect(slot.min, slot.id).toBeGreaterThan(0);
      for (const place of slot.places) {
        expect(place.title, slot.id).not.toBe('');
        expect(place.from.length, `${slot.id}: ${place.title}`).toBeGreaterThan(0);
      }
    }
  });

  it('run in ART.md’s section order', () => {
    expect(SECTIONS.map((s) => s.n)).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  it('are tested against all of ART.md’s backgrounds', () => {
    expect(BACKGROUNDS.map((b) => b.color)).toEqual(['#e6e0d4', '#d3eadf', '#f3ede2', '#1d1b19', '#0f0e0d', '#12301f', '#2f6fdf', '#e5383b', null]);
  });
});
