import { AdminError, changeAccount, getAccount, linksMadeBy, unfinishedGames } from '../../../../lib/server/admin';
import { accountId, adminRoute, readJson } from '../../../../lib/server/admin-api';
import { siteOrigin } from '../../../../lib/server/http';

/** One account, the unfinished games they sit at, and who they made reset links for as an admin: `{ account, games, linksMade }`. */
export const GET = adminRoute(({ params }) => {
  const account = getAccount(accountId(params.id));
  if (!account) throw new AdminError('That account doesn’t exist.', 404);
  return { account, games: unfinishedGames(account.id), linksMade: linksMadeBy(account.id) };
});

/**
 * Change it: `{ action }`, one of resetLink, rename (with `name`), removePhoto, signOut, disable, enable,
 * giveAdmin, takeAdmin or delete (with `confirm`, their username). Needs the password given lately (/api/admin/unlock).
 * resetLink answers with the link, which is shown nowhere else.
 */
export const POST = adminRoute(async ({ params, request, locals }) => {
  const id = accountId(params.id);
  const { done, link } = changeAccount(locals.session, id, await readJson(request));
  return { done, ...(link && { link: `${siteOrigin(request)}/reset/${link.token}`, expires: link.expires.getTime() }) };
});
