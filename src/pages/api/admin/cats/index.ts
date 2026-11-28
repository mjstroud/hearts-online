import type { APIRoute } from 'astro';
import { avatarSrc } from '../../../../lib/avatars';
import { isAdmin, listCats } from '../../../../lib/server/auth';
import { jsonError, noStore } from '../../../../lib/server/http';

/**
 * The cats and their photos, for site admins: `{ cats: [{ username, name, avatar }] }`, where
 * `avatar` is the photo's URL or null for 🐱. Everyone else gets a 404, as /admin answers them.
 */
export const GET: APIRoute = ({ locals }) => {
  if (!isAdmin(locals.user)) return noStore(jsonError('Not found.', 404));
  const cats = listCats().map((c) => ({ username: c.username, name: c.displayName, avatar: avatarSrc(c.avatarId) }));
  return noStore(Response.json({ cats }));
};
