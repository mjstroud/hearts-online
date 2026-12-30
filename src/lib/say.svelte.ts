/**
 * The one-line message over the felt at any table but Hearts (whose moments are richer: moments.ts), and
 * whether an update is one this tab really watched happen.
 */

/** A line with a name in it that may be cut short. */
export interface Line {
  pre?: string;
  name: string;
  post: string;
}

/** Each line stays up this long. */
export const SAY_MS = 1700;
const MAX_WAITING = 3;

/** Shows lines one after another. Call `stop` when the table goes. */
export function createSayer() {
  let now = $state.raw<Line | null>(null);
  let waiting: Line[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  const next = () => {
    now = waiting.shift() ?? null;
    timer = now ? setTimeout(next, SAY_MS) : undefined;
  };
  return {
    get now() {
      return now;
    },
    /** Queue lines. The oldest waiting ones give way, so a busy table never falls behind itself. */
    say(...lines: Line[]) {
      if (!lines.length) return;
      waiting = [...waiting, ...lines].slice(-MAX_WAITING);
      if (!timer) next();
    },
    hush() {
      clearTimeout(timer);
      timer = undefined;
      waiting = [];
      now = null;
    },
  };
}

/**
 * Whether each new view follows straight on from the last: not the first one (a page load), not across a gap in
 * versions (a reconnect catching up), and not while the page is hidden or just back. Only those make a message
 * or slide something in.
 */
export function createWatcher() {
  let seen: number | null = null;
  let quietUntil = 0;
  return {
    saw(version: number): boolean {
      const live = seen !== null && version - seen <= 1 && !document.hidden && Date.now() >= quietUntil;
      seen = version;
      return live;
    },
    /** The page came back into view: what arrives in the next moment is catching up. */
    back() {
      quietUntil = Date.now() + 2500;
    },
  };
}
