import type { APIRoute } from 'astro';
import { TOO_MANY_ATTEMPTS, createSession, setSessionCookie } from '../../../lib/server/auth';
import { CODE_COOKIE, type CodeProblem, checkJoinCode, joinStep, setCodeCookie, signInWithCode } from '../../../lib/server/email';
import { clientIp, isSecure, jsonError, noStore, readJsonObject } from '../../../lib/server/http';

const refused = ({ error, over }: CodeProblem) => noStore(Response.json({ error, over }, { status: error === TOO_MANY_ATTEMPTS ? 429 : 400 }));

/**
 * Type a code from an email: `{ code }`, from the browser that asked. One from /api/auth/code signs in, and answers
 * `{ ok: true }` and the session cookie. One from /api/auth/signup answers `{ new: true }`, or `{ account: name }`
 * when the address already has one. Either way /api/auth/create comes next.
 */
export const POST: APIRoute = async ({ request, cookies, clientAddress }) => {
  const { code } = await readJsonObject(request);
  if (typeof code !== 'string') return noStore(jsonError('Invalid request.'));
  const token = cookies.get(CODE_COOKIE)?.value;
  const ip = clientIp(request, clientAddress);
  if (joinStep(token)?.step === 'code') {
    const made = checkJoinCode(token, code, ip);
    if ('error' in made) return refused(made);
    setCodeCookie(cookies, made, isSecure(request));
    const step = joinStep(token);
    return noStore(Response.json(step?.step === 'account' ? { account: step.name } : { new: true }));
  }
  const result = signInWithCode(token, code, ip);
  if ('error' in result) return refused(result);
  const { token: session, expires } = createSession(result.user.id, { code: true });
  setSessionCookie(cookies, session, expires, isSecure(request));
  cookies.delete(CODE_COOKIE, { path: '/' });
  return noStore(Response.json({ ok: true }));
};
