/**
 * The only code that runs on the host. Static files cannot vary by query string, so this maps
 * the filtered Races, Policy and Frameworks addresses to the page the build saved for each, and
 * says so when it saved none. It also answers the API, MCP and A2A addresses (./connector).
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

/** One loader per isolate, so the catalog is read once and not on every request. */
let load: Load | undefined;
const loader = (env: Env, origin: string): Load => {
  load ??= async (path) => {
    const response = await env.ASSETS.fetch(new URL(`/data/v1/${path}`, origin));
    if (response.ok) return response.text();
    if (response.status === 404) return null;
    throw new Error(`${path} answered ${response.status}`);
  };
  return load;
};

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const answered = await connector(request, loader(env, url.origin));
    if (answered) return answered;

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
