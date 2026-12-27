/**
 * What search engines and AI assistants read before a page's text: its one address, whether to
 * list it, and where the same record is kept as data.
 */
const attribute = (text: string) => text.replaceAll('&', '&amp;').replaceAll('"', '&quot;');
const ROBOTS = /<meta\b[^>]*\bname="robots"[^>]*>/g;
const CANONICAL = /<link\b[^>]*\brel="canonical"[^>]*>/g;

export interface PageHead {
  /** The page's path without a query. A filtered page gives the unfiltered one. */
  path: string;
  site: string;
  /**
   * False for a filtered copy of another page, and for someone with only a name and dates on file:
   * about 11,000 near-empty pages would bury the ones worth finding.
   */
  listed: boolean;
  /** The same record under `/data/v1/`, when there is one. */
  record: string | null;
}

export function withHead(html: string, { path, site, listed, record }: PageHead): string {
  const tags = [
    `<link rel="canonical" href="${attribute(site + path)}"/>`,
    listed ? '' : '<meta name="robots" content="noindex, follow"/>',
    record ? `<link rel="alternate" type="application/json" href="${attribute(record)}"/>` : '',
  ].join('');
  return html
    .replace(ROBOTS, '')
    .replace(CANONICAL, '')
    .replace('</head>', () => `${tags}</head>`);
}

/** Where the saved records hold what a page shows, as a path under the site. */
export function recordOf(path: string): string | null {
  const [, section, second, third] = path.split('/');
  if (path === '/congress') return '/data/v1/congress.json';
  if (section === 'people' && second) return `/data/v1/people/${second}.json`;
  if (section === 'races' && third) return `/data/v1/races/${third}.json`;
  return null;
}

/** https://www.sitemaps.org/protocol.html. Google reads up to 50,000 addresses in one file. */
export function sitemap(site: string, paths: Iterable<string>): string {
  const all = [...paths].sort();
  if (all.length > 50_000) throw new Error('The sitemap needs splitting: over 50,000 pages.');
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${all.map((path) => `<url><loc>${attribute(site + path)}</loc></url>`).join('\n')}
</urlset>
`;
}

export function robotsTxt(site: string): string {
  // Filtered addresses repeat a listed page, and some of them use the daily request quota.
  return [
    'User-agent: *',
    'Allow: /',
    'Disallow: /*?',
    '',
    `Sitemap: ${site}/sitemap.xml`,
    '',
  ].join('\n');
}

/**
 * Lets Cloudflare Web Analytics count page views once the owner switches it on for the project
 * (DECISIONS A118). These are the two addresses its documentation names.
 */
export function allowAnalytics(policy: string): string {
  const out = policy
    .replace("script-src 'self'", "script-src 'self' https://static.cloudflareinsights.com")
    .replace("connect-src 'self'", "connect-src 'self' https://cloudflareinsights.com");
  if (out.split('cloudflareinsights.com').length !== 3)
    throw new Error('The security policy has changed; update allowAnalytics');
  return out;
}
