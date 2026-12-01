/** The scoreboard's score sheet: where a finished game was kept playing. */

import type { GameState } from './engine/game';

/** One "Keep playing": after which hand, and the score limit before and after it (null is no limit). */
export type Extension = NonNullable<GameState['extensions']>[number];

/** What the sheet says where the host chose Keep playing, e.g. "Kept playing · limit 100 → 150". */
export function keptPlayingLabel({ from, to }: Pick<Extension, 'from' | 'to'>): string {
  const was = from === null ? 'no limit' : `limit ${from}`;
  if (from === to) return `Kept playing · ${was}`;
  const now = to === null ? 'no limit' : from === null ? `limit ${to}` : String(to);
  return `Kept playing · ${was} → ${now}`;
}

export type SheetRow<H> = { hand: H } | { kept: Extension };

/**
 * The sheet's rows, newest first like the hands: each Keep playing sits between the hand it came
 * after and the next one, so just above that hand's row. One made before any hand goes last.
 */
export function sheetRows<H extends { number: number }>(newestFirst: readonly H[], extensions: readonly Extension[]): SheetRow<H>[] {
  // Newest first too. The sort keeps two made after the same hand in that order.
  const kept = extensions.slice().reverse().sort((a, b) => b.afterHand - a.afterHand);
  const rows: SheetRow<H>[] = [];
  let i = 0;
  for (const hand of newestFirst) {
    while (i < kept.length && kept[i].afterHand >= hand.number) rows.push({ kept: kept[i++] });
    rows.push({ hand });
  }
  while (i < kept.length) rows.push({ kept: kept[i++] });
  return rows;
}
