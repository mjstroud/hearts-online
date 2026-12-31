import type { APIRoute } from 'astro';
import { reviewHand } from '../../../../../lib/engine/review';
import { engineFor } from '../../../../../lib/server/engines';
import { getHandRecord, getRoundRecord, isMember, loadGame } from '../../../../../lib/server/games';
import { jsonError } from '../../../../../lib/server/http';
import { handNames } from '../../../../../lib/server/stats';

/**
 * The trick review for one finished hand. Every trick in it was played face up, so any member may see it. For any
 * game but Hearts it's the same summary the table shows when the hand ends, which never has what stayed face down.
 */
export const GET: APIRoute = ({ params, locals }) => {
  const gameId = params.id!;
  // Same answer for "no such game" and "not your game", like the state endpoint.
  if (!isMember(gameId, locals.user!.id)) return jsonError('Game not found.', 404);
  const number = /^\d{1,9}$/.test(params.number ?? '') ? Number(params.number) : 0;
  const engine = engineFor(loadGame(gameId)!.kind);
  if (engine) {
    const round = number > 0 ? getRoundRecord(gameId, number) : null;
    if (!round) return jsonError('Hand not found.', 404);
    return Response.json({ ...(engine.summary(round) as object), names: handNames(gameId, round) }, { headers: { 'Cache-Control': 'no-store' } });
  }
  const record = number > 0 ? getHandRecord(gameId, number) : null;
  // Only finished hands are on record, so a hand still being played is "not found" too.
  if (!record) return jsonError('Hand not found.', 404);
  // The names of the people who played this hand: a seat may have changed hands since.
  const review = { ...reviewHand(record), names: handNames(gameId, record) };
  return Response.json(review, { headers: { 'Cache-Control': 'no-store' } });
};
