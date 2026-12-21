import { beforeEach, describe, expect, it, vi } from 'vitest';
import { packList } from '../static-copy/connector/lookup';

const ORIGIN = 'https://tabulist.test';
const catalog = JSON.stringify([
  { name: 'people.search', tool: 'people_search', title: '', description: '', input: {} },
  { name: 'policy.areas', tool: 'policy_areas', title: '', description: '', input: {} },
]);
/** One member, padded to the size of the real file. */
const people = packList([
  {
    cells: ['ada example', '1', 'WA', 'house', 'Independent'],
    item: { slug: 'ada', pad: 'x'.repeat(1_500_000) },
  },
]);

/** What the host keeps between requests, in a fresh isolate for each test. */
describe('static worker: files between requests', () => {
  let read: string[] = [];
  let hold: ((path: string) => Promise<void> | undefined) | undefined;
  const files: Record<string, string> = {
    'catalog.json': catalog,
    'people-index.txt': people,
    'policy-areas.json': '{"items":[]}',
  };
  const env = {
    ASSETS: {
      async fetch(request: Request | URL) {
        const { pathname } = new URL(request instanceof Request ? request.url : request);
        const path = pathname.replace('/data/v1/', '');
        read.push(path);
        await hold?.(path);
        const body = files[path];
        return new Response(body ?? '', { status: body === undefined ? 404 : 200 });
      },
    },
  };
  let get: (path: string) => Promise<Response>;

  beforeEach(async () => {
    read = [];
    hold = undefined;
    vi.resetModules();
    vi.stubGlobal('VARIANTS', {});
    vi.stubGlobal('PUBLIC_API', true);
    const { default: worker } = await import('../static-copy/worker');
    get = (path) => worker.fetch(new Request(`${ORIGIN}${path}`), env);
  });

  it('reads and decodes a large file once, and answers the same from memory', async () => {
    const search = '/api/v1/people.search?limit=5&offset=0';
    const first = await (await get(search)).json();
    expect(first.items[0].slug).toBe('ada');
    expect(await (await get(search)).json()).toEqual(first);
    expect(read.filter((path) => path === 'people-index.txt')).toHaveLength(1);
  });

  it('does not keep small files, which are cheap to read again', async () => {
    await get('/api/v1/policy.areas');
    await get('/api/v1/policy.areas');
    expect(read.filter((path) => path === 'policy-areas.json')).toHaveLength(2);
  });

  it('never makes one request wait for another request’s read', async () => {
    let first = true;
    hold = (path) => {
      if (path !== 'catalog.json' || !first) return undefined;
      first = false;
      return new Promise(() => {});
    };
    void get('/api/v1/policy.areas');
    const second = await Promise.race([
      get('/api/v1/policy.areas').then((response) => response.status),
      new Promise((resolve) => setTimeout(resolve, 1_000, 'stuck')),
    ]);
    expect(second).toBe(200);
  });

  it('answers no API, MCP or A2A address while the owner keeps them closed', async () => {
    vi.stubGlobal('PUBLIC_API', false);
    for (const path of ['/api/v1/policy.areas', '/mcp', '/a2a'])
      expect((await get(path)).status).toBe(404);
    expect(read).not.toContain('catalog.json');
  });
});
