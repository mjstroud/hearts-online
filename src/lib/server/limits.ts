import type { GameMode } from '../types';
import { type User, isAdmin } from './auth';
import { now, sql } from './db';

/**
 * How much one account can pile up, now that anyone can make one. All of it is far above what a person
 * playing cards needs: it's there so nobody can fill the server's memory or disk for a laugh.
 */

const DAY = 24 * 60 * 60 * 1000;
/**
 * Unfinished games someone made. Whoever hosts one now, it still counts for whoever made it: otherwise two
 * accounts could pass tables back and forth for ever, or fill up someone else's. Sitting at one never counts.
 */
export const HOSTED_LIMIT = 10;
const MADE_BY = 'COALESCE(created_by, owner_id)';
/** Playtest tables, which keep their undo steps in memory. */
export const PLAYTEST_LIMIT = 5;
export const NEW_TABLES_A_DAY = 20;
/** Live streams, one per open game tab. Generous, because a phone that drops its connection leaves one behind for a while. */
export const STREAM_LIMIT = 20;

/** Why this person has made enough tables for today, or null. A rematch counts as one. Site admins never have. */
export function tooManyToday(user: User): string | null {
  if (isAdmin(user)) return null;
  const { n } = sql(`SELECT COUNT(*) AS n FROM games WHERE ${MADE_BY} = ? AND created_at > ?`).get(user.id, now() - DAY) as { n: number };
  return n >= NEW_TABLES_A_DAY ? 'That’s a lot of new tables for one day. Please try again tomorrow.' : null;
}

/** Why this person can't start another table just now, or null if they can. Site admins always can. */
export function newTableProblem(user: User, mode: GameMode): string | null {
  if (isAdmin(user)) return null;
  const { n: unfinished } = sql(`SELECT COUNT(*) AS n FROM games WHERE ${MADE_BY} = ? AND mode = ? AND status != 'finished'`).get(
    user.id,
    mode,
  ) as { n: number };
  if (mode === 'playtest' && unfinished >= PLAYTEST_LIMIT) {
    return `You have ${PLAYTEST_LIMIT} playtest tables already. Delete one from its settings, then start another.`;
  }
  if (mode === 'normal' && unfinished >= HOSTED_LIMIT) {
    return `You’ve started ${HOSTED_LIMIT} games that aren’t finished. End or delete one, then start another.`;
  }
  return tooManyToday(user);
}
