import type { APIRoute } from 'astro';
import { TOO_MANY_ATTEMPTS, confirmPassword, isAdmin } from '../../../lib/server/auth';
import { jsonError, noStore } from '../../../lib/server/http';
import { makeBackup } from '../../../lib/server/site-status';

/**
 * Download the whole database, zipped. Site admins only (a 404 for everyone else), and only with their
 * password again: `{ password }` as JSON.
 */
export const POST: APIRoute = async ({ locals, request }) => {
  const admin = locals.user;
  if (!admin || !isAdmin(admin)) return noStore(jsonError('Not found.', 404));
  const body = (await request.json().catch(() => null)) as { password?: unknown } | null;
  const problem = await confirmPassword(admin.id, typeof body?.password === 'string' ? body.password : '');
  if (problem) return noStore(jsonError(problem, problem === TOO_MANY_ATTEMPTS ? 429 : 403));
  return makeBackup();
};
