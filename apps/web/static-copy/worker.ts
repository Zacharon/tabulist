/**
 * The only code that runs on the host. Static files cannot vary by query string, so this maps
 * the filtered Races, Policy and Frameworks addresses to the page the build saved for each, and
 * says so when it saved none. When the build opens them, it also answers the API, MCP and A2A
 * addresses (./connector).
 */
import { connector } from './connector/index';
import type { Load } from './connector/lookup';
import { variantKey } from './variant-key.js';

interface Env {
  ASSETS: { fetch(request: Request | URL): Promise<Response> };
}
/** The parts of Cloudflare's HTMLRewriter used here. */
declare class HTMLRewriter {
  on(
    selector: string,
    handler: { element(e: { prepend(html: string, o: { html: boolean }): void }): void },
  ): HTMLRewriter;
  transform(response: Response): Response;
}

/** Filtered address to saved page, filled in by the build (scripts/static/client-bundle.ts). */
declare const VARIANTS: Record<string, string>;
const variants = VARIANTS;
/** Whether this build answers the API, MCP and A2A addresses (src/lib/site.ts). */
declare const PUBLIC_API: boolean;

/**
 * Large files kept decoded between requests. Reading one takes most of the 10 ms of CPU the free
 * plan allows, and Cloudflare stops a Worker that passes it often. A deployment starts new
 * isolates, so a kept file cannot be out of date. Four of the largest are about 17 MB of the 128
 * allowed.
 */
const KEEP_FROM = 1_000_000;
const KEEP_FILES = 4;
const kept = new Map<string, string>();

/** One loader per isolate, so the catalog is read once and not on every request. */
let load: Load | undefined;
const loader = (env: Env, origin: string): Load => {
  load ??= async (path) => {
    const known = kept.get(path);
    if (known !== undefined) {
      // Moves it to the end: the first one is the longest unused.
      kept.delete(path);
      kept.set(path, known);
      return known;
    }
    const response = await env.ASSETS.fetch(new URL(`/data/v1/${path}`, origin));
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`${path} answered ${response.status}`);
    const text = await response.text();
    if (text.length >= KEEP_FROM) {
      kept.set(path, text);
      for (const oldest of kept.keys()) {
        if (kept.size <= KEEP_FILES) break;
        kept.delete(oldest);
      }
    }
    return text;
  };
  return load;
};

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (PUBLIC_API) {
      const answered = await connector(request, loader(env, url.origin));
      if (answered) return answered;
    }

    const key = variantKey(url);
    if (!key.includes('?') || !['GET', 'HEAD'].includes(request.method))
      return env.ASSETS.fetch(request);
    const file = Object.hasOwn(variants, key) ? variants[key] : undefined;
    if (file) return env.ASSETS.fetch(new Request(new URL(file, url), request));
    const response = await env.ASSETS.fetch(new Request(new URL(url.pathname, url), request));
    return new HTMLRewriter()
      .on('main', {
        element(main) {
          main.prepend(
            '<p role="status" class="page-frame py-3 text-sm"><strong>This filtered view is not in the static copy.</strong> The unfiltered page is shown.</p>',
            { html: true },
          );
        },
      })
      .transform(response);
  },
};
