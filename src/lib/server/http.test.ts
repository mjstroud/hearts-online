import { afterEach, describe, expect, it } from 'vitest';
import { cameFromHere, canonicalRedirect, clientIp, previewUrl, safeNext, siteOrigin } from './http';

describe('redirects after sign-in', () => {
  it('keeps paths on this site', () => {
    expect(safeNext('/games/abc?tab=1')).toBe('/games/abc?tab=1');
    expect(safeNext('/join/ABC123')).toBe('/join/ABC123');
    expect(safeNext(null)).toBe('/games');
  });

  it('refuses anything that would leave the site', () => {
    for (const evil of [
      '//evil.example/x',
      'https://evil.example/',
      '/\\evil.example',
      '/.//evil.example/phish',
      '/a/..//evil.example/y',
      '/%2e%2e//evil.example',
      '/%2e//evil.example',
      '/./%2f/evil.example',
      ' /games',
      'javascript:alert(1)',
    ]) {
      const out = safeNext(evil);
      expect(out, evil).toMatch(/^\/(?![/\\])/);
      expect(new URL(out, 'https://shootthesun.com').host, evil).toBe('shootthesun.com');
    }
  });
});

const req = (url: string, headers: Record<string, string> = {}) => new Request(url, { headers });

describe('where a request comes from', () => {
  const from = (ip: string) => clientIp(req('http://x/', { 'fly-client-ip': ip }));

  it('counts a whole IPv6 home network as one, however it’s written', () => {
    const home = from('2001:db8:1:2:aaaa:bbbb:cccc:dddd');
    expect(home).toBe('2001:db8:1:2::/64');
    expect(from('2001:db8:1:2::1')).toBe(home);
    expect(from('2001:0DB8:0001:0002:0:0:0:9')).toBe(home);
    expect(from('2001:db8:1:3::1')).not.toBe(home);
    expect(from('2001:db8::1')).toBe('2001:db8:0:0::/64');
    expect(from('::1')).toBe('0:0:0:0::/64');
  });

  it('leaves IPv4 alone, wrapped in IPv6 or not', () => {
    expect(from('203.0.113.9')).toBe('203.0.113.9');
    expect(from('::ffff:203.0.113.9')).toBe('203.0.113.9');
    expect(clientIp(req('http://x/'))).toBe('unknown');
  });
});

describe('canonical site address', () => {
  afterEach(() => {
    delete process.env.SITE_URL;
  });

  it('does nothing without SITE_URL', () => {
    expect(canonicalRedirect(req('http://hearts-table.fly.dev/games'), new URL('http://hearts-table.fly.dev/games'))).toBeNull();
    expect(siteOrigin(req('http://x/', { host: 'hearts-table.fly.dev', 'x-forwarded-proto': 'https' }))).toBe('https://hearts-table.fly.dev');
  });

  it('sends other hosts to SITE_URL, keeping the path', () => {
    process.env.SITE_URL = 'https://shootthesun.com';
    const url = new URL('http://hearts-table.fly.dev/join/ABC123?x=1');
    const res = canonicalRedirect(req(url.href, { host: 'hearts-table.fly.dev' }), url)!;
    expect(res.status).toBe(308);
    expect(res.headers.get('location')).toBe('https://shootthesun.com/join/ABC123?x=1');
    const www = new URL('http://www.shootthesun.com/');
    expect(canonicalRedirect(req(www.href, { host: 'www.shootthesun.com' }), www)!.headers.get('location')).toBe('https://shootthesun.com/');
    expect(siteOrigin(req('http://x/', { host: 'hearts-table.fly.dev' }))).toBe('https://shootthesun.com');
  });

  it('gives link previews the page’s path on the public address, without the query', () => {
    process.env.SITE_URL = 'https://shootthesun.com';
    // A join link opened signed out lands here: the preview must not carry the code.
    const login = new URL('http://hearts-table.fly.dev/login?next=%2Fjoin%2FABC123#top');
    expect(previewUrl(req(login.href, { host: 'hearts-table.fly.dev' }), login)).toBe('https://shootthesun.com/login');
    delete process.env.SITE_URL;
    const home = new URL('http://localhost:4321/');
    expect(previewUrl(req(home.href, { host: 'localhost:4321' }), home)).toBe('http://localhost:4321/');
    // A reset link's token never goes in a preview.
    const reset = new URL('http://localhost:4321/reset/s3cret-token');
    expect(previewUrl(req(reset.href, { host: 'localhost:4321' }), reset)).toBe('http://localhost:4321/login');
  });

  it('leaves the real host, localhost and health checks alone', () => {
    process.env.SITE_URL = 'https://shootthesun.com';
    const home = new URL('http://shootthesun.com/games');
    expect(canonicalRedirect(req(home.href, { host: 'shootthesun.com' }), home)).toBeNull();
    const local = new URL('http://localhost:4321/games');
    expect(canonicalRedirect(req(local.href, { host: 'localhost:4321' }), local)).toBeNull();
    const health = new URL('http://172.19.0.2:8080/healthz');
    expect(canonicalRedirect(req(health.href, { host: '172.19.0.2:8080' }), health)).toBeNull();
  });
});

describe('whether a page load came from this site', () => {
  const load = (headers: Record<string, string>) => cameFromHere(req('http://laptop.lan:4321/admin?done=disable', { host: 'laptop.lan:4321', ...headers }));

  it('takes the browser’s word for it', () => {
    expect(load({ 'sec-fetch-site': 'same-origin' })).toBe(true);
    for (const site of ['same-site', 'cross-site', 'none', 'nonsense']) {
      expect(load({ 'sec-fetch-site': site, referer: 'http://laptop.lan:4321/admin' }), site).toBe(false);
    }
  });

  it('goes by the Referer when the browser doesn’t say, as over plain http', () => {
    expect(load({ referer: 'http://laptop.lan:4321/admin' })).toBe(true);
    for (const referer of ['http://laptop.lan/admin', 'https://evil.example/', 'http://laptop.lan:4321.evil.example/', 'http://laptop.lan:4321@evil.example/', 'nonsense', '']) {
      expect(load({ referer }), referer).toBe(false);
    }
    expect(load({})).toBe(false);
  });
});

describe('client IP', () => {
  it('prefers the header Fly sets over a client-supplied X-Forwarded-For', () => {
    expect(clientIp(req('http://x/', { 'fly-client-ip': '203.0.113.9', 'x-forwarded-for': '1.2.3.4, 203.0.113.9' }))).toBe('203.0.113.9');
    expect(clientIp(req('http://x/', { 'x-forwarded-for': '1.2.3.4, 10.0.0.1' }))).toBe('1.2.3.4');
    expect(clientIp(req('http://x/'), 'fallback')).toBe('fallback');
  });
});
