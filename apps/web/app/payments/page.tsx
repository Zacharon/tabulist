import Link from 'next/link';
import { notFound } from 'next/navigation';
import { PaymentCoveragePanel } from '@/components/payments/coverage-panel';
import { PaymentFilterBar } from '@/components/payments/filter-bar';
import { PaymentList } from '@/components/payments/payment-list';
import { DEMO_BUILD, STATIC_BUILD } from '@/lib/demo';
import {
  buildPaymentsHref,
  computePageScale,
  formatCentsExact,
  parsePaymentsSearchParams,
} from '@/lib/payments';
import { readOrInvalid } from '@/server/capabilities';

export const metadata = { title: 'Campaign payments' };

function resultsCountText(
  itemsLength: number,
  offset: number,
  total: number | null,
  next: number | null,
): string {
  if (itemsLength === 0 && offset > 0) return 'No entries on this page';
  if (itemsLength === 0) return total === null ? 'Count unavailable' : '0 matching entries';
  const start = offset + 1;
  const end = offset + itemsLength;
  if (total !== null) {
    return `${start.toLocaleString('en-US')}–${end.toLocaleString('en-US')} of ${total.toLocaleString('en-US')} ${total === 1 ? 'entry' : 'entries'}`;
  }
  return next !== null
    ? `${start.toLocaleString('en-US')}–${end.toLocaleString('en-US')} entries (more available)`
    : `${start.toLocaleString('en-US')}–${end.toLocaleString('en-US')} entries`;
}

