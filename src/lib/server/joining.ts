import { findGameIdByCode } from './games';
import { peekLimit, takeAttempt } from './rate-limit';

/**
 * Looking up a join code. A right one shows a game's name and who's sitting there, so wrong ones are
 * counted per person: plenty for typos, far too few to go fishing with.
 */

/** Wrong codes one person can try in 15 minutes. */
export const WRONG_CODE_LIMIT = 20;

const wrongCodes = (userId: number) => [{ key: `join:user:${userId}`, limit: WRONG_CODE_LIMIT }];

/** Why this person can't try a code just now, or null if they can. */
export const codesBlocked = (userId: number): string | null =>
  peekLimit(wrongCodes(userId)).ok ? null : 'That’s a lot of wrong codes. Please wait a few minutes and try again.';

export function lookUpCode(userId: number, code: string): { id: string } | { error: string } {
  const blocked = codesBlocked(userId);
  if (blocked) return { error: blocked };
  const id = findGameIdByCode(code);
  if (id) return { id };
  takeAttempt(wrongCodes(userId));
  return { error: 'No game uses that code. Double-check it with the host.' };
}
