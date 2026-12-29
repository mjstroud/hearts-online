import { recentActions } from '../../../lib/server/admin';
import { adminRoute } from '../../../lib/server/admin-api';

/** What admins have done, newest first: `{ actions, older }`. `?before=` with the last `older` gets the next page. */
export const GET = adminRoute(({ url }) => recentActions(url.searchParams.get('before')));
