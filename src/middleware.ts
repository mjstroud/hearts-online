import { defineMiddleware } from 'astro:middleware';
import { SESSION_COOKIE, ensureAdmin, getSessionUser, setSessionCookie } from './lib/server/auth';
import { resumeBots } from './lib/server/games';
import { devToolsEnabled, isDevSite } from './lib/server/env';
import { canonicalRedirect, isSecure } from './lib/server/http';
import { ACCEPT_TERMS_PATH, isPageLoad, needsTerms, termsGatedPath } from './lib/terms';

const g = globalThis as typeof globalThis & { __heartsBooted?: boolean };

const PROTECTED = ['/games', '/stats', '/join', '/account', '/playtest', '/admin', '/api/', '/avatars/'];
/** The only API calls that work signed out, by their whole path: they're how you sign in with a code, or sign up. */
const SIGNED_OUT_API = new Set(['/api/auth/code', '/api/auth/signup', '/api/auth/verify', '/api/auth/create']);
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function sameOrigin(request: Request): boolean {
  const origin = request.headers.get('origin');
  if (!origin) return !['cross-site', 'same-site'].includes(request.headers.get('sec-fetch-site') ?? '');
  const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host');
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

/**
 * A small policy that can't break a page: no plugins, no <base>, forms only post here, and nobody else
 * can put the site in a frame. (/dev/phones shows the game in a frame of its own, so dev tools allow the
 * same site to.) It doesn't limit scripts or styles yet.
 */
const contentPolicy = () =>
  `object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors ${devToolsEnabled() ? "'self'" : "'none'"}`;

export const onRequest = defineMiddleware(async (ctx, next) => {
  if (!g.__heartsBooted) {
    g.__heartsBooted = true;
    ensureAdmin();
    resumeBots();
  }

  // One public address: send visitors on any other host (the fly.dev name, www.) to SITE_URL.
  const canonical = canonicalRedirect(ctx.request, ctx.url);
  if (canonical) return canonical;

  // Astro's image resizer comes with the server, but nothing here uses it, and it's slow work anyone could ask for.
  if (/^\/_image\/?$/.test(ctx.url.pathname)) return new Response('Not found.', { status: 404 });

  if (!SAFE_METHODS.has(ctx.request.method) && !sameOrigin(ctx.request)) {
    return new Response('Cross-site request blocked.', { status: 403 });
  }

  // Wait for the whole body before looking at who's asking. Otherwise someone about to be signed out could
  // hold a half-sent request open, and finish it afterwards. Bodies are capped at 64 KB (astro.config.mjs).
  if (ctx.request.body && !SAFE_METHODS.has(ctx.request.method)) {
    await ctx.request
      .clone()
      .arrayBuffer()
      .catch(() => {}); // Cut off or too big: whoever reads it next finds out for themselves.
  }

  ctx.locals.user = null;
  ctx.locals.session = null;
  const token = ctx.cookies.get(SESSION_COOKIE)?.value;
  if (token) {
    const session = getSessionUser(token);
    if (session) {
      ctx.locals.user = session.user;
      ctx.locals.session = session.id;
      if (session.renewed) setSessionCookie(ctx.cookies, token, session.renewed, isSecure(ctx.request));
    } else {
      ctx.cookies.delete(SESSION_COOKIE, { path: '/' });
    }
  }

  const path = ctx.url.pathname;
  if (!ctx.locals.user && !SIGNED_OUT_API.has(path) && PROTECTED.some((p) => path === p || path.startsWith(p.endsWith('/') ? p : `${p}/`))) {
    if (path.startsWith('/api/')) {
      return Response.json({ error: 'Please sign in.' }, { status: 401 });
    }
    // Photos load as <img>, so a redirect to the sign-in page would be no use.
    if (path.startsWith('/avatars/')) {
      return new Response('Please sign in.', {
        status: 401,
        headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
      });
    }
    return ctx.redirect(`/login?next=${encodeURIComponent(path + ctx.url.search)}`);
  }

  // Anyone who hasn't agreed to the current terms is asked once, on their next page load. API calls,
  // the live stream and photos are never redirected, so a game tab that's already open keeps working.
  const user = ctx.locals.user;
  const askTerms = !!user && !user.isBot && needsTerms(user.termsVersion);
  if (askTerms && termsGatedPath(path) && isPageLoad(ctx.request.method, ctx.request.headers)) {
    return ctx.redirect(`${ACCEPT_TERMS_PATH}?next=${encodeURIComponent(path + ctx.url.search)}`);
  }

  const response = await next();
  try {
    response.headers.set('X-Content-Type-Options', 'nosniff');
    response.headers.set('X-Frame-Options', devToolsEnabled() ? 'SAMEORIGIN' : 'DENY');
    // Photos send a stricter policy of their own.
    if (!response.headers.has('Content-Security-Policy')) response.headers.set('Content-Security-Policy', contentPolicy());
    // Only over https: a local server, or a phone testing on the LAN, stays on http.
    if (isSecure(ctx.request)) response.headers.set('Strict-Transport-Security', 'max-age=31536000');
    response.headers.set('Referrer-Policy', 'same-origin');
    // Keep the dev site out of search results.
    if (isDevSite()) response.headers.set('X-Robots-Tag', 'noindex, nofollow');
  } catch {
    // Some responses (e.g. Response.redirect) have immutable headers.
  }
  return response;
});
