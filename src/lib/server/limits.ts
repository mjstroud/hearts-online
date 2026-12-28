import type { GameMode } from '../types';
import { type User, isAdmin } from './auth';
import { now, sql } from './db';

/**
 * How much one account can pile up, now that anyone can make one. All of it is far above what a person
 * playing cards needs: it's there so nobody can fill the server's memory or disk for a laugh.
 */

const DAY = 24 * 60 * 60 * 1000;
/** Games someone hosts that aren't finished. Sitting at other people's games never counts. */
export const HOSTED_LIMIT = 10;
/** Playtest tables, which keep their undo steps in memory. */
export const PLAYTEST_LIMIT = 5;
export const NEW_TABLES_A_DAY = 20;
/** Live streams, one per open game tab. Generous, because a phone that drops its connection leaves one behind for a while. */
export const STREAM_LIMIT = 20;

/** Why this person can't start another table just now, or null if they can. Site admins always can. */
export function newTableProblem(user: User, mode: GameMode): string | null {
  if (isAdmin(user)) return null;
  const count = (where: string, ...values: (string | number)[]) =>
    (sql(`SELECT COUNT(*) AS n FROM games WHERE owner_id = ? AND ${where}`).get(user.id, ...values) as { n: number }).n;
  const unfinished = count("mode = ? AND status != 'finished'", mode);
  if (mode === 'playtest' && unfinished >= PLAYTEST_LIMIT) {
    return `You have ${PLAYTEST_LIMIT} playtest tables already. Delete one from its settings, then start another.`;
  }
  if (mode === 'normal' && unfinished >= HOSTED_LIMIT) {
    return `You’re hosting ${HOSTED_LIMIT} games that aren’t finished. End or delete one, then start another.`;
  }
  if (count('created_at > ?', now() - DAY) >= NEW_TABLES_A_DAY) {
    return 'That’s a lot of new tables for one day. Please try again tomorrow.';
  }
  return null;
}
