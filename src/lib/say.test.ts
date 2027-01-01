import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSayer, createWatcher } from './say.svelte';

// Vitest doesn't compile runes. The timing is what's checked here, so a plain value will do.
vi.stubGlobal('$state', { raw: (v: unknown) => v });

const line = (name: string) => ({ name, post: '' });

describe('the message over the felt', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('stays up to be read, then goes', () => {
    const s = createSayer();
    s.say(line('A'));
    vi.advanceTimersByTime(1600);
    expect(s.now?.name).toBe('A');
    vi.advanceTimersByTime(200);
    expect(s.now).toBeNull();
  });

  it('gives way sooner when another is waiting, so a busy table never falls far behind', () => {
    const s = createSayer();
    s.say(line('A'));
    vi.advanceTimersByTime(300);
    s.say(line('B'), line('C'));
    expect(s.now?.name).toBe('A');
    vi.advanceTimersByTime(500);
    expect(s.now?.name).toBe('B');
    vi.advanceTimersByTime(800);
    expect(s.now?.name).toBe('C');
    // One that has been read already gives way at once.
    vi.advanceTimersByTime(1000);
    s.say(line('D'));
    vi.advanceTimersByTime(1);
    expect(s.now?.name).toBe('D');
    // Only the newest two wait.
    s.say(...['E', 'F', 'G'].map(line));
    vi.advanceTimersByTime(800);
    expect(s.now?.name).toBe('F');
  });

  it('ends a hand on the newest line, without wiping one that says it already', () => {
    const s = createSayer();
    s.say(line('A'));
    s.finish();
    expect(s.now?.name).toBe('A');
    s.say(line('B'), line('C'));
    s.finish();
    expect(s.now?.name).toBe('C');
    s.finish(line('D'));
    expect(s.now?.name).toBe('D');
    vi.advanceTimersByTime(1700);
    expect(s.now).toBeNull();
  });

  it('hushes at once', () => {
    const s = createSayer();
    s.say(line('A'), line('B'));
    s.hush();
    expect(s.now).toBeNull();
    vi.advanceTimersByTime(5000);
    expect(s.now).toBeNull();
    s.say(line('C'));
    expect(s.now?.name).toBe('C');
  });
});

describe('whether this tab watched it happen', () => {
  const page = { hidden: false };
  beforeEach(() => {
    vi.useFakeTimers();
    page.hidden = false;
    vi.stubGlobal('document', page);
  });
  afterEach(() => void vi.useRealTimers());

  it('did if it came next, not on a page load, after a gap or while hidden', () => {
    const w = createWatcher();
    expect([w.saw(4), w.saw(5), w.saw(7), w.saw(8)]).toEqual([false, true, false, true]);
    page.hidden = true;
    expect(w.saw(9)).toBe(false);
  });

  it('is quiet just after the page comes back, but never about your own move', () => {
    const w = createWatcher();
    w.saw(4);
    w.back();
    expect(w.saw(5)).toBe(false);
    // Your own tile, drawn before the server answers: the version hasn't moved.
    expect(w.saw(5)).toBe(true);
    expect(w.saw(6)).toBe(false);
    vi.advanceTimersByTime(2500);
    expect(w.saw(7)).toBe(true);
  });
});
