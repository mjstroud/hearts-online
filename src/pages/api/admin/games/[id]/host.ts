import { makeHostAsAdmin } from '../../../../../lib/server/admin';
import { adminRoute, readJson } from '../../../../../lib/server/admin-api';

/** Give a game a new host: `{ userId }`, a person seated at it. The host can do the same with the makeHost action. */
export const POST = adminRoute(async ({ params, request, locals }) => {
  const { userId } = await readJson(request);
  makeHostAsAdmin(locals.session, params.id ?? '', userId);
  return { hostId: userId };
});
