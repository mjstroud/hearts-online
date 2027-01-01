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

/** How long a line stays up, and how long when another is waiting: the cats move faster than people read. */
const SAY_MS = 1700;
const BRIEF_MS = 800;
const MAX_WAITING = 2;

/** Shows lines one after another. Call `hush` when the table goes. */
export function createSayer() {
  let now = $state.raw<Line | null>(null);
  let waiting: Line[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  let since = 0;
  const next = () => {
    now = waiting.shift() ?? null;
    since = Date.now();
    timer = now ? setTimeout(next, waiting.length ? BRIEF_MS : SAY_MS) : undefined;
  };
  return {
    get now() {
      return now;
    },
    /** Queue lines. The oldest waiting ones give way, so a busy table never falls behind itself. */
    say(...lines: Line[]) {
      if (!lines.length) return;
      waiting = [...waiting, ...lines].slice(-MAX_WAITING);
      if (!timer) return next();
      clearTimeout(timer);
      timer = setTimeout(next, Math.max(0, since + BRIEF_MS - Date.now()));
    },
    /** The hand is over: the newest line goes up at once, or stays, and nothing else waits behind it. */
    finish(...lines: Line[]) {
      waiting = [...waiting, ...lines].slice(-1);
      if (!waiting.length) return;
      clearTimeout(timer);
      next();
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
      // The same version again is your own move, drawn before the server answers: never catching up.
      const step = seen === null ? Infinity : version - seen;
      const live = !document.hidden && (step < 1 || (step === 1 && Date.now() >= quietUntil));
      seen = version;
      return live;
    },
    /** The page came back into view: what arrives in the next moment is catching up. */
    back() {
      quietUntil = Date.now() + 2500;
    },
  };
}
