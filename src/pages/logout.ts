import type { APIRoute } from 'astro';
import { SESSION_COOKIE, deleteSession } from '../lib/server/auth';
import { CODE_COOKIE, dropJoin } from '../lib/server/email';

export const POST: APIRoute = ({ cookies, redirect }) => {
  const token = cookies.get(SESSION_COOKIE)?.value;
  if (token) deleteSession(token);
  cookies.delete(SESSION_COOKIE, { path: '/' });
  // Nor is anything half done left for whoever has the tablet next: a code's page shows the address it went to.
  dropJoin(cookies.get(CODE_COOKIE)?.value);
  cookies.delete(CODE_COOKIE, { path: '/' });
  return redirect('/', 303);
};
