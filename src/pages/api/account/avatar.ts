import type { APIRoute } from 'astro';
import { avatarSrc } from '../../../lib/avatars';
import { readAvatarUpload, removeAvatar, saveAvatar } from '../../../lib/server/avatars';
import { publishPlayerChange } from '../../../lib/server/games';
import { jsonError, noStore } from '../../../lib/server/http';
import { takeAttempt } from '../../../lib/server/rate-limit';

/** Uploads per person per 15 minutes. Plenty for trying a few crops. */
const UPLOAD_LIMIT = 30;

/** Upload a new photo: the raw JPEG or WebP bytes as the body. The browser has already cropped it. */
export const POST: APIRoute = async ({ request, locals }) => {
  const user = locals.user!;
  if (!takeAttempt([{ key: `avatar:user:${user.id}`, limit: UPLOAD_LIMIT }])) {
    return noStore(jsonError('That’s a lot of new photos. Please wait a few minutes and try again.', 429));
  }
  const bytes = await readAvatarUpload(request);
  if (bytes instanceof Response) return noStore(bytes);

  const saved = saveAvatar(user.id, bytes);
  if ('error' in saved) return noStore(jsonError(saved.error, 400));
  publishPlayerChange(user.id);
  return noStore(Response.json({ avatar: avatarSrc(saved.id) }));
};

/** Remove the photo and go back to initials. */
export const DELETE: APIRoute = ({ locals }) => {
  const user = locals.user!;
  if (removeAvatar(user.id)) publishPlayerChange(user.id);
  return noStore(Response.json({ avatar: null }));
};
