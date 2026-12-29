import { isIPv6 } from 'node:net';

/** True when the browser reached us over HTTPS (directly or via a TLS-terminating proxy). */
export function isSecure(request: Request): boolean {
  const proto = request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim();
  return proto ? proto === 'https' : new URL(request.url).protocol === 'https:';
}

/** The configured public address (SITE_URL, e.g. https://shootthesun.com), if there is one. */
function configuredSite(): URL | null {
  const raw = process.env.SITE_URL?.trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url : null;
  } catch {
    return null;
  }
}

const requestHost = (request: Request) =>
  request.headers.get('x-forwarded-host') ?? request.headers.get('host') ?? new URL(request.url).host;

/** This site's public origin: SITE_URL if set, otherwise whatever host the browser used (proxy-aware). */
export function siteOrigin(request: Request): string {
  const site = configuredSite();
  if (site) return site.origin;
  return `${isSecure(request) ? 'https' : 'http'}://${requestHost(request)}`;
}

/**
 * A page's address for link previews (og:url): the path alone, never the query. A join link opened
 * signed out lands on /login?next=/join/CODE, and a preview must not carry the code. A password-reset
 * link carries its token in the path, so its preview points at the sign-in page instead.
 */
export function previewUrl(request: Request, url: URL): string {
  return `${siteOrigin(request)}${url.pathname.startsWith('/reset/') ? '/login' : url.pathname}`;
}

/**
 * With SITE_URL set, requests that arrive on any other host (the fly.dev address, www.) are
 * permanently redirected there, so everyone shares one address and one sign-in cookie.
 * Health checks are left alone: the host polls the machine directly.
 */
export function canonicalRedirect(request: Request, url: URL): Response | null {
  const site = configuredSite();
  if (!site || url.pathname === '/healthz') return null;
  const host = requestHost(request).toLowerCase();
  if (host === site.host.toLowerCase() || /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host)) return null;
  return new Response(null, { status: 308, headers: { Location: `${site.origin}${url.pathname}${url.search}` } });
}

/** Only allow redirects back into this site (a single-slash path with no whitespace, control chars or backslashes). */
export function safeNext(next: string | null | undefined, fallback = '/games'): string {
  if (!next || !next.startsWith('/') || next.startsWith('//') || /[\x00-\x20\x7f\\]/.test(next)) return fallback;
  try {
    const base = 'http://local.invalid';
    const url = new URL(next, base);
    if (url.origin !== base) return fallback;
    // Check the normalized path too: dot segments like "/.//evil.com" collapse into "//evil.com",
    // which a browser treats as another site.
    const path = url.pathname + url.search;
    if (path.startsWith('//') || path.startsWith('/\\')) return fallback;
    return path;
  } catch {
    return fallback;
  }
}

/**
 * One home gets a whole /64 of IPv6 addresses to pick from, so a limit counts the /64, not the address.
 * IPv4 comes back as it is, and so does anything that isn't an address.
 */
function ipNetwork(ip: string): string {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
  if (mapped) return mapped[1];
  if (!isIPv6(ip)) return ip;
  const [head, tail] = ip.split('%')[0].split('::');
  const groups = head ? head.split(':') : [];
  // "::" stands for as many zero groups as it takes to make eight.
  if (tail !== undefined) {
    const end = tail ? tail.split(':') : [];
    while (groups.length + end.length < 8) groups.push('0');
    groups.push(...end);
  }
  return `${groups
    .slice(0, 4)
    .map((g) => parseInt(g, 16).toString(16))
    .join(':')}::/64`;
}

/**
 * Best guess at where a request comes from, for rate limiting. On Fly.io the proxy sets Fly-Client-IP
 * itself, so it can't be faked. Elsewhere, fall back to the first X-Forwarded-For hop.
 */
export function clientIp(request: Request, fallback = 'unknown'): string {
  return ipNetwork(
    request.headers.get('fly-client-ip')?.trim() || request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || fallback,
  );
}

export async function readForm(request: Request): Promise<Record<string, string>> {
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return {};
  }
  const out: Record<string, string> = {};
  for (const [k, v] of form.entries()) {
    if (typeof v === 'string') out[k] = k.toLowerCase().includes('password') ? v : v.trim();
  }
  return out;
}

/** The JSON body as an object, or an empty one for anything else: a field that isn't there is refused like a wrong one. */
export async function readJsonObject(request: Request): Promise<Record<string, unknown>> {
  const body: unknown = await request.json().catch(() => null);
  return body && typeof body === 'object' && !Array.isArray(body) ? (body as Record<string, unknown>) : {};
}

export function jsonError(message: string, status = 400): Response {
  return Response.json({ error: message }, { status });
}

/** Mark a reply as never to be cached, e.g. one that says whose photo changed. */
export function noStore(res: Response): Response {
  res.headers.set('Cache-Control', 'no-store');
  return res;
}

/**
 * Read at most `limit` bytes of the body. Returns null when there's more than that, or when the
 * stream fails (the server's own 64 KiB request cap ends it with an error).
 */
export async function readCapped(request: Request, limit: number): Promise<Uint8Array | null> {
  if (!request.body) return new Uint8Array(0);
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > limit) {
        reader.cancel().catch(() => {});
        return null;
      }
      chunks.push(value);
    }
  } catch {
    return null;
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.byteLength;
  }
  return out;
}

/** A 429 that says when to try again: `retryAfterMs` for a countdown, Retry-After in whole seconds for everyone else. */
export function jsonTooSoon(message: string, retryAfterMs: number): Response {
  return Response.json({ error: message, retryAfterMs }, { status: 429, headers: { 'Retry-After': String(Math.ceil(retryAfterMs / 1000)) } });
}

/**
 * Whether the browser says this page load came from this site: a link, a form, or the redirect after one.
 * False for an address typed in or opened from somewhere else. Over plain http, and in older browsers, only
 * the Referer says, and it's kept for this site's own pages (Referrer-Policy in the middleware).
 */
export function cameFromHere(request: Request): boolean {
  const site = request.headers.get('sec-fetch-site');
  if (site) return site === 'same-origin';
  try {
    return new URL(request.headers.get('referer') ?? '').host === requestHost(request);
  } catch {
    return false;
  }
}
