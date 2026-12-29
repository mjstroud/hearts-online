import type { APIRoute } from 'astro';
import { TOO_MANY_ATTEMPTS } from '../../../lib/server/auth';
import { CODE_COOKIE, askToSignIn, setCodeCookie } from '../../../lib/server/email';
import { clientIp, isSecure, jsonError, noStore, readJsonObject } from '../../../lib/server/http';
import { emailOn } from '../../../lib/server/mail';

/**
 * Ask for a code to sign in with: `{ email }`, an address or a username. No sign-in needed. The answer is
 * `{ sent: true }` whether or not there's such an account, and a cookie ties the code to this browser.
 */
export const POST: APIRoute = async ({ request, cookies, clientAddress }) => {
  if (!emailOn()) return noStore(jsonError('This site can’t send email at the moment.', 503));
  const { email } = await readJsonObject(request);
  if (typeof email !== 'string') return noStore(jsonError('Invalid request.'));
  const made = askToSignIn(email, clientIp(request, clientAddress), cookies.get(CODE_COOKIE)?.value);
  if ('error' in made) return noStore(jsonError(made.error, made.error === TOO_MANY_ATTEMPTS ? 429 : 400));
  setCodeCookie(cookies, made, isSecure(request));
  return noStore(Response.json({ sent: true }));
};
