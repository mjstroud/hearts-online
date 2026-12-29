/** In-process pub/sub for live game updates over Server-Sent Events. */

export interface Subscriber {
  userId: number;
  /** The sign-in it belongs to (Locals.session), so signing that out closes it. */
  session?: string;
  send(event: string, data: unknown): void;
  /** Hang up this stream: once someone is removed or the game is deleted, it has nothing more to say. */
  close?(): void;
  /** Hang up because they've been signed out. The rest of the table sees them go offline. */
  signOut?(): void;
}

const g = globalThis as typeof globalThis & { __heartsHub?: Map<string, Set<Subscriber>> };
const channels: Map<string, Set<Subscriber>> = (g.__heartsHub ??= new Map());

export function subscribe(gameId: string, sub: Subscriber): () => void {
  let set = channels.get(gameId);
  if (!set) channels.set(gameId, (set = new Set()));
  set.add(sub);
  return () => {
    set.delete(sub);
    if (set.size === 0) channels.delete(gameId);
  };
}

export function subscribers(gameId: string): Subscriber[] {
  return [...(channels.get(gameId) ?? [])];
}

/** Send one person's open streams something nobody else at the table may hear. Never throws. */
export function sendTo(gameId: string, userId: number, event: string, data: unknown): void {
  for (const s of subscribers(gameId)) {
    if (s.userId !== userId) continue;
    try {
      s.send(event, data);
    } catch (err) {
      console.error('Failed to push update', err);
    }
  }
}

/**
 * Close live streams whose sign-in has ended. Call it once the change is saved, never inside the
 * transaction: closing one sends the rest of its table an update. Never throws.
 */
export function closeStreams(ended: (s: Subscriber) => boolean): void {
  for (const s of [...channels.values()].flatMap((set) => [...set]).filter(ended)) {
    try {
      s.signOut?.();
    } catch (err) {
      console.error('Failed to close a live stream', err);
    }
  }
}

/** How many people have a game open right now, and at how many tables. */
export function whoIsHere(): { people: number; tables: number } {
  const people = new Set<number>();
  for (const subs of channels.values()) for (const s of subs) people.add(s.userId);
  return { people: people.size, tables: channels.size };
}

/** How many live streams one person has open, across every game. */
export function streamsOpen(userId: number): number {
  let n = 0;
  for (const subs of channels.values()) for (const s of subs) if (s.userId === userId) n += 1;
  return n;
}

export function onlineUsers(gameId: string): Set<number> {
  return new Set(subscribers(gameId).map((s) => s.userId));
}
