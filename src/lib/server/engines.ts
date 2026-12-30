import type { Engine } from '../engine/table';
import type { GameKind, OtherKind } from '../kinds';

/** The rules behind every game that isn't Hearts, which keeps its own path through games.ts. */
const ENGINES: Partial<Record<OtherKind, Engine>> = {};

/** null for Hearts, and for a game this build doesn't know. */
export const engineFor = (kind: GameKind | null): Engine | null => (kind && kind !== 'hearts' ? (ENGINES[kind] ?? null) : null);
