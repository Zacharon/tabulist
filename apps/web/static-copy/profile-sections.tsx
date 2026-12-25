/**
 * Redraws a saved profile's Votes and Money sections in the browser when the address asks for a
 * policy area, an older page, another Congress or an earlier election cycle. They are the components the server
 * renders. Loaded by `profile.js` on first use.
 */
import type { ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { createRoot, type Root } from 'react-dom/client';
import { MoneySection } from '@/components/profile/money-section';
import { VotesSection } from '@/components/profile/votes-section';
import { lastName } from '@/lib/state-finding';
import { answer } from './connector/lookup';
import { record } from './shims/capabilities';
import { subscribe } from './shims/location';

const slug = window.location.pathname.split('/')[2] ?? '';
const whole = (value: string | null) => (/^[1-9]\d{0,5}$/.test(value ?? '') ? Number(value) : null);

const VIEWS: Record<
  string,
  { params: string[]; view: (q: URLSearchParams) => Promise<ReactNode> }
> = {
  votes: {
    params: ['area', 'vpage', 'congress', 'nominees'],
    view: async (q) => {
      // biome-ignore lint/suspicious/noExplicitAny: `answer` covers every capability's shape.
      const { card } = (await answer(record, 'people.get', { slug })) as any;
      return VotesSection({
        slug,
        area: q.get('area'),
        page: whole(q.get('vpage')) ?? 1,
        congress: whole(q.get('congress')),
        nominees: q.get('nominees') === '1',
        member: { name: lastName(card.sortName), state: card.state },
      });
    },
  },
  money: {
    params: ['cycle'],
    view: (q) => MoneySection({ slug, cycle: whole(q.get('cycle')) }),
  },
};

const roots = new Map<string, Root>();
/** The view last asked for and the one on screen; the saved page is the view without parameters. */
const wantedBy = new Map<string, string>();
const drawn = new Map<string, string>();

function mount(id: string, section: HTMLElement): Root {
  const host = document.createElement('div');
  section.replaceWith(host);
  const root = createRoot(host);
  roots.set(id, root);
  return root;
}

/** Ends the busy state once the section shows the view last asked for. */
function settle(id: string, saved: string) {
  if ((wantedBy.get(id) ?? saved) === (drawn.get(id) ?? saved))
    document.getElementById(id)?.removeAttribute('aria-busy');
}

async function show(id: string) {
  const { params, view } = VIEWS[id] as (typeof VIEWS)[string];
  const query = new URLSearchParams(window.location.search);
  const wanted = params.map((name) => query.get(name) ?? '').join('|');
  const saved = params.map(() => '').join('|');
  const section = document.getElementById(id);
  if (!section) return;
  if (wanted === (wantedBy.get(id) ?? saved)) return settle(id, saved);
  wantedBy.set(id, wanted);
  section.setAttribute('aria-busy', 'true');
  section.querySelector('[data-load-error]')?.remove();
  const focused = section.contains(document.activeElement)
    ? document.activeElement?.getAttribute('href')
    : null;
  try {
    const tree = await view(query);
    // A later choice may have finished first.
    if (wantedBy.get(id) !== wanted) return;
    drawn.set(id, wanted);
    const root = roots.get(id) ?? mount(id, section);
    flushSync(() => root.render(tree));
    // The first redraw replaces the saved links, so keyboard focus moves to the new copy.
    if (focused)
      document
        .getElementById(id)
        ?.querySelector<HTMLElement>(`a[href="${CSS.escape(focused)}"]`)
        ?.focus({ preventScroll: true });
  } catch (error) {
    console.error(error);
    if (wantedBy.get(id) !== wanted) return;
    wantedBy.set(id, drawn.get(id) ?? saved);
    const note = document.createElement('p');
    note.dataset.loadError = '';
    note.setAttribute('role', 'alert');
    note.className = 'mt-3 text-sm';
    note.textContent = 'This view could not be loaded. The records below are unchanged.';
    section.querySelector('h2')?.after(note);
  } finally {
    settle(id, saved);
  }
}

const showAll = () => {
  for (const id of Object.keys(VIEWS)) void show(id);
};
subscribe(showAll);
showAll();
