import type { APIRoute } from 'astro';
import { TOO_MANY_ATTEMPTS } from '../../../lib/server/auth';
import { CODE_COOKIE, askToAdd, confirmAddress, emailOf, removeAddress, setCodeCookie } from '../../../lib/server/email';
import { isSecure, jsonError, noStore, readJsonObject } from '../../../lib/server/http';
import { emailOn } from '../../../lib/server/mail';

/** Your own email address. Site admins can see it too (admin.ts), and nobody else is ever sent it. */

const text = (value: unknown) => (typeof value === 'string' ? value : '');
const refused = (error: string) => noStore(jsonError(error, error === TOO_MANY_ATTEMPTS ? 429 : 400));

/** `{ email, on }`: your address or null, and whether the site can send email at all. */
export const GET: APIRoute = ({ locals }) => noStore(Response.json({ email: emailOf(locals.user!.id), on: emailOn() }));

/** Ask for a code to add or change it: `{ email, password }`. The password can be left out just after signing in with a code. */
export const POST: APIRoute = async ({ request, locals, cookies }) => {
  const { email, password } = await readJsonObject(request);
  const made = await askToAdd(locals.user!, locals.session, text(email), text(password), cookies.get(CODE_COOKIE)?.value);
  if ('error' in made) return refused(made.error);
  setCodeCookie(cookies, made, isSecure(request));
  return noStore(Response.json({ sent: true }));
};

/** Save the address the code went to: `{ code }`, from the same browser. */
export const PUT: APIRoute = async ({ request, locals, cookies }) => {
  const { code } = await readJsonObject(request);
  const result = confirmAddress(locals.user!, locals.session, cookies.get(CODE_COOKIE)?.value, text(code));
  if ('error' in result) return refused(result.error);
  cookies.delete(CODE_COOKIE, { path: '/' });
  return noStore(Response.json({ email: result.email }));
};

/** Take it off, and sign out your other devices: `{ password }`. */
export const DELETE: APIRoute = async ({ request, locals }) => {
  const { password } = await readJsonObject(request);
  const error = await removeAddress(locals.user!, locals.session, text(password));
  return error ? refused(error) : noStore(Response.json({ email: null }));
};
