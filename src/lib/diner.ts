/**
 * Restaurant mode's words for the host's final hand. Only the words change: the control on the settings
 * page and the notice at the table work just as they do at any other table.
 */

/** The table's chip while the host's final hand is being played. */
export const finalHandChip = (restaurant: boolean) => (restaurant ? 'Check, please' : 'Final hand');

/** The settings page's words: the button that asks for it, the heading once it's asked, and the table's notice. */
export function finalHandWords(restaurant: boolean): { ask: string; set: string; notice: string } {
  return restaurant
    ? { ask: 'Check, please', set: 'The check is coming after this hand', notice: '“Check, please”' }
    : { ask: 'Make this the final hand', set: 'This is the final hand', notice: 'a “final hand” notice' };
}
