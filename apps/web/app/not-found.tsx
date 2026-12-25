import Link from 'next/link';
import { SearchBox } from '@/components/site-search';

const NEXT_LINKS = [
  { href: '/', label: 'Find your members by address' },
  { href: '/explore', label: 'Browse all members' },
  { href: '/compare', label: 'Compare two members' },
  { href: '/races', label: 'See election races' },
  { href: '/directory', label: 'State and local officials' },
  { href: '/sources', label: 'Sources and coverage' },
] as const;

export default function NotFound() {
  return (
    <div className="page-frame search-page py-16 sm:py-20 [&>*]:max-w-3xl">
      <p className="num text-sm font-semibold text-ink-3">404</p>
      <h1 className="rule-total mt-2 inline-block pb-1 page-title">No entry in the ledger</h1>
      <p className="mt-5 max-w-prose text-lg text-ink-2">
        This page does not exist. If you followed a link to a member, they may not be in the loaded
        data, or the address may have a typo.
      </p>
      <SearchBox q="" />
      <ul className="mt-8 grid gap-x-8 border-t border-rule sm:grid-cols-2">
        {NEXT_LINKS.map(({ href, label }) => (
          <li key={href} className="border-b border-rule">
            <Link href={href} className="link flex min-h-11 items-center py-2">
              {label}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
