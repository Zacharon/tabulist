/** The public address of the static copy, for the few places that need a full link. */
export const SITE_URL = (
  process.env.NEXT_PUBLIC_SITE_URL || 'https://tabulist-by-hatch.pages.dev'
).replace(/\/+$/, '');
