import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEFAULT_COLORS } from '../themes';

// A throwaway database, set before the server modules open it.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hearts-theme-test-'));
process.env.DATABASE_PATH = path.join(dir, 'test.db');
const { sql } = await import('./db');
const { getUser } = await import('./auth');
const { THEME_SAVE_LIMIT, TOO_MANY_SAVES, pickerColors, submitThemeForm, themeInputFromForm } = await import('./theme-form');

let userCount = 0;
function addUser() {
  const name = `painter${++userCount}`;
  const res = sql('INSERT INTO users (username, display_name, password_hash, created_at) VALUES (?, ?, NULL, ?)').run(name, name, Date.now());
  return getUser(Number(res.lastInsertRowid))!;
}

const stored = (id: number) => (sql('SELECT theme FROM users WHERE id = ?').get(id) as { theme: string | null }).theme;

describe('reading the form', () => {
  it('takes one field per colour and ignores everything else', () => {
    expect(themeInputFromForm({ intent: 'save', felt: '#0b5d3b', red: '#c1121f', nope: '#123456' })).toEqual({
      colors: { felt: '#0b5d3b', red: '#c1121f' },
    });
    expect(themeInputFromForm({})).toEqual({ colors: {} });
  });

  it('shows the saved colours, or Color Block’s, with any good colours that were just tried', () => {
    expect(pickerColors(null)).toEqual(DEFAULT_COLORS);
    expect(pickerColors({ v: 1, colors: { red: '#c1121f' } })).toEqual({ ...DEFAULT_COLORS, red: '#c1121f' });
    const tried = pickerColors({ v: 1, colors: { red: '#c1121f' } }, { red: '#FFD60A', black: 'black', felt: DEFAULT_COLORS.felt });
    expect(tried).toEqual({ ...DEFAULT_COLORS, red: '#ffd60a' });
  });
});

describe('saving without JavaScript', () => {
  it('saves only what differs from Color Block, and resets', () => {
    const user = addUser();
    const res = submitThemeForm(user, { ...DEFAULT_COLORS, intent: 'save', felt: '#0b5d3b' });
    expect(res).toEqual({ done: 'saved', theme: { v: 1, colors: { felt: '#0b5d3b' } } });
    expect(getUser(user.id)!.theme).toEqual({ v: 1, colors: { felt: '#0b5d3b' } });

    expect(submitThemeForm(getUser(user.id)!, { ...DEFAULT_COLORS, intent: 'reset' })).toEqual({ done: 'reset', theme: null });
    expect(stored(user.id)).toBeNull();
  });

  it('saves all of Color Block as no theme at all', () => {
    const user = addUser();
    expect(submitThemeForm(user, { ...DEFAULT_COLORS, intent: 'save' })).toEqual({ done: 'saved', theme: null });
    expect(stored(user.id)).toBeNull();
  });

  it('refuses unreadable colours, keeps the old theme, and gives back what was tried', () => {
    const user = addUser();
    submitThemeForm(user, { intent: 'save', back: '#0b3d91' });
    const before = stored(user.id);
    const res = submitThemeForm(getUser(user.id)!, { intent: 'save', back: '#0b3d91', red: '#ffd60a' });
    expect(res).toMatchObject({ status: 400, colors: { ...DEFAULT_COLORS, back: '#0b3d91', red: '#ffd60a' } });
    expect('error' in res && res.error).toMatch(/hard to read/);
    expect(stored(user.id)).toBe(before);
  });

  it('refuses anything that isn’t a colour, rather than dropping it', () => {
    const user = addUser();
    const res = submitThemeForm(user, { intent: 'save', red: 'url(x)' });
    expect(res).toEqual({ error: 'Hearts and diamonds: pick a colour like #1d1b19.', status: 400, colors: DEFAULT_COLORS });
    expect(stored(user.id)).toBeNull();
  });

  it('stops after a lot of saves in a row', () => {
    const user = addUser();
    for (let i = 0; i < THEME_SAVE_LIMIT; i++) expect(submitThemeForm(user, { intent: 'save', red: '#c1121f' })).toHaveProperty('done');
    expect(submitThemeForm(user, { intent: 'reset' })).toMatchObject({ error: TOO_MANY_SAVES, status: 429 });
    expect(getUser(user.id)!.theme).toEqual({ v: 1, colors: { red: '#c1121f' } });
  });
});
