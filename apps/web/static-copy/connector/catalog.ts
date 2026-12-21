/** The operations this site offers, written by the build to `catalog.json` and read per request. */
import { z } from 'zod';
import { CapabilityError, invalidInput } from '../../../../packages/core/src/errors';
import { answer, type Load } from './lookup';

export interface Operation {
  /** Capability name, as in `/api/v1/<name>`. */
  name: string;
  /** The same operation as an MCP tool or A2A skill. */
  tool: string;
  title: string;
  description: string;
  input: z.core.JSONSchema.JSONSchema;
}

export interface Site {
  load: Load;
  origin: string;
}

/** Holds the finished list, never a pending read: a request must not wait on another's I/O. */
const cache = new WeakMap<Load, Operation[]>();

export async function operations({ load }: Site): Promise<Operation[]> {
  const known = cache.get(load);
  if (known) return known;
  const text = await load('catalog.json');
  if (text === null) throw new Error('Missing catalog.json');
  const found: Operation[] = JSON.parse(text);
  cache.set(load, found);
  return found;
}

const validators = new WeakMap<Operation, z.ZodType>();

/** Validates against the published schema, then answers. */
export async function run(site: Site, operation: Operation, input: unknown): Promise<unknown> {
  let validator = validators.get(operation);
  if (!validator) {
    validator = z.fromJSONSchema(operation.input as z.core.JSONSchema.JSONSchema);
    validators.set(operation, validator);
  }
  // JSON Schema cannot say that text is trimmed, which the capabilities do before their limits.
  const trimmed = isObject(input)
    ? Object.fromEntries(
        Object.entries(input).map(([k, v]) => [k, typeof v === 'string' ? v.trim() : v]),
      )
    : input;
  const parsed = validator.safeParse(trimmed);
  if (!parsed.success) throw invalidInput(parsed.error);
  return answer(site.load, operation.name, parsed.data);
}

/** Logs what is not the caller's fault; the response never carries the cause. */
export function publicError(error: unknown): CapabilityError {
  if (error instanceof CapabilityError) return error;
  console.error(error);
  return new CapabilityError('internal', 'Internal error');
}

export const INSTRUCTIONS = [
  'Tabulist: public records on U.S. officeholders (campaign money, votes, third-party scores, races, state and local officials). Read-only, free, no account.',
  'Start with people_search to get a slug, then people_glance for a short answer or money_summary, votes_list and scores_list for detail.',
  'Money fields ending in Cents are integer US cents. directory_list and committees_list amounts are dollars. Shares and rates are fractions from 0 to 1. null means no data on file, never zero.',
  'Records are a dated snapshot, not live. sources_status says when each source was last loaded; state the date when it matters.',
  'Scores belong to the named publisher. Name the publisher when you quote one, and do not rank members by ideology unless the person asks.',
  'Links that start with / are on this site. A member page is /people/<slug>, a race is /races/<cycle>/<seat key>. Cite the page you used.',
].join('\n');

export const MAX_BODY_BYTES = 64 * 1024;

export async function readBody(request: Request): Promise<unknown> {
  if (Number(request.headers.get('content-length') ?? 0) > MAX_BODY_BYTES) return undefined;
  const text = await request.text();
  if (text.length > MAX_BODY_BYTES) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

export interface RpcRequest {
  id?: string | number | null;
  method: string;
  params: Record<string, unknown>;
}

export const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export function rpcRequest(body: unknown): RpcRequest | null {
  if (!isObject(body) || body.jsonrpc !== '2.0' || typeof body.method !== 'string') return null;
  const { id, method, params = {} } = body;
  if (id !== undefined && id !== null && typeof id !== 'string' && typeof id !== 'number')
    return null;
  return isObject(params) ? { id, method, params } : null;
}

export const reply = (body: unknown, status = 200, headers: HeadersInit = {}) =>
  Response.json(body, { status, headers });

export const rpcError = (
  id: RpcRequest['id'],
  code: number,
  message: string,
  status = 200,
  data?: unknown,
) =>
  reply(
    { jsonrpc: '2.0', id: id ?? null, error: { code, message, ...(data ? { data } : {}) } },
    status,
  );
