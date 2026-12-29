import { adminRoute } from '../../../lib/server/admin-api';
import { siteStatus } from '../../../lib/server/site-status';

/** How the site is doing right now, for site admins (SiteStatus). */
export const GET = adminRoute(() => siteStatus());
