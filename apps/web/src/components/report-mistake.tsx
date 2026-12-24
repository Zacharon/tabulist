'use client';
import { usePathname } from 'next/navigation';
import { SITE_URL } from '@/lib/site';

const FORM = 'https://github.com/Zacharon/tabulist/issues/new';

/** Opens the public form with the page already filled in; never with a query, which is the reader's. */
export function ReportMistake({ className }: { className?: string }) {
  const query = new URLSearchParams({
    template: 'report-a-mistake.yml',
    page: SITE_URL + (usePathname() ?? '/'),
  });
  return (
    <a className={className} href={`${FORM}?${query}`} rel="noreferrer">
      Report a mistake on this page
    </a>
  );
}
