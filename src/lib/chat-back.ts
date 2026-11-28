/**
 * Back closes chat (Android's back gesture or button, an iPhone's swipe from the edge, a mouse's back button)
 * instead of leaving the game. Open chat is a history entry of its own, at the same address; closing it any
 * other way (×, the backdrop, Escape) takes that entry off again, so the next back still leaves the game.
 * Game.svelte loads this on every game page, so it stays small.
 */

const MARK = 'hearts:chat';

type Win = Pick<Window, 'addEventListener' | 'removeEventListener'> & {
  history: Pick<History, 'state' | 'pushState' | 'back' | 'scrollRestoration'>;
};

export interface ChatBack {
  /** Chat has just opened. */
  opened(): void;
  /** Chat has just closed, whichever way. */
  closed(): void;
  stop(): void;
}

/**
 * `open` and `close` are the page's own, and call `opened` and `closed` in turn. An entry still marked as
 * open chat (the page reloaded with chat open, or forward after back) opens chat, so back closes it as usual.
 */
export function chatBack(isOpen: () => boolean, open: () => void, close: () => void, win: Win = window): ChatBack {
  const h = win.history;
  const marked = () => {
    try {
      const s: unknown = h.state;
      return !!s && typeof s === 'object' && (s as Record<string, unknown>)[MARK] === true;
    } catch {
      return false;
    }
  };
  /** A history.back() is under way, taking chat's entry off after chat closed some other way. */
  let unwinding = false;
  // The page puts its own scroll back as chat closes (Game.svelte, and Table.svelte sideways), so the browser
  // mustn't as well, a moment later, to where the page was when chat opened. Its own way comes back after.
  const restoring = h.scrollRestoration;
  let restoreLater: ReturnType<typeof setTimeout> | undefined;

  function opened() {
    // While an old entry is still coming off, the new one goes on once it has (onPop).
    if (unwinding || marked()) return;
    clearTimeout(restoreLater);
    try {
      h.scrollRestoration = 'manual';
      const s: unknown = h.state;
      h.pushState({ ...(s && typeof s === 'object' ? s : {}), [MARK]: true }, '');
    } catch {
      /* Safari limits how often a page may do this: back then leaves the game, as before */
    }
  }

  function closed() {
    if (unwinding || !marked()) return;
    unwinding = true;
    h.back();
  }

  function onPop() {
    const wasUnwinding = unwinding;
    unwinding = false;
    if (marked()) {
      if (!isOpen()) open();
      return;
    }
    if (isOpen()) {
      // Opened again before the old entry had come off: it gets a new one.
      if (wasUnwinding) return opened();
      close();
    }
    clearTimeout(restoreLater);
    restoreLater = setTimeout(() => {
      try {
        if (!marked()) h.scrollRestoration = restoring;
      } catch {}
    }, 1000);
  }

  win.addEventListener('popstate', onPop);
  if (marked() && !isOpen()) open();
  return {
    opened,
    closed,
    stop() {
      win.removeEventListener('popstate', onPop);
      clearTimeout(restoreLater);
    },
  };
}
