import type { APIContext, APIRoute } from 'astro';
import { AdminError } from './admin';
import { type User, isAdmin } from './auth';
import { jsonError, noStore } from './http';

/**
 * Wraps an /api/admin endpoint: site admins only (everyone else gets the 404 an unknown address gets),
 * never cached, and an AdminError becomes `{ error, needsPassword? }`. Changes are checked again, properly,
 * in admin.ts.
 */
export const adminRoute =
  (handle: (ctx: APIContext, admin: User) => unknown): APIRoute =>
  async (ctx) => {
    const admin = ctx.locals.user;
    if (!admin || !isAdmin(admin)) return noStore(jsonError('Not found.', 404));
    try {
      const out = await handle(ctx, admin);
      return noStore(out instanceof Response ? out : Response.json(out));
    } catch (err) {
      if (!(err instanceof AdminError)) throw err;
      return noStore(Response.json({ error: err.message, ...(err.needsPassword && { needsPassword: true }) }, { status: err.status }));
    }
  };

/** The JSON body as an object, or an AdminError. */
export async function readJson(request: Request): Promise<Record<string, unknown>> {
  const body: unknown = await request.json().catch(() => null);
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new AdminError('Invalid request.');
  return body as Record<string, unknown>;
}

/** An account id from an address. Anything else is an account that doesn't exist. */
export function accountId(param: string | undefined): number {
  if (!/^[1-9]\d{0,14}$/.test(param ?? '')) throw new AdminError('That account doesn’t exist.', 404);
  return Number(param);
}
