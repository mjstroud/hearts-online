/** How the Your games page is laid out: what needs you first, then a section for each game, then the rest. */

import { type GameKind, KINDS, leadersOf } from './kinds';
import type { GameListItem } from './types';

export interface GamesList {
  /** Waiting on you, whichever game it is. */
  turn: GameListItem[];
  /** Everything else going on, a section a game in the site's usual order: tables being played, then waiting rooms. */
  kinds: { title: string; items: GameListItem[] }[];
  finished: GameListItem[];
  playtests: GameListItem[];
}

const kindOf = (g: GameListItem): GameKind | null => (g.kind === undefined ? 'hearts' : g.kind);

/** null is a game this version of the site can't play (types.ts). */
export function kindName(g: GameListItem): string {
  const kind = kindOf(g);
  return kind ? KINDS[kind].name : 'Another game';
}

/** Within a section, games stay in the order they come in: the latest move first. */
export function sortGames(games: readonly GameListItem[]): GamesList {
  const real = games.filter((g) => g.mode === 'normal');
  const mine = (g: GameListItem) => g.status === 'active' && g.yourTurn;
  const going = [...real.filter((g) => g.status === 'active' && !mine(g)), ...real.filter((g) => g.status === 'lobby')];
  const kinds = [...(Object.keys(KINDS) as GameKind[]), null];
  return {
    turn: real.filter(mine),
    kinds: kinds
      .map((kind) => ({ title: kind ? KINDS[kind].name : 'Other games', items: going.filter((g) => kindOf(g) === kind) }))
      .filter((section) => section.items.length),
    finished: real.filter((g) => g.status === 'finished'),
    playtests: games.filter((g) => g.mode === 'playtest'),
  };
}

/** How a finished game came out, in a few words. */
export function resultWords(g: GameListItem): string {
  const scores = g.players.map((p) => p.score);
  if (!g.handsPlayed && !scores.some(Boolean)) return 'No hands finished';
  const winners = leadersOf(scores, KINDS[kindOf(g) ?? 'hearts'].wins).map((i) => g.players[i]);
  const names = [...winners.filter((p) => p.isMe).map(() => 'You'), ...winners.filter((p) => !p.isMe).map((p) => p.name)];
  return `${names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0]} won`;
}
