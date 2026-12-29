import { listAccounts } from '../../../../lib/server/admin';
import { adminRoute } from '../../../../lib/server/admin-api';

/** People's accounts, newest first: `{ accounts, total }`. `?q=` finds a name or username. */
export const GET = adminRoute(({ url }) => listAccounts(url.searchParams.get('q') ?? ''));
