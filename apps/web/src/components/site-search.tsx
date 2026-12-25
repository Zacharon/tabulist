'use client';
import { Search } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { mountSiteSearch } from '@/lib/finder/site-search';

const useSiteSearch = () => {
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => (ref.current ? mountSiteSearch(ref.current) : undefined), []);
  return ref;
};

const Status = () => (
  <div
    data-search-status
    role="status"
    className="finder-status text-sm"
    suppressHydrationWarning
  />
);

/** The masthead's one box: an ordinary form to `/search`, so it works before any script runs. */
export function SiteSearch() {
  return (
    <form ref={useSiteSearch()} action="/search" data-site-search>
      <div className="relative">
        <label htmlFor="site-search" className="sr-only">
          Search members, states, ZIP codes and bills
        </label>
        <Search
          aria-hidden="true"
          strokeWidth={1.75}
          className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-3"
        />
        <input
          id="site-search"
          name="q"
          type="search"
          required
          maxLength={100}
          autoComplete="off"
          placeholder="Member, state, ZIP or bill"
          className="field w-full bg-transparent pl-9 text-base"
        />
      </div>
      <Status />
    </form>
  );
}

/** The same box on the search page itself, holding what was asked. */
export function SearchBox({ q }: { q: string }) {
  return (
    <form ref={useSiteSearch()} action="/search" data-site-search className="mt-6 max-w-3xl">
      <label htmlFor="q" className="block font-semibold">
        A member, a state or district, a ZIP code, or a bill
      </label>
      <div className="finder-box mt-2">
        <input
          id="q"
          name="q"
          type="search"
          required
          maxLength={100}
          autoComplete="off"
          defaultValue={q}
          className="field"
        />
        <button type="submit" className="btn btn-primary">
          Search
        </button>
      </div>
      <Status />
    </form>
  );
}
