import { AdminError } from '../../../lib/server/admin';
import { adminRoute, readJson } from '../../../lib/server/admin-api';
import { TOO_MANY_ATTEMPTS, confirmPassword } from '../../../lib/server/auth';
import { makeBackup } from '../../../lib/server/site-status';

/**
 * Download the whole database, zipped: `{ password }`. It holds everything, so it asks for the password
 * every time, however lately it was given for something else.
 */
export const POST = adminRoute(async ({ request, locals }, admin) => {
  const { password } = await readJson(request);
  const problem = await confirmPassword(admin.id, typeof password === 'string' ? password : '');
  if (problem) throw new AdminError(problem, problem === TOO_MANY_ATTEMPTS ? 429 : 403);
  return makeBackup(locals.session);
});
