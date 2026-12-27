/**
 * The static copy's `@/server/capabilities`: the same page components call `read`, answered in
 * the browser. Directory, committee and state payment records ship with the code and run the
 * real capability handlers; member records come from JSON the build wrote.
 */
import type { CapabilityName } from '@civic-ledger/core';
import { CapabilityError } from '../../../../packages/core/src/errors';
import { matchNames, plainText } from '../../../../packages/core/src/search/names';
import { answer, type Load, type PersonFile, sharedOf } from '../connector/lookup';
import { savedDirectory } from '../directory';
import { exploreTable } from '../explore';

// biome-ignore lint/suspicious/noExplicitAny: one dispatcher for several capability shapes.
type Any = any;

const files = new Map<string, Promise<Any>>();
function data(name: string): Promise<Any> {
  let file = files.get(name);
  if (!file) {
    file = fetch(`/_data/${name}.json`).then((res) => {
      if (!res.ok) throw new Error(`Could not load ${name}`);
      return res.json();
    });
    files.set(name, file);
    file.catch(() => files.delete(name));
  }
  return file;
}

/** The public records, which the API, MCP and A2A endpoints also answer from. */
export const record: Load = (path) => {
  let file = records.get(path);
  if (!file) {
    // Browsers keep these files for an hour. Those read together are asked for again each time:
    // after an update, an old and a new one would show rows under a wrong date, or a member's
    // votes beside the wrong roll calls.
    const cache = /^(local|votes|people\/)/.test(path) ? 'no-cache' : 'default';
    file = fetch(`/data/v1/${path}`, { cache }).then((res) => {
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`Could not load ${path}`);
      return res.text();
    });
    records.set(path, file);
    file.catch(() => records.delete(path));
  }
  return file;
};
const records = new Map<string, Promise<string | null>>();
const FROM_RECORDS: CapabilityName[] = [
  ...(['policy.areas', 'votes.list', 'votes.search', 'votes.attendance', 'money.summary'] as const),
];

/** Shared votes with everyone else. Members with no vote on file have no file. */
async function agreementOf(slug: string): Promise<PersonFile['agreement']> {
  const text = await record(`people/${slug}.json`);
  return text === null ? {} : (JSON.parse(text) as PersonFile).agreement;
}

// Loaded on first use: the directory and payment editions are megabytes each.
const local: Partial<Record<CapabilityName, () => Promise<Any>>> = {
  'committees.list': async () =>
    (await import('../../../../packages/core/src/capabilities/committees')).committeesList,
  'directory.list': async () =>
    (await import('../../../../packages/core/src/capabilities/directory')).directoryList,
  'payments.list': async () =>
    (await import('../../../../packages/core/src/capabilities/payments')).paymentsList,
};

const notFound = (message: string) => new CapabilityError('not_found', message);

async function runLocal(name: CapabilityName, input: Any): Promise<Any> {
  const saved = name === 'directory.list' && (await savedDirectory(record, input));
  if (saved) return saved;
  const capability = await local[name]?.();
  const parsed = capability.input.safeParse(input);
  if (!parsed.success) throw new CapabilityError('invalid_input', 'Invalid filters');
  return capability.handler({}, parsed.data);
}

/** Someone in office is in the small file Explore opens on; a former member, in their own record. */
async function memberCard(slug: string): Promise<Any> {
  const serving = await data('members-current');
  const row = serving.rows.find((r: Any) => r.slug === slug);
  if (row) return row;
  try {
    return ((await answer(record, 'people.get', { slug })) as Any).card;
  } catch (error) {
    if (error instanceof CapabilityError && error.code === 'not_found')
      throw notFound(`No person with slug: ${slug}`);
    throw error;
  }
}

/** People in office come from the small file Explore opens on; everyone, from the index since 1789. */
async function searchPeople({ q, scope = 'all', limit = 50, offset = 0 }: Any): Promise<Any> {
  if (scope !== 'current') return answer(record, 'people.search', { q, scope, limit, offset });
  const { rows } = await data('members-current');
  const { order, close } = matchNames(
    q,
    rows.map((r: Any) => ({ text: plainText(r.fullName), isCurrent: true })),
  );
  const items = order.slice(offset, offset + limit).map((at) => rows[at]);
  return { items, closeMatch: close, total: order.length, limit, offset };
}

async function table(input: Any): Promise<Any> {
  // The server's input rule; the in-browser table has no schema to enforce it.
  if (input.filters?.district !== undefined && !input.filters.state)
    throw new CapabilityError('invalid_input', 'district needs state', {
      issues: [{ path: 'district', message: 'district needs state' }],
    });
  // Only a table of everyone needs the list since 1789, which is 10 MB.
  const file = (input.filters?.scope ?? 'current') === 'current' ? 'members-current' : 'members';
  const { rows, scorecardColumns } = await data(file);
  return exploreTable(rows, scorecardColumns, input);
}

async function run(name: CapabilityName, input: Any): Promise<Any> {
  if (local[name]) return runLocal(name, input);
  if (FROM_RECORDS.includes(name))
    return answer(record, name, { offset: 0, ...input }).catch((error) => {
      // Files that did not match are asked for afresh, so that trying again can work.
      records.clear();
      throw error;
    });
  if (name === 'sources.status') return data('sources');
  if (name === 'states.pairs') return data('senate-pairs');
  if (name === 'people.search') return searchPeople(input);
  if (name === 'explore.facets') return data(`facets-${input.scope ?? 'current'}`);
  if (name === 'explore.table') return table(input);
  if (name === 'people.get')
    return { person: { fullName: (await memberCard(input.slug)).fullName } };
  if (name === 'people.compare') {
    const slugs: string[] = input.slugs;
    const people = await Promise.all(slugs.map(memberCard));
    const agreement = await Promise.all(slugs.map(agreementOf));
    return {
      people,
      voteAgreement: slugs.flatMap((a, i) =>
        slugs.slice(i + 1).map((b) => ({ a, b, ...sharedOf(agreement[i]?.[b]) })),
      ),
    };
  }
  throw new Error(`The static copy cannot answer ${name}`);
}

export const read = (name: CapabilityName, input: unknown): Promise<Any> => run(name, input);

export async function readOrInvalid(name: CapabilityName, input: unknown): Promise<Any> {
  try {
    return { ok: true, data: await run(name, input) };
  } catch (error) {
    if (error instanceof CapabilityError && error.code === 'invalid_input')
      return { ok: false, error };
    throw error;
  }
}
