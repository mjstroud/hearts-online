import type { APIRoute } from 'astro';
import { TOO_MANY_ATTEMPTS } from '../../../lib/server/auth';
import { CODE_COOKIE, askToJoin, setCodeCookie } from '../../../lib/server/email';
import { clientIp, isSecure, jsonError, noStore, readJsonObject } from '../../../lib/server/http';

/**
 * Ask for a code to sign up with: `{ email, inviteCode? }`. No sign-in needed. `{ sent: true }` for any address,
 * whether or not it has an account. Then /api/auth/verify, and /api/auth/create.
 */
export const POST: APIRoute = async ({ request, cookies, clientAddress }) => {
  const { email, inviteCode } = await readJsonObject(request);
  if (typeof email !== 'string') return noStore(jsonError('Invalid request.'));
  const made = await askToJoin(email, typeof inviteCode === 'string' ? inviteCode : '', clientIp(request, clientAddress), cookies.get(CODE_COOKIE)?.value);
  if ('error' in made) return noStore(jsonError(made.error, made.error === TOO_MANY_ATTEMPTS ? 429 : 400));
  setCodeCookie(cookies, made, isSecure(request));
  return noStore(Response.json({ sent: true }));
};
