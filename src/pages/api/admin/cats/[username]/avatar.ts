import type { APIContext, APIRoute } from 'astro';
import { avatarSrc } from '../../../../../lib/avatars';
import { type CatSummary, findCat, isAdmin, provenUntil } from '../../../../../lib/server/auth';
import { readAvatarUpload, removeAvatar, saveAvatar } from '../../../../../lib/server/avatars';
import { publishPlayerChange } from '../../../../../lib/server/games';
import { jsonError, noStore } from '../../../../../lib/server/http';
import { takeAttempt } from '../../../../../lib/server/rate-limit';

/**
 * A cat's photo, set by a site admin. Cats are named by username (bot-1 to bot-7) and must have
 * is_bot = 1, so a person's account can never be changed through here.
 */

/** Photo changes per admin per 15 minutes: all seven cats with a few tries each. */
const CHANGE_LIMIT = 30;

/** Admins only (a 404 for everyone else, as /admin answers them), their password lately, the rate limit, then the cat. */
function catFor({ locals, params }: APIContext): CatSummary | Response {
  const admin = locals.user;
  if (!admin || !isAdmin(admin)) return jsonError('Not found.', 404);
  if (provenUntil(locals.session) === null) return jsonError('Enter your password again on the Admin page first, then try again.', 403);
  // Removals count too: each change republishes every live table the cat sits at.
  if (!takeAttempt([{ key: `avatar:admin:${admin.id}`, limit: CHANGE_LIMIT }])) {
    return jsonError('That’s a lot of new photos. Please wait a few minutes and try again.', 429);
  }
  return findCat(params.username ?? '') ?? jsonError('There’s no cat by that name.', 404);
}

/** Upload a cat's photo: the raw JPEG or WebP bytes as the body, exactly as /api/account/avatar takes them. */
export const POST: APIRoute = async (ctx) => {
  const cat = catFor(ctx);
  if (cat instanceof Response) return noStore(cat);
  const bytes = await readAvatarUpload(ctx.request);
  if (bytes instanceof Response) return noStore(bytes);

  const saved = saveAvatar(cat.id, bytes);
  if ('error' in saved) return noStore(jsonError(saved.error, 400));
  // Tables the cat is sitting at swap its 🐱 for the photo right away.
  publishPlayerChange(cat.id);
  return noStore(Response.json({ avatar: avatarSrc(saved.id) }));
};

/** Remove a cat's photo, so it shows 🐱 again. */
export const DELETE: APIRoute = (ctx) => {
  const cat = catFor(ctx);
  if (cat instanceof Response) return noStore(cat);
  if (removeAvatar(cat.id)) publishPlayerChange(cat.id);
  return noStore(Response.json({ avatar: null }));
};
