import { readFileSync, readdirSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { BUBBLE_R, EMOTE_PX, THROW_PX } from '../../lib/taunt-client';
import { TAUNTS } from '../../lib/taunts';
import { DRAWINGS, drawingOf } from './taunt-art';

const SRC = fileURLToPath(new URL('../..', import.meta.url));

/** Every source file under src (tests aside), as paths from src with forward slashes. */
function sources(dir = SRC): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) return sources(full);
    return /\.(ts|svelte|astro)$/.test(entry.name) && !entry.name.endsWith('.test.ts') ? [relative(SRC, full).split(sep).join('/')] : [];
  });
}
const read = (file: string) => readFileSync(join(SRC, file), 'utf8');

describe('the taunts’ drawings', () => {
  it('are only for real taunts', () => {
    const ids = new Set(TAUNTS.map((t) => t.id));
    for (const id of DRAWINGS.keys()) expect(ids).toContain(id);
  });

  it('fall back to the emoji: a taunt without a drawing has none, and nothing else does either', () => {
    for (const t of TAUNTS) expect(drawingOf(t.id)).toBe(DRAWINGS.get(t.id) ?? null);
    expect(drawingOf('constructor')).toBeNull();
    expect(drawingOf('nope')).toBeNull();
  });

  // beside() places a bubble by BUBBLE_R and lob() scales a throw against THROW_PX, so the boxes drawn must match.
  it('sit in boxes the size taunt-client works with', () => {
    const css = read('components/game/TauntLayer.svelte');
    const rule = (selector: string) => new RegExp(`\\n  \\${selector} \\{([^}]*)\\}`).exec(css)?.[1] ?? '';
    expect(rule('.b')).toContain(`width: ${2 * BUBBLE_R}px;`);
    expect(rule('.b')).toContain(`height: ${2 * BUBBLE_R}px;`);
    expect(rule('.b')).toContain(`margin: -${BUBBLE_R}px 0 0 -${BUBBLE_R}px;`);
    expect(rule('.up')).toContain(`width: ${THROW_PX}px;`);
    expect(rule('.up')).toContain(`height: ${THROW_PX}px;`);
    expect(rule('.up')).toContain(`left: -${THROW_PX / 2}px;`);
    expect(rule('.up')).toContain(`top: -${THROW_PX / 2}px;`);
    // A bubble's square fits inside it.
    expect(EMOTE_PX).toBeLessThan(2 * BUBBLE_R);
  });

  // The game page can't afford them: they load with the taunts' layer, and only TauntArt draws a taunt.
  it('load only with the taunts’ lazy layer', () => {
    const importers = (name: string) => sources().filter((f) => new RegExp(`from '\\./${name}'|from '[./]*components/game/${name}'`).test(read(f)));
    expect(importers('taunt-art')).toEqual(['components/game/TauntArt.svelte']);
    expect(importers('TauntArt.svelte')).toEqual(['components/game/TauntLayer.svelte']);
    expect(read('components/game/TauntLayer.svelte')).not.toMatch(/\.emoji\b/);
  });
});
