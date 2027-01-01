import type { APIRoute } from 'astro';
import { deleteGame, isMember, toGameError } from '../../../../lib/server/games';
import { jsonError } from '../../../../lib/server/http';

/** Delete a game for everyone, for good. Only its host can. */
export const DELETE: APIRoute = ({ params, locals }) => {
  const [id, user] = [params.id!, locals.user!];
  if (!isMember(id, user.id)) return jsonError('Game not found.', 404);
  try {
    deleteGame(id, user.id);
  } catch (err) {
    const { status, message } = toGameError(err);
    return jsonError(message, status);
  }
  return Response.json({ ok: true });
};
