/** The routes that need code: `/api/v1/<name>`, `/mcp` and `/a2a`. */
import { CapabilityError, HTTP_STATUS_BY_ERROR } from '../../../../packages/core/src/errors';
import { coerceQuery } from '../../src/server/api/query';
import { handleA2a } from './a2a';
import { operations, publicError, reply, run, type Site } from './catalog';
import type { Load } from './lookup';
import { handleMcp } from './mcp';

const PREFLIGHT = {
  'access-control-allow-methods': 'GET, HEAD, POST, OPTIONS',
  'access-control-allow-headers':
    'content-type, accept, authorization, mcp-protocol-version, mcp-method, mcp-name, mcp-session-id, last-event-id, a2a-version, a2a-extensions',
  'access-control-max-age': '86400',
};

async function handleApi(request: Request, site: Site, name: string): Promise<Response> {
  try {
    if (!['GET', 'HEAD'].includes(request.method))
      return reply(
        new CapabilityError('invalid_input', 'Use GET with query parameters').toBody(),
        405,
        { allow: 'GET, HEAD, OPTIONS' },
      );
    const operation = (await operations(site)).find((o) => o.name === name);
    if (!operation)
      throw new CapabilityError(
        'not_found',
        `Unknown operation "${name}". See /api/v1/openapi.json.`,
      );
    const input = coerceQuery(operation.input, new URL(request.url).searchParams);
    // The records change only when the site is rebuilt, daily at most.
    return reply(await run(site, operation, input), 200, {
      'cache-control': 'public, max-age=3600',
    });
  } catch (error) {
    const known = publicError(error);
    return reply(known.toBody(), HTTP_STATUS_BY_ERROR[known.code], {
      'cache-control': 'no-store',
    });
  }
}

/** Null when the address is not one of these routes. */
export async function connector(request: Request, load: Load): Promise<Response | null> {
  const { pathname, origin } = new URL(request.url);
  const api = pathname.match(/^\/api\/v1(?:\/([^/]*))?\/?$/);
  if (!api && pathname !== '/mcp' && pathname !== '/a2a') return null;
  const site = { load, origin };
  let response: Response;
  if (request.method === 'OPTIONS')
    response = new Response(null, { status: 204, headers: PREFLIGHT });
  else if (api) response = await handleApi(request, site, api[1] ?? '');
  else if (pathname === '/mcp') response = await handleMcp(request, site);
  else response = await handleA2a(request, site);
  // Public records and no credentials: any page or agent may call this.
  response.headers.set('access-control-allow-origin', '*');
  response.headers.set('x-content-type-options', 'nosniff');
  response.headers.set('x-robots-tag', 'noindex');
  return response;
}
