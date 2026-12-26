/**
 * Browser entry of the static copy. The interactive pages are the same components the server
 * renders, run here against `shims/capabilities.ts`.
 */
import { NuqsAdapter } from 'nuqs/adapters/react';
import type { ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { subscribe } from './shims/location';

type Page = (props: {
  params: Promise<Record<string, string>>;
  searchParams: Promise<Record<string, string | string[]>>;
}) => Promise<ReactNode>;

const PAGES: Record<string, () => Promise<unknown>> = {
  '/committees': () => import('../app/committees/page'),
  '/congress': () => import('../app/congress/page'),
  '/compare': () => import('../app/compare/page'),
  '/directory': () => import('../app/directory/page'),
  '/explore': () => import('../app/explore/page'),
  '/payments': () => import('../app/payments/page'),
  '/search': () => import('../app/search/page'),
};

function searchParams() {
  const out: Record<string, string | string[]> = {};
  const params = new URLSearchParams(window.location.search);
  for (const key of params.keys()) {
    const values = params.getAll(key);
    out[key] = values.length > 1 ? values : (values[0] ?? '');
  }
  return out;
}

const main = document.getElementById('main');
const load = PAGES[window.location.pathname.replace(/\/$/, '')];
if (main && load) {
  const root = createRoot(main);
  let latest = 0;
  // `pending.js` hides the saved page. It is shown again only once the asked-for view has replaced
  // it: shown any sooner, it would appear for a moment and load its photos. A redirect or an
  // overtaken view replaces nothing, so it stays hidden (15 seconds at most, set by `pending.js`).
  const show = (view: ReactNode) => {
    const page = document.documentElement;
    if (!page.hasAttribute('data-pending')) return root.render(view);
    flushSync(() => root.render(view));
    page.removeAttribute('data-pending');
  };
  const render = async () => {
    const turn = ++latest;
    try {
      const { default: Component } = (await load()) as { default: Page };
      const tree = await Component({
        params: Promise.resolve({}),
        searchParams: Promise.resolve(searchParams()),
      });
      if (turn === latest) show(<NuqsAdapter>{tree}</NuqsAdapter>);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      if (turn !== latest || message === 'redirect') return;
      show(
        <div className="page-frame py-10">
          <h1 className="page-title">This view can’t be shown</h1>
          <p className="mt-3">{message}.</p>
          <a className="link" href={window.location.pathname}>
            Start over
          </a>
        </div>,
      );
    }
  };
  subscribe(() => void render());
  void render();
}
