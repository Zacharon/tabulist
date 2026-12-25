import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { transform } from 'esbuild';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const source = (name: string) =>
  readFileSync(join(import.meta.dirname, '..', 'static-copy', name), 'utf8');

/** What happened, in order. React is stood in for: a view counts as drawn only when committed. */
const log: string[] = [];
let changed = () => {};
let page = async (): Promise<unknown> => null;
let client = '';

const modules: Record<string, unknown> = {
  'nuqs/adapters/react': { NuqsAdapter: 'adapter' },
  'react/jsx-runtime': { jsx: () => null, jsxs: () => null },
  'react-dom/client': { createRoot: () => ({ render: () => log.push('render') }) },
  'react-dom': {
    flushSync: (run: () => void) => {
      run();
      log.push('commit');
    },
  },
  './shims/location': {
    subscribe: (listener: () => void) => {
      changed = listener;
    },
  },
  '../app/compare/page': { __esModule: true, default: () => page() },
};

/** Opens the page in a browser that `pending.js` has told to hide the saved view, or not. */
function open(pending: boolean) {
  const attributes = new Set(pending ? ['data-pending'] : []);
  runInNewContext(client, {
    module: {},
    require: (name: string) => modules[name],
    Error,
    URLSearchParams,
    window: { location: { pathname: '/compare', search: '?ids=a,b' } },
    document: {
      getElementById: () => ({}),
      documentElement: {
        hasAttribute: (name: string) => attributes.has(name),
        removeAttribute: (name: string) => {
          if (attributes.delete(name)) log.push('shown');
        },
      },
    },
  });
}
const settled = () => new Promise((done) => setTimeout(done, 20));

describe('static copy: the saved page stays hidden until the asked-for view replaces it', () => {
  beforeAll(async () => {
    const { code } = await transform(source('client.tsx'), {
      loader: 'tsx',
      format: 'cjs',
      jsx: 'automatic',
      supported: { 'dynamic-import': false },
    });
    client = code;
  });
  beforeEach(() => {
    log.length = 0;
    page = async () => null;
  });

  it('shows the view after it is drawn', async () => {
    open(true);
    await vi.waitFor(() => expect(log).toEqual(['render', 'commit', 'shown']));
  });

  it('shows the error view after it is drawn', async () => {
    page = () => Promise.reject(new Error('No data'));
    open(true);
    await vi.waitFor(() => expect(log).toEqual(['render', 'commit', 'shown']));
  });

  it('shows nothing while a redirect leaves for another address', async () => {
    page = () => Promise.reject(new Error('redirect'));
    open(true);
    await settled();
    expect(log).toEqual([]);
  });

  it('waits for the newer view when one overtakes another', async () => {
    const finish: (() => void)[] = [];
    page = () => new Promise((done) => finish.push(() => done(null)));
    open(true);
    changed();
    await vi.waitFor(() => expect(finish).toHaveLength(2));
    finish[0]?.();
    await settled();
    expect(log).toEqual([]);
    finish[1]?.();
    await vi.waitFor(() => expect(log).toEqual(['render', 'commit', 'shown']));
  });

  it('leaves later changes on the page to React', async () => {
    open(false);
    await vi.waitFor(() => expect(log).toEqual(['render']));
  });
});

describe('static copy: pending.js', () => {
  const run = (search: string) => {
    const attributes = new Set<string>();
    const styles: { textContent: string }[] = [];
    const timers: [() => void, number][] = [];
    runInNewContext(source('pending.js'), {
      location: { search },
      document: {
        documentElement: {
          setAttribute: (name: string) => attributes.add(name),
          removeAttribute: (name: string) => attributes.delete(name),
        },
        createElement: () => ({ textContent: '' }),
        head: { append: (style: { textContent: string }) => styles.push(style) },
      },
      setTimeout: (done: () => void, wait: number) => timers.push([done, wait]),
    });
    return { attributes, css: styles.map((s) => s.textContent).join(''), timers };
  };

  it('hides the saved page and keeps its photos from loading, for 15 seconds at most', () => {
    const { attributes, css, timers } = run('?state=WY');
    expect([...attributes]).toEqual(['data-pending']);
    expect(css).toContain('[data-pending] #main{visibility:hidden}');
    expect(css).toContain('[data-pending] #main img{display:none}');
    expect(timers.map(([, wait]) => wait)).toEqual([15000]);
    timers[0]?.[0]();
    expect([...attributes]).toEqual([]);
  });

  it('leaves a page without a query alone', () => {
    const { attributes, css, timers } = run('');
    expect([attributes.size, css, timers.length]).toEqual([0, '', 0]);
  });
});
