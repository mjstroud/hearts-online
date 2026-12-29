import type { APIContext } from 'astro';
import { avatarSrc } from '../../../../../lib/avatars';
import { AdminError, setCatPhoto } from '../../../../../lib/server/admin';
import { adminRoute } from '../../../../../lib/server/admin-api';
import { type CatSummary, type User, findCat, provenUntil } from '../../../../../lib/server/auth';
import { readAvatarUpload } from '../../../../../lib/server/avatars';
import { takeAttempt } from '../../../../../lib/server/rate-limit';

/**
 * A cat's photo, set by a site admin. Cats are named by username (bot-1 to bot-7) and must have
 * is_bot = 1, so a person's account can never be changed through here.
 */

/** Photo changes per admin per 15 minutes: all seven cats with a few tries each. */
const CHANGE_LIMIT = 30;

/** Before anything's read: their password lately, the rate limit, then the cat. setCatPhoto checks again. */
function catFor({ locals, params }: APIContext, admin: User): CatSummary {
  // The photo editor shows this on a page drawn while changes were still unlocked, so it says where to go.
  if (provenUntil(locals.session) === null) {
    throw new AdminError('Your 10 minutes are up. Reload this page, enter your password at the top, then pick the photo again.', 403, true);
  }
  // Removals count too: each change republishes every live table the cat sits at.
  if (!takeAttempt([{ key: `avatar:admin:${admin.id}`, limit: CHANGE_LIMIT }])) {
    throw new AdminError('That’s a lot of new photos. Please wait a few minutes and try again.', 429);
  }
  const cat = findCat(params.username ?? '');
  if (!cat) throw new AdminError('There’s no cat by that name.', 404);
  return cat;
}

/** Upload a cat's photo: the raw JPEG or WebP bytes as the body, exactly as /api/account/avatar takes them. */
export const POST = adminRoute(async (ctx, admin) => {
  const cat = catFor(ctx, admin);
  const bytes = await readAvatarUpload(ctx.request);
  if (bytes instanceof Response) return bytes;
  return { avatar: avatarSrc(setCatPhoto(ctx.locals.session, cat.username, bytes)) };
});

/** Remove a cat's photo, so it shows 🐱 again. */
export const DELETE = adminRoute((ctx, admin) => {
  const cat = catFor(ctx, admin);
  if (cat.avatarId) setCatPhoto(ctx.locals.session, cat.username, null);
  return { avatar: null };
});
