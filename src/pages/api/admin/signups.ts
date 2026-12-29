import { AdminError, pauseSignups } from '../../../lib/server/admin';
import { adminRoute, readJson } from '../../../lib/server/admin-api';

/** Pause new accounts, or open them again: `{ paused: true | false }`. */
export const POST = adminRoute(async ({ request, locals }) => {
  const { paused } = await readJson(request);
  if (typeof paused !== 'boolean') throw new AdminError('Invalid request.');
  pauseSignups(locals.session, paused);
  return { paused };
});
