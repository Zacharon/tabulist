/** The public address of the static copy, for the few places that need a full link. */
export const SITE_URL = (
  process.env.NEXT_PUBLIC_SITE_URL || 'https://tabulist-by-hatch.pages.dev'
).replace(/\/+$/, '');

/**
 * Whether the static copy answers `/api/v1`, `/mcp` and `/a2a`. Off by default: each call uses
 * the daily request quota shared with every other Worker on the Cloudflare account, so opening it
 * is the owner's decision (docs/DEPLOY_CLOUDFLARE_STATIC.md).
 */
export const PUBLIC_API = process.env.NEXT_PUBLIC_TABULIST_API === '1';
