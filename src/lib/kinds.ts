/**
 * The games the site knows. Small and safe for the browser: names, seats, who wins and whether a game is
 * open yet. Hearts keeps its own engine; every other game's rules sit behind the Engine interface
 * (src/lib/engine/table.ts).
 */
export type GameKind = 'hearts' | 'dominoes' | 'euchre';
/** The games that run on the Engine interface. */
export type OtherKind = Exclude<GameKind, 'hearts'>;

export interface KindInfo {
  kind: GameKind;
  name: string;
  min: number;
  max: number;
  /** Whose total wins: Hearts' lowest, or the highest. */
  wins: 'low' | 'high';
  /** The score a new game is played to, and the choices offered. null is no limit. */
  limit: number | null;
  limits: readonly number[];
  /** Its rules page. */
  rules: string;
  /**
   * `live` can be started everywhere; `dev` only where dev tools are on (the dev site and npm run dev),
   * while the real site says "under construction".
   */
  open: 'live' | 'dev';
}

export const KINDS: Readonly<Record<GameKind, KindInfo>> = {
  hearts: { kind: 'hearts', name: 'Hearts', min: 4, max: 5, wins: 'low', limit: null, limits: [50, 100, 200], rules: '/rules', open: 'live' },
  dominoes: {
    kind: 'dominoes',
    name: 'Dominoes',
    min: 2,
    max: 5,
    wins: 'high',
    limit: 250,
    limits: [100, 150, 200, 250, 500],
    rules: '/rules/dominoes',
    open: 'live',
  },
  euchre: { kind: 'euchre', name: 'Euchre', min: 4, max: 4, wins: 'high', limit: 10, limits: [5, 7, 10, 11, 15], rules: '/rules/euchre', open: 'live' },
};

export const OTHER_KINDS: readonly OtherKind[] = ['dominoes', 'euchre'];

export const isKind = (value: unknown): value is GameKind => typeof value === 'string' && Object.hasOwn(KINDS, value);
export const isOtherKind = (value: unknown): value is OtherKind => isKind(value) && value !== 'hearts';

/** "4", "4 or 5", "2 to 5". */
export function seatsText({ min, max }: Pick<KindInfo, 'min' | 'max'>): string {
  return min === max ? `${min}` : max === min + 1 ? `${min} or ${max}` : `${min} to ${max}`;
}

/** Each seat's place, 1 for the best total. In pairs, partners share a place and the pair behind them is 2nd, not 3rd. */
export function placesOf(scores: readonly number[], wins: KindInfo['wins'], pairs = false): number[] {
  const better = (a: number, b: number) => (wins === 'low' ? a < b : a > b);
  return scores.map((s) => 1 + scores.filter((o) => better(o, s)).length / (pairs ? 2 : 1));
}

/** The seats with the best total. */
export function leadersOf(scores: readonly number[], wins: KindInfo['wins']): number[] {
  if (!scores.length) return [];
  const best = wins === 'low' ? Math.min(...scores) : Math.max(...scores);
  return scores.flatMap((s, seat) => (s === best ? [seat] : []));
}
