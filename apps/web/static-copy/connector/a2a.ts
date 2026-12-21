/**
 * A2A 1.0 agent (JSON-RPC binding). There is no language model behind it: a data part names a
 * skill and its input, and a text part is matched against member names. Every answer is an
 * immediate message, so there are no tasks to track.
 */
import {
  isObject,
  type Operation,
  operations,
  publicError,
  readBody,
  reply,
  rpcError,
  rpcRequest,
  run,
  type Site,
} from './catalog';
import { normalize } from './lookup';

const VERSION = '1.0';

const specificError = (id: unknown, code: number, reason: string, message: string) =>
  rpcError(id as string, code, message, 200, [
    { '@type': 'type.googleapis.com/google.rpc.ErrorInfo', reason, domain: 'a2a-protocol.org' },
  ]);

export function agentCard(all: Operation[], origin: string) {
  return {
    name: 'Tabulist',
    description:
      'Looks up public records on U.S. officeholders: campaign money, votes, third-party scores, races, and state and local officials. Read-only and free, with no account.',
    supportedInterfaces: [
      { url: `${origin}/a2a`, protocolBinding: 'JSONRPC', protocolVersion: VERSION },
    ],
    version: '1.0.0',
    documentationUrl: `${origin}/connect`,
    capabilities: { streaming: false, pushNotifications: false, extendedAgentCard: false },
    defaultInputModes: ['application/json', 'text/plain'],
    defaultOutputModes: ['application/json', 'text/plain'],
    skills: all.map(({ tool, title, description, name }) => ({
      id: tool,
      name: title,
      description: `${description} Send a data part: {"skill":"${tool}","input":{...}}. Input schema: ${origin}/api/v1/openapi.json.`,
      tags: name.split('.'),
      ...(EXAMPLES[tool]
        ? { examples: [JSON.stringify({ skill: tool, input: EXAMPLES[tool] })] }
        : {}),
    })),
  };
}

const EXAMPLES: Record<string, object> = {
  people_search: { q: 'sanders', scope: 'current' },
  people_glance: { slug: 'bernard-sanders-s000033' },
  races_get: { seat: 'ga-senate' },
  directory_list: { state: 'WA', kind: 'Officeholder', q: 'seattle' },
};

/** Members whose first and last names both appear in the text, else a plain name search. */
async function fromText(site: Site, all: Operation[], text: string) {
  const search = all.find((o) => o.tool === 'people_search');
  if (!search) throw new Error('people_search is not in the catalog');
  const words = new Set(normalize(text).match(/[\p{L}'-]+/gu) ?? []);
  const index = (await site.load('people-index.txt')) ?? '';
  const found: unknown[] = [];
  for (const line of index.split('\n')) {
    // Former members only match an exact search, or common names would drown the answer.
    if (line[0] !== '1') break;
    const [, name = '', , , , body = ''] = line.split('\t', 6);
    const parts = normalize(name).split(' ');
    const last = parts.findLast((p) => !/^(jr|sr|i{1,3}|iv|v)\.?,?$/.test(p))?.replace(',', '');
    if (last && words.has(last) && words.has(parts[0] ?? '')) found.push(JSON.parse(body));
  }
  if (found.length > 0) return { items: found };
  return run(site, search, { q: text.trim().slice(0, 100) || 'a', limit: 10 });
}

export async function handleA2a(request: Request, site: Site): Promise<Response> {
  if (request.method !== 'POST')
    return new Response('This is an A2A endpoint. Its card is /.well-known/agent-card.json.\n', {
      status: 405,
      headers: { allow: 'POST, OPTIONS' },
    });
  const body = await readBody(request);
  if (body === undefined) return rpcError(null, -32700, 'Body must be JSON under 64 KB');
  const rpc = rpcRequest(body);
  if (!rpc) return rpcError(null, -32600, 'Expected one JSON-RPC 2.0 request');
  const { id, method, params } = rpc;

  const version =
    request.headers.get('a2a-version') ?? new URL(request.url).searchParams.get('A2A-Version');
  if (version !== VERSION)
    return specificError(
      id,
      -32009,
      'VERSION_NOT_SUPPORTED',
      `This agent speaks A2A ${VERSION}. Send the header A2A-Version: ${VERSION}.`,
    );
  if (['GetTask', 'CancelTask', 'SubscribeToTask'].includes(method))
    return specificError(
      id,
      -32001,
      'TASK_NOT_FOUND',
      'Task not found. Answers are immediate, so this agent keeps no tasks.',
    );
  if (method === 'ListTasks')
    return reply({
      jsonrpc: '2.0',
      id,
      result: { tasks: [], nextPageToken: '', pageSize: 0, totalSize: 0 },
    });
  if (method === 'SendStreamingMessage')
    return specificError(id, -32004, 'UNSUPPORTED_OPERATION', 'Streaming is not supported');
  if (method === 'GetExtendedAgentCard')
    return specificError(
      id,
      -32007,
      'EXTENDED_AGENT_CARD_NOT_CONFIGURED',
      'There is no extended agent card',
    );
  if (method.includes('PushNotification'))
    return specificError(
      id,
      -32003,
      'PUSH_NOTIFICATION_NOT_SUPPORTED',
      'Push notifications are not supported',
    );
  if (method !== 'SendMessage') return rpcError(id, -32601, `Method not found: ${method}`);

  const message = isObject(params.message) ? params.message : {};
  const parts = (Array.isArray(message.parts) ? message.parts : []).filter(isObject);
  if (parts.length === 0) return rpcError(id, -32602, 'message.parts needs at least one part');
  const asked = parts.find((p) => isObject(p.data))?.data as Record<string, unknown> | undefined;
  const text = parts.find((p) => typeof p.text === 'string')?.text as string | undefined;
  if (!asked && text === undefined)
    return specificError(
      id,
      -32005,
      'CONTENT_TYPE_NOT_SUPPORTED',
      'Send a data part naming a skill, or a text part with a name',
    );

  try {
    const all = await operations(site);
    let data: unknown;
    if (asked) {
      const operation = all.find((o) => o.tool === asked.skill || o.name === asked.skill);
      if (!operation)
        return rpcError(
          id,
          -32602,
          `data.skill must be one of: ${all.map((o) => o.tool).join(', ')}`,
        );
      data = await run(site, operation, asked.input ?? {});
    } else data = await fromText(site, all, text ?? '');
    return reply({
      jsonrpc: '2.0',
      id,
      result: {
        message: {
          messageId: crypto.randomUUID(),
          ...(typeof message.contextId === 'string' ? { contextId: message.contextId } : {}),
          role: 'ROLE_AGENT',
          parts: [{ data, mediaType: 'application/json' }],
        },
      },
    });
  } catch (error) {
    const known = publicError(error);
    const code = known.code === 'internal' ? -32603 : -32602;
    return rpcError(id, code, known.message, 200, [
      {
        '@type': 'type.googleapis.com/google.rpc.BadRequest',
        fieldViolations: (known.issues ?? []).map((i) => ({
          field: i.path,
          description: i.message,
        })),
      },
    ]);
  }
}
