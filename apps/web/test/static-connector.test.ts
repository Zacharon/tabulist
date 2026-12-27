import { isDeepStrictEqual } from 'node:util';
import { type CapabilityName, dispatch, readCongressFile } from '@civic-ledger/core';
import { billPolicyArea, policyArea, rollcall, rollcallBill } from '@civic-ledger/db';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { and, eq } from 'drizzle-orm';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { writeConnectorData } from '../../../scripts/static/connector-data';
import { agentCard } from '../static-copy/connector/a2a';
import type { Operation } from '../static-copy/connector/catalog';
import { connector } from '../static-copy/connector/index';
import { answer } from '../static-copy/connector/lookup';
import { savedDirectory } from '../static-copy/directory';
import { read, record } from '../static-copy/shims/capabilities';
import { plain, seededStack, toQuery } from './stack';

const ORIGIN = 'https://tabulist.test';
const stack = seededStack();
const files = new Map<string, string>();
const load = async (path: string) => files.get(`data/v1/${path}`) ?? null;
let offered: Operation[] = [];
let everyone: string[] = [];
let current: string[] = [];

const call = async (request: Request) => {
  const response = await connector(request, load);
  if (!response) throw new Error(`Not a connector route: ${request.url}`);
  return response;
};
const get = (name: string, input: Record<string, unknown> = {}) =>
  call(new Request(`${ORIGIN}/api/v1/${name}?${toQuery(input)}`));

beforeAll(async () => {
  const { ctx } = stack();
  const { items } = await dispatch('votes.list', { chamber: 'senate', limit: 1 }, ctx);
  const nominee = items[0]?.rollcall;
  if (!nominee) throw new Error('The seed has a Senate vote');
  await ctx.db
    .update(rollcall)
    .set({ question: 'On the Nomination', description: 'Ann Example, of Ohio, to be Judge' })
    .where(and(eq(rollcall.chamber, 'senate'), eq(rollcall.number, nominee.number)));
  // The seed links one bill to each roll call and has votes in every area. Add the other cases.
  const [link] = await ctx.db
    .select()
    .from(rollcallBill)
    .innerJoin(billPolicyArea, eq(billPolicyArea.billId, rollcallBill.billId))
    .limit(1);
  if (!link) throw new Error('The seed has a vote on a bill with a policy area');
  const inAreas = await ctx.db.select().from(billPolicyArea);
  const other = inAreas.find((b) => b.policyAreaId !== link.bill_policy_area.policyAreaId);
  if (!other) throw new Error('The seed has bills in two policy areas');
  const { id: _id, ...linked } = link.rollcall_bill;
  await ctx.db
    .insert(rollcallBill)
    .values({ ...linked, billId: other.billId, isFinalPassage: false, sourceKey: 'second-bill' });
  await ctx.db.insert(policyArea).values({ id: 'no-votes', name: 'No votes' });
  const page = await dispatch(
    'explore.table',
    { filters: { scope: 'all' }, sort: [{ column: 'sortName' }], limit: 100 },
    ctx,
  );
  everyone = page.rows.map((r) => r.slug);
  current = page.rows.filter((r) => r.isCurrent).map((r) => r.slug);
  offered = await writeConnectorData({
    ctx,
    rows: page.rows,
    scorecardColumns: page.scorecardColumns,
    write: (path, body) => files.set(path, body),
  });
}, 120_000);

it('serves the same atomic vote and member file as the database-backed site', async () => {
  const { ctx } = stack();
  const data = await readCongressFile(ctx);
  expect(JSON.parse(files.get('data/v1/congress.json') ?? 'null')).toEqual(data);
  expect(data.members.length).toBeGreaterThan(0);
  for (const member of data.members) {
    const file = JSON.parse((await load('people/' + member.slug + '.json')) ?? 'null');
    expect(member.positions).toEqual(file.positions);
    expect(member.positions.length).toBe(data.votes.length);
  }
});
describe('static copy: the spreadsheet of members', () => {
  it('has one row for each member in office, with the figures their page shows', async () => {
    const [header = '', ...lines] = (files.get('data/v1/members.csv') ?? '').trim().split('\r\n');
    expect(lines).toHaveLength(current.length);
    const columns = header.split(',');
    const slug = current[0] as string;
    const line = lines.find((l) => l.endsWith(`/people/${slug}`))?.split(',') ?? [];
    const cell = (name: string) => line[columns.indexOf(name)];
    const { card, contact } = await dispatch('people.get', { slug }, stack().ctx);
    expect(cell('phone')).toBe(contact?.phone);
    expect(cell('votes_missed')).toBe(String(card.votesMissed ?? ''));
    expect(cell('raised_usd')).toBe(
      card.totalReceiptsCents === null ? '' : (card.totalReceiptsCents / 100).toFixed(2),
    );
  });
});

