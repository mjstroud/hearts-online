import type { APIRoute } from 'astro';
import { setUserTheme } from '../../../lib/server/auth';
import { jsonError, noStore, readCapped } from '../../../lib/server/http';
import { takeAttempt } from '../../../lib/server/rate-limit';
import { DEFAULT_COLORS, checkTheme, readThemeInput, themeStyle } from '../../../lib/themes';

/**
 * Your own colours (src/lib/themes.ts). Only you see them, so a change goes out to nobody's tables: your
 * own pages pick it up from the style on <html> the next time they load.
 */

/** Saves and resets per person per 15 minutes: plenty for trying one colour after another. */
const CHANGE_LIMIT = 60;
/** A whole theme is a few hundred bytes, so anything near this isn't one. */
const MAX_BODY = 2048;
const TOO_BIG = 'That’s too much to be a theme.';

/** Saving and resetting share one count. */
const allowed = (userId: number) => takeAttempt([{ key: `theme:user:${userId}`, limit: CHANGE_LIMIT }]);
const tooMany = () => noStore(jsonError('That’s a lot of changes. Please wait a few minutes and try again.', 429));

/** Your theme (null for Color Block), and Color Block's colours for the builder to start from. */
export const GET: APIRoute = ({ locals }) => noStore(Response.json({ theme: locals.user!.theme, defaults: DEFAULT_COLORS }));

/**
 * Save a theme: `{ colors: { felt: '#0b5d3b', ... } }`. Colours left out, or the same as Color Block's, are
 * Color Block's. Answered with the saved theme and the style the page should now carry.
 */
export const PUT: APIRoute = async ({ request, locals }) => {
  const user = locals.user!;
  if (!allowed(user.id)) return tooMany();
  if (Number(request.headers.get('content-length')) > MAX_BODY) return noStore(jsonError(TOO_BIG, 413));
  const bytes = await readCapped(request, MAX_BODY);
  if (!bytes) return noStore(jsonError(TOO_BIG, 413));

  let body: unknown;
  try {
    body = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return noStore(jsonError('Invalid request.'));
  }
  const input = readThemeInput(body);
  if ('error' in input) return noStore(jsonError(input.error));

  // Every problem, so the builder can mark each colour involved. setUserTheme checks again before saving.
  const { errors } = checkTheme(input.theme);
  if (errors.length) return noStore(Response.json({ error: errors[0].message, problems: errors }, { status: 400 }));
  const saved = setUserTheme(user.id, input.theme);
  if ('error' in saved) return noStore(jsonError(saved.error));
  return noStore(Response.json({ theme: saved.theme, style: themeStyle(saved.theme) }));
};

/** Back to Color Block. */
export const DELETE: APIRoute = ({ locals }) => {
  const user = locals.user!;
  if (!allowed(user.id)) return tooMany();
  setUserTheme(user.id, null);
  return noStore(Response.json({ theme: null, style: '' }));
};
