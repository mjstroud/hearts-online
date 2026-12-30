import type { APIRoute } from 'astro';
import { createSession, setSessionCookie } from '../../../lib/server/auth';
import { CODE_COOKIE, finishJoining, joinAsHolder } from '../../../lib/server/email';
import { clientIp, isSecure, jsonError, noStore, readJsonObject } from '../../../lib/server/http';

/**
 * The last step of signing up, in the browser whose code was right. `{ name, agree: true }` makes the account:
 * agree is to the Terms and the Privacy Policy, and being old enough. If /api/auth/verify said the address has an
 * account, `{ carryOn: true }` signs in to it. Answers `{ ok: true }` and the session cookie.
 */
export const POST: APIRoute = async ({ request, cookies, clientAddress }) => {
  const { name, agree, carryOn } = await readJsonObject(request);
  const token = cookies.get(CODE_COOKIE)?.value;
  const result =
    carryOn === true ? joinAsHolder(token) : finishJoining(token, typeof name === 'string' ? name : '', agree === true, clientIp(request, clientAddress));
  if ('error' in result) return noStore(jsonError(result.error));
  const { token: session, expires } = createSession(result.user.id, { code: true });
  setSessionCookie(cookies, session, expires, isSecure(request));
  cookies.delete(CODE_COOKIE, { path: '/' });
  return noStore(Response.json({ ok: true }));
};
