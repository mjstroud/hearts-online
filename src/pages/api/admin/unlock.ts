import { AdminError } from '../../../lib/server/admin';
import { adminRoute, readJson } from '../../../lib/server/admin-api';
import { TOO_MANY_ATTEMPTS, provenUntil, proveSession, unproveSession } from '../../../lib/server/auth';

/**
 * Give your password again, `{ password }`, so admin changes work from this sign-in for 10 minutes. Answers
 * `{ until }`. DELETE ends it early.
 */
export const POST = adminRoute(async ({ request, locals }, admin) => {
  const { password } = await readJson(request);
  const problem = await proveSession(locals.session ?? '', admin.id, typeof password === 'string' ? password : '');
  if (problem) throw new AdminError(problem, problem === TOO_MANY_ATTEMPTS ? 429 : 403);
  return { until: provenUntil(locals.session) };
});

export const DELETE = adminRoute(({ locals }) => {
  unproveSession(locals.session ?? '');
  return { until: null };
});
