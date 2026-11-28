import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type ChatBack, chatBack } from './chat-back';

/** A tab's history as a browser keeps it, on its last entry: back and forward land a moment later, with a popstate. */
function fakeTab(states: unknown[]) {
  const entries = states.map((state) => ({ state, scroll: 'auto' as ScrollRestoration }));
  let at = entries.length - 1;
  const pops = new Set<() => void>();
  const go = (by: number) => {
    if (!entries[at + by]) return;
    setTimeout(() => {
      at += by;
      pops.forEach((p) => p());
    });
  };
  const history = {
    get state() {
      return entries[at].state;
    },
    get scrollRestoration() {
      return entries[at].scroll;
    },
    set scrollRestoration(v: ScrollRestoration) {
      entries[at].scroll = v;
    },
    pushState(state: unknown) {
      entries.splice(at + 1);
      entries.push({ state: structuredClone(state), scroll: entries[at].scroll });
      at++;
    },
    back: () => go(-1),
    forward: () => go(1),
  };
  const win = {
    history,
    addEventListener: (_: string, p: () => void) => pops.add(p),
    removeEventListener: (_: string, p: () => void) => pops.delete(p),
  };
  return { win, entries, at: () => at };
}

/** A game page: its chat, with `chatBack` wired in as Game.svelte does. */
function gamePage(...states: unknown[]) {
  const tab = fakeTab(states.length ? states : [null]);
  let open = false;
  let back: ChatBack | undefined;
  const openChat = () => {
    if (open) return;
    open = true;
    back?.opened();
  };
  const closeChat = () => {
    if (!open) return;
    open = false;
    back?.closed();
  };
  back = chatBack(() => open, openChat, closeChat, tab.win as never);
  return { tab, openChat, closeChat, isOpen: () => open, back };
}

const land = () => vi.advanceTimersByTime(1);

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('back with chat open', () => {
  it('closes chat and stays on the game', () => {
    const page = gamePage();
    page.openChat();
    expect(page.tab.entries).toHaveLength(2);
    expect(page.tab.at()).toBe(1);
    page.tab.win.history.back();
    land();
    expect(page.isOpen()).toBe(false);
    expect(page.tab.at()).toBe(0);
  });

  it('adds one entry however often chat is asked to open', () => {
    const page = gamePage();
    page.openChat();
    page.back.opened();
    expect(page.tab.entries).toHaveLength(2);
  });

  it('keeps anything else the entry held', () => {
    const page = gamePage({ other: 1 });
    page.openChat();
    expect(page.tab.win.history.state).toEqual({ other: 1, 'hearts:chat': true });
  });
});

describe('closing chat another way (×, the backdrop, Escape)', () => {
  it('takes its entry off, so the next back leaves the game', () => {
    const page = gamePage();
    page.openChat();
    page.closeChat();
    land();
    expect(page.tab.at()).toBe(0);
    expect(page.isOpen()).toBe(false);
  });

  it('opened again before that lands: chat stays open with one entry, and back still closes it', () => {
    const page = gamePage();
    page.openChat();
    page.closeChat();
    page.openChat();
    page.closeChat();
    page.openChat();
    land();
    expect(page.isOpen()).toBe(true);
    expect(page.tab.at()).toBe(1);
    expect(page.tab.entries).toHaveLength(2);
    page.tab.win.history.back();
    land();
    expect(page.isOpen()).toBe(false);
    expect(page.tab.at()).toBe(0);
  });
});

describe('an entry still marked as open chat', () => {
  it('forward after back opens chat again', () => {
    const page = gamePage();
    page.openChat();
    page.tab.win.history.back();
    land();
    (page.tab.win.history as { forward: () => void }).forward();
    land();
    expect(page.isOpen()).toBe(true);
    expect(page.tab.entries).toHaveLength(2);
  });

  it('a page loaded on one (a reload with chat open) opens chat, and closing it takes the entry off', () => {
    const page = gamePage(null, { 'hearts:chat': true });
    expect(page.isOpen()).toBe(true);
    expect(page.tab.entries).toHaveLength(2);
    page.closeChat();
    land();
    expect(page.isOpen()).toBe(false);
    expect(page.tab.at()).toBe(0);
    page.openChat();
    expect(page.tab.at()).toBe(1);
    expect(page.tab.entries).toHaveLength(2);
  });
});

describe('scroll', () => {
  it('is the page’s own business while chat is open, and the browser’s again a second after it’s gone', () => {
    const page = gamePage();
    page.openChat();
    expect(page.tab.entries.map((e) => e.scroll)).toEqual(['manual', 'manual']);
    page.closeChat();
    land();
    // The browser restores scroll as it lands, so not straight away.
    expect(page.tab.win.history.scrollRestoration).toBe('manual');
    vi.advanceTimersByTime(1000);
    expect(page.tab.win.history.scrollRestoration).toBe('auto');
  });
});

describe('a browser that refuses the entry', () => {
  it('still opens and closes chat, and never goes back', () => {
    const page = gamePage();
    const back = vi.spyOn(page.tab.win.history, 'back');
    page.tab.win.history.pushState = () => {
      throw new Error('SecurityError');
    };
    page.openChat();
    page.closeChat();
    land();
    expect(page.isOpen()).toBe(false);
    expect(back).not.toHaveBeenCalled();
  });
});
