import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type ChatBack, chatBack } from './chat-back';

type Entry = { state: unknown; scroll?: ScrollRestoration };

/**
 * A tab's history as a browser keeps it, on its last entry: back and forward land a moment later, with a
 * popstate. Each entry keeps its own scroll setting, which a new entry copies from the one it was added on.
 */
function fakeTab(start: Entry[], readyState: DocumentReadyState = 'complete') {
  const entries = start.map((e) => ({ state: e.state, scroll: e.scroll ?? ('auto' as ScrollRestoration) }));
  let at = entries.length - 1;
  const on = new Map<string, Set<() => void>>();
  const fire = (type: string) => on.get(type)?.forEach((f) => f());
  const go = (by: number) => {
    if (!entries[at + by]) return;
    setTimeout(() => {
      at += by;
      fire('popstate');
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
  const document = { readyState };
  const win = {
    history,
    document,
    addEventListener: (type: string, f: () => void) => on.set(type, (on.get(type) ?? new Set()).add(f)),
    removeEventListener: (type: string, f: () => void) => on.get(type)?.delete(f),
  };
  const finishLoading = () => {
    document.readyState = 'complete';
    fire('load');
  };
  return { win, entries, at: () => at, finishLoading };
}

/** A game page: its chat, with `chatBack` wired in as Game.svelte does. */
function gamePage(start: Entry[] = [{ state: null }], readyState?: DocumentReadyState) {
  const tab = fakeTab(start, readyState);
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

const CHAT = { 'hearts:chat': true };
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
    const page = gamePage([{ state: { other: 1 } }]);
    page.openChat();
    expect(page.tab.win.history.state).toEqual({ other: 1, ...CHAT });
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

  it('a page that opens on one (a reload with chat open) keeps chat closed and takes the entry off', () => {
    const page = gamePage([{ state: null }, { state: CHAT }]);
    expect(page.isOpen()).toBe(false);
    land();
    expect(page.tab.at()).toBe(0);
    page.openChat();
    expect(page.tab.at()).toBe(1);
    expect(page.tab.entries).toHaveLength(2);
  });

  it('waits for the page to finish loading first', () => {
    const page = gamePage([{ state: null }, { state: CHAT }], 'interactive');
    land();
    expect(page.tab.at()).toBe(1);
    page.tab.finishLoading();
    land();
    expect(page.tab.at()).toBe(0);
  });

  it('leaves it be if chat was opened before then', () => {
    const page = gamePage([{ state: null }, { state: CHAT }], 'interactive');
    page.openChat();
    page.tab.finishLoading();
    land();
    expect(page.isOpen()).toBe(true);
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

  it('goes back to the browser after a reload with chat open, though both entries kept the page’s setting', () => {
    const page = gamePage([
      { state: null, scroll: 'manual' },
      { state: CHAT, scroll: 'manual' },
    ]);
    land();
    vi.advanceTimersByTime(1000);
    expect(page.tab.at()).toBe(0);
    expect(page.tab.win.history.scrollRestoration).toBe('auto');
  });

  it('goes back to the browser when the page opens on its own entry, left before that second was up', () => {
    const page = gamePage([{ state: null, scroll: 'manual' }]);
    expect(page.tab.win.history.scrollRestoration).toBe('auto');
    expect(page.isOpen()).toBe(false);
  });
});

describe('a browser that refuses the entry', () => {
  it('still opens and closes chat, never goes back, and leaves scroll to the browser', () => {
    const page = gamePage();
    const back = vi.spyOn(page.tab.win.history, 'back');
    page.tab.win.history.pushState = () => {
      throw new Error('SecurityError');
    };
    page.openChat();
    expect(page.tab.win.history.scrollRestoration).toBe('auto');
    page.closeChat();
    land();
    expect(page.isOpen()).toBe(false);
    expect(back).not.toHaveBeenCalled();
  });
});
