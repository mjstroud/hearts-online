import type { APIRoute } from 'astro';
import { isAdmin } from '../../../lib/server/auth';
import { jsonError, noStore } from '../../../lib/server/http';
import { siteStatus } from '../../../lib/server/site-status';

/** How the site is doing right now, for site admins (SiteStatus). Everyone else gets a 404, as /admin answers them. */
export const GET: APIRoute = ({ locals }) =>
  noStore(isAdmin(locals.user) ? Response.json(siteStatus()) : jsonError('Not found.', 404));