describe('static connector: the API answers like the database', () => {
  // Page sizes default lower than the live API's on purpose, so calls that page state a limit.
  // biome-ignore lint/suspicious/noExplicitAny: one helper for every capability's shape.
  const same = async (name: CapabilityName, input: Record<string, unknown>): Promise<any> => {
    const response = await get(name, input);
    const body = await response.json();
    const label = `${name} ${JSON.stringify(input)}`;
    expect(response.status, `${label} ${JSON.stringify(body)}`).toBe(200);
    expect(body, label).toEqual(plain(await dispatch(name, input, stack().ctx)));
    return body;
  };

  it('for one member at a time', async () => {
    for (const slug of everyone) await same('people.get', { slug });
    const names = [
      'people.glance',
      'money.summary',
      'votes.attendance',
      'scores.list',
      'promises.list',
    ] as const;
    for (const slug of current) for (const name of names) await same(name, { slug });
  });

  it('for every cycle and promise status on file', async () => {
    for (const slug of current) {
      const money = await dispatch('money.summary', { slug }, stack().ctx);
      for (const cycle of money.availableCycles) await same('money.summary', { slug, cycle });
      for (const status of ['kept', 'broken']) await same('promises.list', { slug, status });
    }
  });

  it('for people searches', async () => {
    for (const input of [
      { limit: 100 },
      { q: 'A', limit: 5, offset: 2 },
      { scope: 'current', chamber: 'senate', limit: 50 },
      { party: 'Republican', limit: 50 },
      { q: 'no such person', limit: 10 },
      { q: '  A ', limit: 5 },
      { q: everyone[0]?.split('-')[0], limit: 10 },
      { q: 'ashvael', limit: 10 },
      { q: 'ashvael', scope: 'current', chamber: 'senate', limit: 10 },
    ])
      await same('people.search', input);
    expect((await same('people.search', { q: 'ashvael', limit: 10 })).closeMatch).toBe(true);
  });

  it('for votes by member, topic, chamber and page', async () => {
    const areas = await same('policy.areas', {});
    for (const { id } of areas.items) await same('votes.list', { policyArea: id, limit: 100 });
    for (const chamber of ['house', 'senate']) await same('votes.list', { chamber, limit: 100 });
    await same('votes.list', { limit: 3, offset: 2 });
    let recorded = 0;
    for (const slug of current)
      recorded += (await same('votes.list', { slug, limit: 100 })).items.length;
    expect(recorded).toBeGreaterThan(0);
  });

  it('for a vote on bills in two topics, and a topic with no votes', async () => {
    const { ctx } = stack();
    const { rollcalls, areas, nominations } = JSON.parse(
      files.get('data/v1/votes-index.json') ?? '',
    );
    const all = (await dispatch('votes.list', { limit: 100 }, ctx)).items;
    expect(rollcalls).toHaveLength(all.length);
    const lines = async (input: { policyArea?: string; nominations?: 'only' }) => {
      const { items } = await dispatch('votes.list', { ...input, limit: 100 }, ctx);
      return items.map((i) => all.findIndex((a) => isDeepStrictEqual(a.rollcall, i.rollcall)));
    };
    const policy = await dispatch('policy.areas', {}, ctx);
    expect(Object.keys(areas)).toEqual(policy.items.map((a) => a.id));
    for (const { id } of policy.items)
      expect(areas[id], id).toEqual(await lines({ policyArea: id }));
    expect(nominations).toEqual(await lines({ nominations: 'only' }));
    expect(areas['no-votes']).toEqual([]);
    const listed = Object.values<number[]>(areas).flat();
    expect(listed.length - new Set(listed).size, 'listed in two topics').toBe(1);
  });

  it('for votes on nominees, apart from the rest', async () => {
    const all = await same('votes.list', { limit: 100 });
    const only = await same('votes.list', { nominations: 'only', limit: 100 });
    const others = await same('votes.list', { nominations: 'exclude', limit: 100 });
    expect(only.total).toBeGreaterThan(0);
    expect(only.total + others.total).toBe(all.total);
    for (const slug of current) await same('votes.list', { slug, nominations: 'only', limit: 1 });
  });

  it('for bills by title and number', async () => {
    const [{ title, bill }] = (await same('votes.search', { limit: 100 })).items;
    for (const q of [title.slice(0, 100), `${bill.billType} ${bill.number}`, 'act', 'zebra', '?'])
      await same('votes.search', { q, congress: 119, limit: 5 });
  });

  it('for comparisons, including former members', async () => {
    for (const [i, a] of current.entries())
      for (const b of current.slice(i + 1)) await same('people.compare', { slugs: [a, b] });
    await same('people.compare', { slugs: current.slice(0, 4) });
    const former = everyone.find((slug) => !current.includes(slug));
    if (former) await same('people.compare', { slugs: [former, current[0]] });
  });

  it('for races by seat, state, chamber and member', async () => {
    const all = await same('races.list', {});
    for (const { seat } of all.items) {
      await same('races.get', { seat: seat.key });
      await same('races.get', { seat: seat.key, sort: 'receipts' });
      await same('races.list', { state: seat.state, chamber: seat.chamber });
    }
    for (const slug of current) await same('races.list', { person: slug });
  });

  it('for the member table and the reference lists', async () => {
    await same('explore.table', { limit: 5, sort: [{ column: 'pacShare', direction: 'desc' }] });
    await same('chamber.composition', {});
    await same('explainers.list', {});
    await same('explainers.list', { id: 'pac' });
    expect((await get('sources.status')).status).toBe(200);
  });

  it('for committees', async () => {
    for (const input of [
      {},
      { q: 'actblue' },
      { q: 'c00401224' },
      { state: 'WA', offset: 25 },
      { sort: 'receipts' },
      { sort: 'cash', state: 'TX', q: 'texas' },
    ])
      await same('committees.list', input);
  });

  it('for state and local records', async () => {
    for (const input of [
      { state: 'WA', kind: 'Officeholder', q: 'seattle council' },
      { state: 'WA', kind: 'Candidate', sort: 'received' },
      { state: 'WA', kind: 'Candidate', level: 'City', year: '2025', offset: 25 },
      { state: 'MN', kind: 'Officeholder', place: 'minneapolis' },
      { state: 'UT', kind: 'Election', q: 'senate' },
      { state: 'PA', kind: 'Officeholder', district: '8' },
      { state: 'WA', kind: 'Officeholder', district: '', place: ' Seattle ' },
      { state: 'WA', kind: 'Officeholder', q: 's se sea seattle council' },
    ]) {
      const label = JSON.stringify(input);
      const body = await (await get('directory.list', input)).json();
      // biome-ignore lint/suspicious/noExplicitAny: input is looser than the capability's type.
      const live: any = plain(await dispatch('directory.list', input, stack().ctx));
      const view = (r: typeof live) => ({
        total: r.total,
        next: r.next,
        items: r.items.map(({ photo: _photo, ...item }: Record<string, unknown>) => item),
      });
      expect(view(body), label).toEqual(view(live));
      expect(body.total, label).toBeGreaterThan(0);
    }
  });

  it('refuses bad input with a reason, and never a server error', async () => {
    const cases: [string, Record<string, unknown>, number][] = [
      ['people.get', { slug: 'nobody-here-x000000' }, 404],
      ['people.get', { slug: '../catalog' }, 400],
      ['people.get', {}, 400],
      ['people.glance', { slug: 'a', extra: 1 }, 400],
      ['people.compare', { slugs: [current[0]] }, 400],
      ['people.compare', { slugs: [current[0], current[0]] }, 400],
      ['races.get', { seat: 'zz-99' }, 404],
      ['races.list', { person: 'nobody-here-x000000' }, 404],
      ['people.search', { q: '   ' }, 400],
      ['votes.list', { policyArea: 'constructor' }, 404],
      ['explore.table', { filters: { district: 1 } }, 400],
      ['explore.table', { sort: [{ column: 'scorecard:nope' }] }, 400],
      ['directory.list', {}, 400],
      ['directory.list', { state: 'ZZ' }, 200],
      ['curated.validate', {}, 404],
      ['constructor', {}, 404],
    ];
    for (const [name, input, status] of cases) {
      const response = await get(name, input);
      const text = await response.text();
      expect(response.status, `${name} ${JSON.stringify(input)} ${text}`).toBe(status);
    }
    const posted = await call(new Request(`${ORIGIN}/api/v1/people.get`, { method: 'POST' }));
    expect(posted.status).toBe(405);
  });

  it('leaves other addresses to the site', async () => {
    expect(await connector(new Request(`${ORIGIN}/people/x`), load)).toBeNull();
    expect(await connector(new Request(`${ORIGIN}/mcp-guide`), load)).toBeNull();
  });
});

