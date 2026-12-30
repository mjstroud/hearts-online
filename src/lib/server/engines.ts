import { dominoes } from '../engine/dominoes/engine';
import { packBoard } from '../engine/dominoes/wire';
import { euchre } from '../engine/euchre/engine';
import type { Engine } from '../engine/table';
import type { GameKind, OtherKind } from '../kinds';

/** The rules behind every game that isn't Hearts, which keeps its own path through games.ts. */
const ENGINES: Partial<Record<OtherKind, Engine>> = { dominoes: { ...dominoes, pack: packBoard } as unknown as Engine, euchre: euchre as unknown as Engine };

/** null for Hearts, and for a game this build doesn't know. */
export const engineFor = (kind: GameKind | null): Engine | null => (kind && kind !== 'hearts' ? (ENGINES[kind] ?? null) : null);
