import type { APIRoute } from 'astro';
import { TOO_MANY_ATTEMPTS, createSession, setSessionCookie } from '../../../lib/server/auth';
import { CODE_COOKIE, finishJoining, joinAsHolder } from '../../../lib/server/email';
import { clientIp, isSecure, jsonError, noStore, readJsonObject } from '../../../lib/server/http';

/**
 * The last step of signing up, in the browser whose code was right. `{ name, agree: true, password? }` makes the
 * account: agree is to the Terms and the Privacy Policy, and being old enough. If /api/auth/verify said the address has an
 * account, `{ carryOn: true }` signs in to it. Answers `{ ok: true }` and the session cookie.
 */
export const POST: APIRoute = async ({ request, cookies, clientAddress }) => {
  const { name, agree, carryOn, password = '' } = await readJsonObject(request);
  // Never an account that's quietly missing the password somebody thinks they chose.
  if (typeof password !== 'string') return noStore(jsonError('A password has to be text.'));
  const token = cookies.get(CODE_COOKIE)?.value;
  const result =
    carryOn === true ? joinAsHolder(token) : await finishJoining(token, typeof name === 'string' ? name : '', agree === true, clientIp(request, clientAddress), password);
  if ('error' in result) return noStore(jsonError(result.error, result.error === TOO_MANY_ATTEMPTS ? 429 : 400));
  const { token: session, expires } = createSession(result.user.id, { code: carryOn === true || !password });
  setSessionCookie(cookies, session, expires, isSecure(request));
  cookies.delete(CODE_COOKIE, { path: '/' });
  return noStore(Response.json({ ok: true }));
};
