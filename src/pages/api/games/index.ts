import type { APIRoute } from 'astro';
import { normalizeSettings } from '../../../lib/engine/rules';
import { KINDS, isKind, seatsText } from '../../../lib/kinds';
import { GAME_NAME_MAX, clipToLength } from '../../../lib/names';
import { engineFor } from '../../../lib/server/engines';
import { createGame, createPlaytest, loadGame, validSettings } from '../../../lib/server/games';
import { jsonError } from '../../../lib/server/http';
import { newTableProblem } from '../../../lib/server/limits';
import { isOpen, usualSettings } from '../../../lib/server/new-game';

/**
 * Start a game: what /games/new and /playtest do, for an app. `{ game, name, settings?, rules? }`, plus
 * `playtest: true` and `players` for a solo table with the cats. Anything left out is the usual.
 */
export const POST: APIRoute = async ({ request, locals }) => {
  const user = locals.user!;
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return jsonError('Invalid request.');
  }
  if (!body || typeof body !== 'object') return jsonError('Invalid request.');
  const { game = 'hearts', settings = {}, rules = {}, playtest = false, players } = body;
  if (!isKind(game) || !isOpen(game)) return jsonError('That game isn’t open yet.');
  if (!validSettings(settings, game)) return jsonError('Those settings aren’t valid.');
  if (game === 'hearts' ? Object.keys(Object(rules)).length > 0 : !engineFor(game)!.checkRules(rules)) return jsonError('Those house rules aren’t valid.');
  if (typeof playtest !== 'boolean') return jsonError('Invalid request.');
  const { name: gameName, min, max } = KINDS[game];
  if (playtest && players !== undefined && !(Number.isInteger(players) && (players as number) >= min && (players as number) <= max)) {
    return jsonError(`${gameName} needs ${seatsText(KINDS[game])} players.`);
  }
  const name = clipToLength(typeof body.name === 'string' ? body.name : '', GAME_NAME_MAX) || (playtest ? 'Playtest' : '');
  if (!name) return jsonError('Give your game a name.');
  const problem = newTableProblem(user, playtest ? 'playtest' : 'normal');
  if (problem) return jsonError(problem);

  const chosen = normalizeSettings({ ...usualSettings(game), ...settings });
  const id = playtest ? createPlaytest(user.id, name, chosen, (players as number) ?? Math.min(4, max), game, rules) : createGame(user.id, name, chosen, game, rules);
  return Response.json({ id, joinCode: loadGame(id)!.joinCode }, { status: 201 });
};
