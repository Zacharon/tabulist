/**
 * Hosted MCP server (Streamable HTTP, no sessions, plain JSON answers). Speaks the stateless
 * 2026-07-28 revision and the older ones that open with `initialize`, because most clients still
 * do. packages/mcp is the local stdio server over the database.
 */
import {
  INSTRUCTIONS,
  isObject,
  operations,
  publicError,
  type RpcRequest,
  readBody,
  reply,
  rpcError,
  rpcRequest,
  run,
  type Site,
} from './catalog';

const MODERN = '2026-07-28';
const LEGACY = ['2025-11-25', '2025-06-18', '2025-03-26'];
const VERSION_KEY = 'io.modelcontextprotocol/protocolVersion';
const SERVER_INFO = { name: 'tabulist', title: 'Tabulist', version: '1.0.0' };
const CAPABILITIES = { tools: {} };
/** Tools change only when the site is rebuilt. */
const CACHEABLE = { ttlMs: 3_600_000, cacheScope: 'public' };

const HEADER_MISMATCH = -32020;
const UNSUPPORTED_VERSION = -32022;

function decodeHeader(value: string | null): string | null {
  const encoded = value?.match(/^=\?base64\?(.*)\?=$/)?.[1];
  if (encoded === undefined) return value;
  try {
    return new TextDecoder().decode(Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0)));
  } catch {
    return null;
  }
}

/** The 2026-07-28 rules: headers repeat what the body says, and must agree with it. */
function headerProblem(request: Request, { method, params }: RpcRequest): string | null {
  const meta = isObject(params._meta) ? params._meta : {};
  const expected: [string, unknown][] = [
    ['MCP-Protocol-Version', meta[VERSION_KEY]],
    ['Mcp-Method', method],
  ];
  if (method === 'tools/call') expected.push(['Mcp-Name', params.name]);
  for (const [name, value] of expected) {
    const sent = decodeHeader(request.headers.get(name));
    if (sent === null) return `Header mismatch: ${name} is missing or malformed`;
    if (sent !== value) return `Header mismatch: ${name} does not match the request body`;
  }
  return null;
}

async function callTool(site: Site, params: Record<string, unknown>) {
  const operation = (await operations(site)).find((o) => o.tool === params.name);
  if (!operation) return null;
  try {
    const result = await run(site, operation, params.arguments ?? {});
    return { content: [{ type: 'text', text: JSON.stringify(result) }] };
  } catch (error) {
    // A tool error, not a protocol error, so the model can read it and correct its input.
    return {
      isError: true,
      content: [{ type: 'text', text: JSON.stringify(publicError(error).toBody()) }],
    };
  }
}

export async function handleMcp(request: Request, site: Site): Promise<Response> {
  if (request.method !== 'POST')
    return new Response(
      'This is an MCP endpoint. Add its address to an MCP client; see /connect.\n',
      {
        status: 405,
        headers: { allow: 'POST, OPTIONS' },
      },
    );
  const body = await readBody(request);
  if (body === undefined) return rpcError(null, -32700, 'Body must be JSON under 64 KB', 400);
  const rpc = rpcRequest(body);
  if (!rpc) return rpcError(null, -32600, 'Expected one JSON-RPC 2.0 request', 400);
  const { id, method, params } = rpc;

  const meta = isObject(params._meta) ? params._meta : {};
  const version = request.headers.get('mcp-protocol-version') ?? meta[VERSION_KEY];
  const known = [MODERN, ...LEGACY];
  // `initialize` negotiates in its body, whatever header came with it.
  if (method !== 'initialize' && version !== undefined && !known.includes(String(version)))
    return rpcError(id, UNSUPPORTED_VERSION, 'Unsupported protocol version', 400, {
      supported: known,
      requested: version,
    });
  const modern = method !== 'initialize' && (version === MODERN || meta[VERSION_KEY] !== undefined);
  if (modern) {
    const problem = headerProblem(request, rpc);
    if (problem) return rpcError(id, HEADER_MISMATCH, problem, 400);
  }
  // Notifications (`notifications/initialized`, cancellations) need no action here.
  if (id === undefined || id === null) return new Response(null, { status: 202 });

  const result = (value: Record<string, unknown>, cacheable = false) =>
    reply({
      jsonrpc: '2.0',
      id,
      result: modern
        ? { resultType: 'complete', ...value, ...(cacheable ? CACHEABLE : {}) }
        : value,
    });

  try {
    if (method === 'tools/list')
      return result(
        {
          tools: (await operations(site)).map(({ tool, title, description, input }) => ({
            name: tool,
            title,
            description,
            inputSchema: input,
            annotations: {
              title,
              readOnlyHint: true,
              destructiveHint: false,
              idempotentHint: true,
              openWorldHint: false,
            },
          })),
        },
        true,
      );
    if (method === 'tools/call') {
      const called = await callTool(site, params);
      return called ? result(called) : rpcError(id, -32602, `Unknown tool: ${params.name}`);
    }
    if (modern && method === 'server/discover')
      return result(
        {
          supportedVersions: known,
          capabilities: CAPABILITIES,
          instructions: INSTRUCTIONS,
          _meta: { 'io.modelcontextprotocol/serverInfo': SERVER_INFO },
        },
        true,
      );
    if (!modern && method === 'initialize')
      return result({
        protocolVersion: LEGACY.includes(String(params.protocolVersion))
          ? params.protocolVersion
          : LEGACY[0],
        capabilities: CAPABILITIES,
        serverInfo: SERVER_INFO,
        instructions: INSTRUCTIONS,
      });
    if (!modern && method === 'ping') return result({});
    return rpcError(id, -32601, `Method not found: ${method}`, modern ? 404 : 200);
  } catch (error) {
    return rpcError(id, -32603, publicError(error).message, 500);
  }
}