describe('static copy: the directory from saved files', () => {
  const engine = async (input: Record<string, unknown>) => {
    // biome-ignore lint/suspicious/noExplicitAny: input is looser than the capability's type.
    const live: any = plain(await dispatch('directory.list', input as any, stack().ctx));
    // The site's photo shim answers null for everyone.
    return { ...live, items: live.items.map((item: object) => ({ ...item, photo: null })) };
  };
  const [WA, everywhere] = [{ state: 'WA', kind: 'Candidate' }, { kind: 'Officeholder' }];

  it('answers like the capability', async () => {
    for (const input of [
      {},
      { offset: 0 },
      { state: 'CA', kind: 'Officeholder' },
      { state: 'CA', kind: 'Officeholder', offset: 25 },
      { state: 'CO', kind: 'Officeholder', level: 'City' },
      { state: 'CO', kind: 'Officeholder', level: 'County' },
      { state: 'CO', kind: 'Officeholder', level: 'City and county' },
      { state: 'UT', kind: 'Officeholder', place: 'Midvale' },
      { state: 'NY', kind: 'Officeholder', q: ' Fárias  CITY ' },
      { state: 'NY', kind: 'Officeholder', place: 'new york city', district: '18' },
      { state: 'NJ', kind: 'Election', year: '2025' },
      { state: 'NJ', kind: 'Election', year: '2026' },
      { state: 'CA', kind: 'Candidate' },
      { state: 'CA', kind: 'Officeholder', sort: 'received' },
      { state: 'ZZ', kind: 'Officeholder' },
      { state: 'WA', kind: 'Committee', sort: 'spent', offset: 50 },
      WA,
      { ...WA, sort: 'received' },
      { ...WA, sort: 'received', offset: 500 },
      { ...WA, sort: 'spent', year: '2025', level: 'City', q: 'council' },
      { ...WA, q: 'a.b* (c' },
      { ...WA, offset: 10_000_000 },
      everywhere,
      { ...everywhere, q: 'smith' },
      { ...everywhere, q: '', offset: 8000 },
      { ...everywhere, q: 'no such person' },
      { ...everywhere, district: '5', level: 'State' },
      { ...everywhere, sort: 'spent' },
      { ...everywhere, year: '2026' },
    ])
      expect(await savedDirectory(load, input), JSON.stringify(input)).toEqual(await engine(input));
  });

  it('leaves everything else, and bad input, to the full engine', async () => {
    for (const input of [
      { offset: 25 },
      { q: 'smith' },
      { state: 'CA' },
      { kind: 'Candidate' },
      { state: 'CA', kind: 'Filing' },
      { state: 'CA', kind: 'Historical' },
      { state: 'ca', kind: 'Officeholder' },
      { state: 'all', kind: 'Officeholder' },
      { ...everywhere, extra: '1' },
      { ...everywhere, constructor: '1' },
      { ...everywhere, q: 'x'.repeat(101) },
      { ...everywhere, year: '2023' },
      { ...everywhere, level: 'Town' },
      { ...everywhere, sort: 'name' },
      { ...everywhere, place: ' ' },
      { ...everywhere, place: 'New  York' },
      { ...everywhere, offset: -1 },
      { ...everywhere, offset: 0.5 },
      { ...everywhere, offset: Number.NaN },
      { ...everywhere, offset: '25' },
    ])
      expect(await savedDirectory(load, input), JSON.stringify(input)).toBeNull();
  });

  it('never takes a lost file or connection for "no records"', async () => {
    const without = (lost: string) => (path: string) =>
      path === lost ? Promise.resolve(null) : load(path);
    const input = { state: 'CA', kind: 'Officeholder' };
    expect(await savedDirectory(without('local/CA-Officeholder.txt'), input)).toBeNull();
    expect(await savedDirectory(without('local.json'), input)).toBeNull();
    const dropped = (path: string) =>
      path === 'local.json' ? load(path) : Promise.reject(new TypeError('Failed to fetch'));
    await expect(savedDirectory(dropped, input)).rejects.toThrow('Failed to fetch');
    const older = async (path: string) =>
      path === 'local.json' ? JSON.stringify({ retrieved: '2026-12-14', portals: [] }) : load(path);
    expect(await savedDirectory(older, {})).toBeNull();
    expect(await savedDirectory(older, input)).toBeNull();
  });

  it('leaves a list that arrived empty or cut short to the full engine', async () => {
    const [name, input] = ['local/CA-Officeholder.txt', { state: 'CA', kind: 'Officeholder' }];
    const list = (await load(name)) as string;
    const bodies = list.indexOf('\n\n') + 2;
    for (const cut of ['', list.slice(0, 40), list.slice(0, bodies), list.slice(0, bodies + 40)])
      expect(
        await savedDirectory(async (path) => (path === name ? cut : load(path)), input),
        `${cut.length} characters`,
      ).toBeNull();
  });

  it('asks whether files read together are current, so an old and a new one never mix', async () => {
    const asked = vi.fn(async (_url: string, _init?: RequestInit) => new Response('{}'));
    vi.stubGlobal('fetch', asked);
    const paths = {
      'local.json': 'no-cache',
      'local/CA-Candidate.txt': 'no-cache',
      'votes.txt': 'no-cache',
      'votes-index.json': 'no-cache',
      'people/a-member.json': 'no-cache',
      'people-index.txt': 'default',
      'policy-areas.json': 'default',
    };
    try {
      await Promise.all(Object.keys(paths).map(record));
    } finally {
      vi.unstubAllGlobals();
    }
    expect(asked.mock.calls.map(([url, init]) => [url, init?.cache])).toEqual(
      Object.entries(paths).map(([path, cache]) => [`/data/v1/${path}`, cache]),
    );
  });

  it('shows no votes rather than wrong ones when its files are from different days', async () => {
    const slug = current[0] as string;
    const input = { slug, limit: 5, offset: 0 };
    const person = `people/${slug}.json`;
    const file = JSON.parse((await load(person)) as string);
    const lines = ((await load('votes.txt')) as string).split('\n');
    // Each is the file as it was before the newest roll call, beside today's others.
    const older = {
      [person]: JSON.stringify({ ...file, positions: file.positions.slice(1) }),
      'votes.txt': lines.slice(1).join('\n'),
    };
    expect(await answer(load, 'votes.list', input)).toHaveProperty('total');
    for (const [name, text] of Object.entries(older)) {
      const mixed = async (path: string) => (path === name ? text : load(path));
      await expect(answer(mixed, 'votes.list', input), name).rejects.toThrow('different updates');
    }
  });

  it('fetches the vote files again after they did not match', async () => {
    let updating = true;
    vi.stubGlobal('fetch', async (url: string) => {
      const text = files.get(url.slice(1)) ?? '';
      const old = updating && url.endsWith('/votes.txt');
      return new Response(old ? text.slice(text.indexOf('\n') + 1) : text);
    });
    const votes = () => read('votes.list', { slug: current[0], limit: 5 });
    try {
      await votes().catch(() => {}); // Drops what the test of `record` above left behind.
      await expect(votes()).rejects.toThrow('different updates');
      updating = false;
      expect((await votes()).items).toHaveLength(5);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('static connector: MCP', () => {
  const VERSION = '2026-07-28';
  const send = (body: unknown, headers: Record<string, string> = {}) =>
    call(
      new Request(`${ORIGIN}/mcp`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...headers },
        body: typeof body === 'string' ? body : JSON.stringify(body),
      }),
    );
  const modern = (method: string, params: Record<string, unknown> = {}, headers = {}) =>
    send(
      {
        jsonrpc: '2.0',
        id: 1,
        method,
        params: { ...params, _meta: { 'io.modelcontextprotocol/protocolVersion': VERSION } },
      },
      {
        'mcp-protocol-version': VERSION,
        'mcp-method': method,
        ...(typeof params.name === 'string' ? { 'mcp-name': params.name } : {}),
        ...headers,
      },
    );

  it('works with the official client', async () => {
    const client = new Client({ name: 'test', version: '1.0.0' });
    await client.connect(
      new StreamableHTTPClientTransport(new URL(`${ORIGIN}/mcp`), {
        fetch: (url, init) => call(new Request(url, init)),
      }),
    );
    expect(client.getServerVersion()?.name).toBe('tabulist');
    expect(client.getInstructions()).toContain('people_search');
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name)).toEqual(offered.map((o) => o.tool));
    for (const tool of tools) expect(tool.annotations?.readOnlyHint).toBe(true);
    const slug = current[0] as string;
    const result = await client.callTool({ name: 'people_get', arguments: { slug } });
    const [first] = result.content as { text: string }[];
    expect(JSON.parse(first?.text ?? '')).toEqual(
      plain(await dispatch('people.get', { slug }, stack().ctx)),
    );
    const failed = await client.callTool({ name: 'people_get', arguments: { slug: 'NOPE' } });
    expect(failed.isError).toBe(true);
    await client.close();
  });

  it('answers the stateless 2026-07-28 revision', async () => {
    const discover = await (await modern('server/discover')).json();
    expect(discover.result).toMatchObject({
      resultType: 'complete',
      cacheScope: 'public',
      capabilities: { tools: {} },
    });
    expect(discover.result.supportedVersions).toContain(VERSION);
    const list = await (await modern('tools/list')).json();
    expect(list.result).toMatchObject({ resultType: 'complete', cacheScope: 'public' });
    expect(list.result.ttlMs).toBeGreaterThan(0);
    const called = await modern('tools/call', { name: 'policy_areas', arguments: {} });
    expect((await called.json()).result.resultType).toBe('complete');
    const encoded = { 'mcp-name': `=?base64?${btoa('policy_areas')}?=` };
    expect((await modern('tools/call', { name: 'policy_areas' }, encoded)).status).toBe(200);
  });

  it('rejects what the revision says to reject', async () => {
    const code = async (response: Response) => {
      const { error } = (await response.json()) as { error: { code: number } };
      return [response.status, error.code];
    };
    const list = (headers: object) => modern('tools/list', {}, headers);
    expect(await code(await modern('no/such'))).toEqual([404, -32601]);
    expect(await code(await list({ 'mcp-method': 'x' }))).toEqual([400, -32020]);
    const misnamed = await modern('tools/call', { name: 'a' }, { 'mcp-name': 'b' });
    expect(await code(misnamed)).toEqual([400, -32020]);
    const older = await list({ 'mcp-protocol-version': '2025-11-25' });
    expect(await code(older)).toEqual([400, -32020]);
    const unknown = await list({ 'mcp-protocol-version': '1999-01-01' });
    expect(await code(unknown)).toEqual([400, -32022]);
    expect(await code(await send('{'))).toEqual([400, -32700]);
    expect(await code(await send([]))).toEqual([400, -32600]);
    expect(await code(await send('x'.repeat(70_000)))).toEqual([400, -32700]);
    expect((await call(new Request(`${ORIGIN}/mcp`))).status).toBe(405);
    expect((await send({ jsonrpc: '2.0', method: 'notifications/initialized' })).status).toBe(202);
  });

  it('lets a browser-based client in', async () => {
    const preflight = await call(new Request(`${ORIGIN}/mcp`, { method: 'OPTIONS' }));
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get('access-control-allow-origin')).toBe('*');
    expect(preflight.headers.get('access-control-allow-headers')).toContain('mcp-method');
  });
});

