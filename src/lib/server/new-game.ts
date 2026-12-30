import { DEFAULT_SETTINGS, type GameSettings } from '../engine/rules';
import { type GameKind, KINDS, type KindInfo, isKind } from '../kinds';
import { devToolsEnabled } from './env';
import { engineFor } from './engines';

/** Whether a new game of this kind can be started on this copy of the site. Games already going always carry on. */
export const isOpen = (kind: GameKind): boolean =>
  (KINDS[kind].open === 'live' || devToolsEnabled()) && (kind === 'hearts' || !!engineFor(kind));

/** The games to choose from here. */
export const openKinds = (): KindInfo[] => Object.values(KINDS).filter((k) => isOpen(k.kind));

/** The game a form or an address asks for, or Hearts if it isn't one that's open here. */
export const askedKind = (value: unknown): GameKind => (isKind(value) && isOpen(value) ? value : 'hearts');

/** What a new game's settings start from, with the score this game is usually played to. */
export const usualSettings = (kind: GameKind): GameSettings => ({ ...DEFAULT_SETTINGS, scoreLimit: KINDS[kind].limit });