export default async function Payments({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  if (DEMO_BUILD) notFound();
  const params = await searchParams;
  if (STATIC_BUILD && params.source === 'FEC')
    return (
      <section className="page-frame py-8">
        <h1 className="page-title">Federal contributions</h1>
        <p className="mt-4">
          Individual federal filings are unavailable in this copy.{' '}
          <a href="https://www.fec.gov/data/receipts/" className="link">
            Search at the FEC
          </a>{' '}
          or{' '}
          <a className="link" href="/explore">
            open a member’s campaign summary
          </a>
          .
        </p>
        <a className="link inline-block mt-6" href="/payments">
          Browse state payments
        </a>
      </section>
    );
  const { state, capabilityInput, validationError, hasAdvancedFilters } = parsePaymentsSearchParams(
    params,
    STATIC_BUILD,
  );

  if (validationError) {
    return (
      <section className="page-frame records-page py-8">
        <Link className="link text-sm" href="/">
          Tabulist home
        </Link>
        <h1 className="page-title mt-4">Campaign payments</h1>
        <p role="alert" className="record-note mt-6 text-sm">
          <strong>Invalid filter:</strong> {validationError}{' '}
          <Link className="link" href="/payments">
            Reset filters
          </Link>
        </p>
      </section>
    );
  }

  const result = await readOrInvalid('payments.list', capabilityInput);
  if (!result.ok) {
    return (
      <section className="page-frame records-page py-8">
        <Link className="link text-sm" href="/">
          Tabulist home
        </Link>
        <h1 className="page-title mt-4">Campaign payments</h1>
        <p role="alert" className="record-note mt-6 text-sm">
          Invalid filters.{' '}
          <Link className="link" href="/payments">
            Reset search
          </Link>
        </p>
      </section>
    );
  }

  const { items, next, total, scannedPeriods, coverage } = result.data;
  const pageMaxPositive = computePageScale(items, state.sort);
  const partialScanNote =
    total === null && next !== null && scannedPeriods.length === 1 && !state.month
      ? `Showing ${scannedPeriods[0]} matches first; older months load as you page or narrow.`
      : null;

  return (
    <section className="page-frame records-page py-6 sm:py-8">
      <div className="grid gap-5 lg:grid-cols-[3fr_2fr] lg:items-end">
        <div>
          <Link className="link text-sm" href="/">
            Tabulist home
          </Link>
          <h1 className="page-title mt-4">Campaign payments</h1>
          <p className="mt-3 max-w-3xl text-lg text-ink-2">
            Follow a filing from the campaign to the recipient. A payment alone cannot tell you why
            someone voted a certain way.
          </p>
        </div>
        <aside className="border-l-2 pl-5 text-sm leading-relaxed text-ink-2">
          <strong className="text-ink">
            {coverage.publisher}
            {coverage.retrieved ? ` · ${coverage.retrieved}` : ''}
          </strong>
          <p className="mt-1">{coverage.caveat}</p>
        </aside>
      </div>

      <PaymentFilterBar
        state={state}
        staticBuild={STATIC_BUILD}
        hasAdvancedFilters={hasAdvancedFilters}
      />

      <nav aria-label="Municipal campaign filings" className="mt-6 border-y border-rule py-4">
        <h2 className="subsection-title">City campaign filings</h2>
        <p className="text-sm text-ink-2">
          Look up a filer and open the city’s source. These indexes are separate from the individual
          payments below.
        </p>
        <div className="flex flex-wrap gap-x-6">
          {(['Madison', 'Phoenix', 'Portland'] as const).map((city) => (
            <a
              className="link inline-flex min-h-11 items-center"
              key={city}
              href={`/directory?kind=Filing&place=${city}&state=${{ Madison: 'WI', Phoenix: 'AZ', Portland: 'OR' }[city]}`}
            >
              {city} filings
            </a>
          ))}
        </div>
      </nav>

      <div className="mt-5 flex flex-wrap items-baseline justify-between gap-3 border-b-2 border-ink py-3">
        <div>
          <strong className="num">
            {resultsCountText(items.length, state.offset, total, next)}
          </strong>
          <span className="ml-2 text-sm text-ink-2">
            · {coverage.label} ({coverage.periodCoverage})
          </span>
        </div>
        <Link className="link text-sm" href="/payments">
          Reset filters
        </Link>
      </div>

      {partialScanNote ? <p className="pt-3 text-sm text-ink-2">{partialScanNote}</p> : null}

      {pageMaxPositive !== null ? (
        <p className="pt-3 text-sm text-ink-2">
          Bars compare nonnegative entries on this page against the highest displayed amount,{' '}
          <span className="num font-semibold text-ink">{formatCentsExact(pageMaxPositive)}</span>.
          Compare exact amounts across pages.
        </p>
      ) : null}

      {STATIC_BUILD ? (
        <p className="pt-3 text-sm text-ink-2">
          This static copy searches the four reviewed state payment editions (63,612 entries). For
          federal contributions to a member of Congress, open the Money section of{' '}
          <Link className="link" href="/explore">
            their page
          </Link>
          , or search federal filings at{' '}
          <a className="link" href="https://www.fec.gov/data/receipts/" rel="noreferrer">
            FEC.gov ↗
          </a>
          .
        </p>
      ) : null}

      {items.length === 0 ? (
        <div className="record-empty mt-4">
          {state.offset > 0 && (
            <Link className="link" href={buildPaymentsHref(state, { offset: 0 })}>
              First page of these results
            </Link>
          )}
          <p className="font-semibold">
            {state.offset ? 'No entries on this page.' : 'No reported entries match these filters.'}
          </p>
          <p className="mt-1 text-sm text-ink-2">
            Try clearing a filter, switching periods or checking another jurisdiction. A missing
            record does not establish zero spending.{' '}
            <Link
              className="link"
              href={buildPaymentsHref(state, {
                offset: 0,
                q: '',
                payer: '',
                payee: '',
                category: '',
                amountSign: '',
                amendmentStatus: '',
                minDollars: '',
                maxDollars: '',
                feed: '',
              })}
            >
              Clear filters for {coverage.label}
            </Link>
          </p>
        </div>
      ) : (
        <PaymentList items={items} pageMaxPositive={pageMaxPositive} />
      )}

      <nav aria-label="Payment results" className="flex justify-between pt-5">
        {state.offset > 0 ? (
          <Link
            className="btn"
            href={buildPaymentsHref(state, { offset: Math.max(0, state.offset - 25) })}
          >
            Previous
          </Link>
        ) : null}
        {next !== null ? (
          <Link
            className="btn btn-primary ml-auto"
            href={buildPaymentsHref(state, { offset: next })}
          >
            Next 25 →
          </Link>
        ) : null}
      </nav>

      <PaymentCoveragePanel coverage={coverage} staticBuild={STATIC_BUILD} />
    </section>
  );
}
