import Link from 'next/link';
import { NavLinks } from './nav-links';
import { SiteSearch } from './site-search';

/**
 * Masthead: wordmark and search, then the main navigation, on a 2px ink rule. Home leaves the
 * search out: that page asks for an address, and a second box would ask a different question.
 */
export function SiteHeader() {
  return (
    <header className="mast">
      <div className="page-frame">
        <div className="relative grid grid-cols-[minmax(0,1fr)] items-center gap-x-10 gap-y-3 pt-5 pb-4 lg:grid-cols-[auto_minmax(0,1fr)_auto] lg:py-3">
          <Link
            href="/"
            className="inline-flex min-h-11 items-center gap-2 justify-self-start"
            aria-label="Tabulist, home"
          >
            <span aria-hidden="true" className="flag-mark">
              ★
            </span>
            <span className="wordmark">Tabulist</span>
          </Link>
          <div className="min-w-0">
            <NavLinks />
          </div>
          <search
            aria-label="Site"
            className="site-search block w-full lg:w-72 lg:justify-self-end"
          >
            <SiteSearch />
          </search>
        </div>
      </div>
    </header>
  );
}