describe('static connector: A2A', () => {
  const send = async (method: string, params: unknown, version = '1.0') => {
    const response = await call(
      new Request(`${ORIGIN}/a2a`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'a2a-version': version },
        body: JSON.stringify({ jsonrpc: '2.0', id: 7, method, params }),
      }),
    );
    return response.json();
  };
  const message = (part: object) => ({
    message: { messageId: 'm1', role: 'ROLE_USER', parts: [part] },
  });

  it('publishes a card listing every operation', () => {
    const card = agentCard(offered, ORIGIN);
    expect(card.supportedInterfaces).toEqual([
      { url: `${ORIGIN}/a2a`, protocolBinding: 'JSONRPC', protocolVersion: '1.0' },
    ]);
    expect(card.skills.map((s) => s.id)).toEqual(offered.map((o) => o.tool));
    for (const skill of card.skills) expect(skill.tags.length).toBeGreaterThan(0);
  });

  it('runs a skill named in a data part', async () => {
    const data = { skill: 'people_get', input: { slug: current[0] } };
    const { result } = await send('SendMessage', message({ data }));
    expect(result.message.role).toBe('ROLE_AGENT');
    expect(result.message.parts[0].data.person.slug).toBe(current[0]);
  });

  it('finds the member a sentence names', async () => {
    const { items } = await dispatch(
      'people.search',
      { scope: 'current', limit: 100 },
      stack().ctx,
    );
    const who = items.find((p) => /^[A-Z][a-z]+ [A-Z][a-z]+$/.test(p.fullName));
    expect(who).toBeDefined();
    const text = `How did ${who?.fullName} vote?`;
    const { result } = await send('SendMessage', message({ text }));
    const found = result.message.parts[0].data.items.map((p: { slug: string }) => p.slug);
    expect(found).toContain(who?.slug);
  });

  it('reads the text part that says something', async () => {
    const { result } = await send('SendMessage', {
      message: { parts: [{ text: ' ' }, { text: 'no such member' }] },
    });
    expect(result.message.parts[0].data.items).toEqual([]);
  });

  it('reads a sentence split over several text parts', async () => {
    const { items } = await dispatch(
      'people.search',
      { scope: 'current', limit: 100 },
      stack().ctx,
    );
    const who = items.find((p) => /^[A-Z][a-z]+ [A-Z][a-z]+$/.test(p.fullName));
    const [first, last] = who?.fullName.split(' ') ?? [];
    const { result } = await send('SendMessage', {
      message: { parts: [{ text: `How did ${first}` }, { text: `${last} vote?` }] },
    });
    const found = result.message.parts[0].data.items.map((p: { slug: string }) => p.slug);
    expect(found).toContain(who?.slug);
  });

  it('uses the protocol error codes', async () => {
    const code = async (...args: Parameters<typeof send>) => (await send(...args)).error.code;
    expect(await code('SendMessage', message({ text: 'x' }), '0.3')).toBe(-32009);
    expect(await code('GetTask', { id: 't' })).toBe(-32001);
    expect(await code('SendStreamingMessage', {})).toBe(-32004);
    expect(await code('SendMessage', message({ url: 'https://example.com' }))).toBe(-32005);
    for (const text of ['', ' \n'])
      expect(await code('SendMessage', message({ text }))).toBe(-32005);
    expect(await code('SendMessage', { message: { parts: [] } })).toBe(-32602);
    expect(await code('SendMessage', message({ data: { skill: 'nope' } }))).toBe(-32602);
    expect(await code('Nope', {})).toBe(-32601);
  });
});
