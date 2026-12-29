import type { APIRoute } from 'astro';
import { TOO_MANY_ATTEMPTS, createSession, setSessionCookie } from '../../../lib/server/auth';
import { CODE_COOKIE, signInWithCode } from '../../../lib/server/email';
import { clientIp, isSecure, jsonError, noStore, readJsonObject } from '../../../lib/server/http';

/** Sign in with the code from /api/auth/code: `{ code }`, from the same browser. Answers `{ ok: true }` and the session cookie. */
export const POST: APIRoute = async ({ request, cookies, clientAddress }) => {
  const { code } = await readJsonObject(request);
  if (typeof code !== 'string') return noStore(jsonError('Invalid request.'));
  const result = signInWithCode(cookies.get(CODE_COOKIE)?.value, code, clientIp(request, clientAddress));
  if ('error' in result) {
    return noStore(Response.json({ error: result.error, over: result.over }, { status: result.error === TOO_MANY_ATTEMPTS ? 429 : 400 }));
  }
  const { token, expires } = createSession(result.user.id, { code: true });
  setSessionCookie(cookies, token, expires, isSecure(request));
  cookies.delete(CODE_COOKIE, { path: '/' });
  return noStore(Response.json({ ok: true }));
};
