import { readFileSync, readdirSync } from 'node:fs';
import { join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Stand-in for the OS "reduce motion" setting.
const reduced = vi.hoisted(() => ({ current: false }));
vi.mock('svelte/motion', () => ({ prefersReducedMotion: reduced }));

import { fade, fly, scale } from './motion';

const node = {} as Element;

beforeEach(() => {
  // Svelte's transitions read the element's resting opacity and transform.
  vi.stubGlobal('getComputedStyle', () => ({ opacity: '1', transform: 'none' }));
});

afterEach(() => {
  vi.unstubAllGlobals();
  reduced.current = false;
});

describe('motion transitions', () => {
  it('keep their timing when motion is allowed', () => {
    expect(fly(node, { y: 20, duration: 280, delay: 40 })).toMatchObject({ duration: 280, delay: 40 });
    expect(scale(node, { start: 0.9, duration: 180 })).toMatchObject({ duration: 180, delay: 0 });
    expect(fade(node)).toMatchObject({ duration: 400, delay: 0 });
  });

  it('finish at once when reduced motion is on', () => {
    reduced.current = true;
    const all = [
      fade(node, { duration: 160 }),
      fade(node),
      fly(node, { x: -160, duration: 280, delay: 90, opacity: 0.2 }),
      scale(node, { start: 0.96, duration: 200 }),
    ];
    for (const t of all) expect(t).toMatchObject({ duration: 0, delay: 0 });
  });

  it('follow the setting as it changes', () => {
    expect(fade(node, { duration: 150 }).duration).toBe(150);
    reduced.current = true;
    expect(fade(node, { duration: 150 }).duration).toBe(0);
    reduced.current = false;
    expect(fade(node, { duration: 150 }).duration).toBe(150);
  });
});

// Ground rule 4, checked in every stylesheet and <style> block under src (with comments dropped, as they
// may name what's no longer done).
describe('the CSS', () => {
  const SRC = fileURLToPath(new URL('..', import.meta.url));
  const sheets = readdirSync(SRC, { recursive: true, encoding: 'utf8' })
    .filter((f) => /\.(css|svelte|astro)$/.test(f))
    .map((f) => {
      const text = readFileSync(join(SRC, f), 'utf8');
      const css = f.endsWith('.css') ? text : [...text.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join('\n');
      return { file: f.split(sep).join('/'), css: css.replace(/\/\*[\s\S]*?\*\//g, '') };
    });

  /** The value of every declaration of these properties, with the file it's in. */
  const values = (props: string) =>
    sheets.flatMap(({ file, css }) =>
      [...css.matchAll(new RegExp(`(?:^|[\\s;{])(?:${props})\\s*:\\s*([^;}]*)`, 'g'))].map((m) => ({ file, value: m[1].trim() })),
    );

  it('is all read', () => {
    expect(sheets.map((s) => s.file)).toEqual(expect.arrayContaining(['styles/global.css', 'components/game/Table.svelte']));
    expect(values('transition').length).toBeGreaterThan(10);
  });

  it('has no animation that loops forever', () => {
    for (const v of values('animation|animation-iteration-count')) expect(v.value, v.file).not.toMatch(/\binfinite\b/);
  });

  // A shadow or filter repaints every frame it changes: it changes at once, or fades on a layer of its own.
  it('never transitions a shadow or a filter, or everything', () => {
    for (const v of values('transition|transition-property')) expect(v.value, v.file).not.toMatch(/\b(box-shadow|filter|all)\b/);
  });

  it('animates only transform and opacity in keyframes', () => {
    const props = sheets.flatMap(({ file, css }) =>
      [...css.matchAll(/@keyframes\s+[\w-]+\s*\{((?:[^{}]*\{[^{}]*\})*[^{}]*)\}/g)].flatMap((k) =>
        [...k[1].matchAll(/([\w-]+)\s*:/g)].map((p) => ({ file, prop: p[1] })),
      ),
    );
    expect(props.length).toBeGreaterThan(10);
    const allowed = ['transform', 'translate', 'scale', 'rotate', 'opacity', 'animation-timing-function'];
    for (const { file, prop } of props) expect(allowed, `${prop} in ${file}`).toContain(prop);
  });
});
