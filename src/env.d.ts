/// <reference types="astro/client" />

declare namespace App {
  interface Locals {
    user: import('./lib/server/auth').User | null;
    /** The stored id of the sign-in this request came with (a hash of the cookie, never the cookie). Never send it anywhere. */
    session: string | null;
  }
}

/** This build's id (set in astro.config.mjs). "dev" under the dev server. */
declare const __BUILD_ID__: string;
