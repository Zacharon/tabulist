/**
 * Checks a served static copy against the one just built in `apps/web/dist`.
 *
 *   pnpm exec tsx scripts/static/check.ts http://127.0.0.1:8788
 *   pnpm exec tsx scripts/static/check.ts https://tabulist-by-hatch.pages.dev
 *
 * The daily refresh runs it twice: on the copy before the upload, and on the live site after it.
 * A site that still serves yesterday's copy fails, because its load date is not this build's.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { root } from '../site/bundle';

const site = process.argv[2]?.replace(/\/$/, '');
if (!site || !/^https?:\/\//.test(site))
  throw new Error('Usage: tsx scripts/static/check.ts <http(s) address of the copy>');
const dist = join(root, 'apps/web/dist');
const apiOpen = process.env.NEXT_PUBLIC_TABULIST_API === '1';
/** Cloudflare can take a moment to serve a new upload everywhere. */
const TRIES = 6;
const WAIT_MS = 10_000;

const LOADED = /Records loaded \d{4}-\d{2}-\d{2} \(UTC\)/;
const loaded = LOADED.exec(readFileSync(join(dist, 'index.html'), 'utf8'))?.[0];
if (!loaded) throw new Error('The built home page has no load date.');

type Check = {
  path: string;
  what: string;
  init?: RequestInit;
  ok: (res: Response, body: string) => boolean;
};
const [chunk] = readdirSync(join(dist, '_static/chunks'));
const has = (text: string) => (res: Response, body: string) => res.ok && body.includes(text);
const checks: Check[] = [
  { path: '/', what: `says "${loaded}"`, ok: has(loaded) },
  { path: '/', what: 'has the address box', ok: has('data-finder') },
  { path: '/state/wi', what: 'counts how the two senators voted', ok: has('Tammy Baldwin') },
  {
    path: '/people/tammy-baldwin-b001230',
    what: 'loads the scripts for its Share and Compare buttons',
    ok: (res, body) =>
      res.ok && ['page.js', 'profile.js'].every((file) => body.includes(`/_static/${file}`)),
  },
  {
    path: `/_static/chunks/${chunk}`,
    what: 'is kept by browsers for a year',
    ok: (res) =>
      res.ok && res.headers.get('cache-control') === 'public, max-age=31536000, immutable',
  },
  {
    path: '/_static/client.js',
    what: 'is checked for a new version on every visit',
    ok: (res) =>
      res.ok && res.headers.get('cache-control') === 'public, max-age=0, must-revalidate',
  },
  {
    path: '/address-lookup',
    what: 'may ask the Census geocoder, and nobody else',
    ok: (res) =>
      res.ok &&
      /script-src [^;]*https:\/\/geocoding\.geo\.census\.gov/.test(
        res.headers.get('content-security-policy') ?? '',
      ),
  },
  {
    path: '/zip-districts-by-prefix.txt',
    what: 'is the ZIP code file',
    ok: (res, body) => res.ok && body.length > 100_000 && !body.includes('<html'),
  },
  { path: '/member-names.txt', what: 'names Tammy Baldwin', ok: has('\tTammy Baldwin\twi\n') },
  { path: '/congress', what: 'has the interactive roll calls', ok: has('/_static/client.js') },
  { path: '/data/v1/congress.json', what: 'has recorded positions', ok: has('"positions":') },
  { path: '/search', what: 'has its script', ok: has('/_static/client.js') },
  { path: '/data/v1/measures.txt', what: 'has bills to search', ok: has('"rollcalls":') },
  { path: '/races', what: `says "${loaded}"`, ok: has(loaded) },
  { path: '/people/tammy-baldwin-b001230', what: 'gives an office phone', ok: has('href="tel:') },
  {
    path: '/people/tammy-baldwin-b001230',
    what: 'may be listed by search engines',
    ok: (res, body) =>
      res.ok && !body.includes('noindex') && !res.headers.get('x-robots-tag')?.includes('noindex'),
  },
  { path: '/sitemap.xml', what: 'lists members', ok: has('/people/tammy-baldwin-b001230</loc>') },
  { path: '/sitemap.xml', what: 'lists the Senate comparison', ok: has('/senate/</loc>') },
  { path: '/senate/', what: 'compares New York', ok: has('"ny":{"name":"New York"') },
  {
    path: '/senate/Tabulist-New-York.xlsx',
    what: 'is the workbook',
    ok: (res, body) => res.ok && body.startsWith('PK'),
  },
  { path: '/data', what: 'offers the spreadsheet', ok: has('/data/v1/members.csv') },
  { path: '/data/v1/members.csv', what: 'has Tammy Baldwin', ok: has('Tammy Baldwin,senate,WI') },
  { path: '/llms.txt', what: 'leads to the files', ok: has('/data/v1/members.json') },
  ...(apiOpen
    ? [
        {
          path: '/api/v1/people.search?q=smith&limit=1',
          what: 'answers a search',
          ok: has('"items"'),
        },
        {
          path: '/mcp',
          what: 'lists its tools',
          init: {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              accept: 'application/json, text/event-stream',
            },
            body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
          },
          ok: has('"tools"'),
        },
      ]
    : [
        {
          path: '/mcp',
          what: 'is closed',
          ok: (res: Response) => res.status === 404,
        },
      ]),
];

async function run(check: Check): Promise<string | null> {
  let last = '';
  for (let attempt = 1; attempt <= TRIES; attempt += 1) {
    try {
      const res = await fetch(site + check.path, {
        ...check.init,
        cache: 'no-store',
        signal: AbortSignal.timeout(30_000),
      });
      if (check.ok(res, await res.text())) return null;
      last = `status ${res.status}`;
    } catch (error) {
      last = error instanceof Error ? error.message : String(error);
    }
    if (attempt < TRIES) await new Promise((done) => setTimeout(done, WAIT_MS));
  }
  return last;
}

const results = await Promise.all(checks.map(async (c) => ({ ...c, problem: await run(c) })));
for (const r of results)
  console.log(
    `${r.problem ? 'FAIL' : 'ok  '} ${r.path} ${r.what}${r.problem ? `: ${r.problem}` : ''}`,
  );
process.exit(results.some((r) => r.problem) ? 1 : 0);
