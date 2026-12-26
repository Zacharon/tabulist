import type { CapabilityOutput } from '@civic-ledger/core';
import Link from 'next/link';
import { formatDate, safeHref } from '@/lib/format';
import {
  formatCentsExact,
  jurisdictionLevelLabel,
  paymentCategoryDisplay,
  recordKindLabel,
} from '@/lib/payments';

type PaymentRow = CapabilityOutput<'payments.list'>['items'][number];

interface PaymentListProps {
  items: readonly PaymentRow[];
  pageMaxPositive: number | null;
}

function sourceLinkLabel(row: PaymentRow): string {
  if (row.feed === 'FEC') return `FEC · ${row.reference ?? row.key}`;
  if (row.feed === 'CO') return 'TRACER archive';
  return 'Source record';
}

function recipientHeading(row: PaymentRow): string {
  if (row.feed === 'FEC') return 'Candidate campaign';
  if (row.feed === 'CO') return 'Expenditure category (recipient omitted)';
  return 'Reported recipient';
}

function recipientValue(row: PaymentRow): { text: string; muted: boolean } {
  if (row.feed === 'CO') {
    return {
      text: row.category ?? 'Category not reported',
      muted: !row.category,
    };
  }
  if (row.payee) return { text: row.payee, muted: false };
  if (row.reference) return { text: row.reference, muted: false };
  return { text: 'Recipient unavailable', muted: true };
}

function statusTags(row: PaymentRow): string[] {
  const tags: string[] = [];
  if (row.amountCents < 0) tags.push('Negative adjustment');
  if (row.amountCents === 0) tags.push('Zero-dollar entry');
  if (row.amended) tags.push('Amended entry');
  if (row.amendment) tags.push('Correction');
  return tags;
}

function referenceDisplay(row: PaymentRow): string | null {
  if (!row.reference) return null;
  if (row.feed === 'FEC') return null;
  if (row.feed === 'CO' && row.reference === '0') return null;
  return row.feed === 'CO' ? `Amended record ${row.reference}` : `Reference ${row.reference}`;
}

function FilerDetails({ row }: { row: PaymentRow }) {
  const feedNote =
    row.feed === 'HI-PAC'
      ? ' · Noncandidate committee (HI-PAC)'
      : row.feed === 'HI'
        ? ' · Candidate committee (HI)'
        : null;
  return (
    <p className="mt-0.5 text-sm text-ink-2">
      {row.feed === 'FEC' && row.filer ? (
        <Link className="link" href={`/committees?q=${encodeURIComponent(row.filer)}`}>
          Filer {row.filer} · Committee summary
        </Link>
      ) : row.filer ? (
        <>
          Filer ID <span className="num">{row.filer}</span>
        </>
      ) : (
        <span className="text-ink-3">Filer ID not listed</span>
      )}
      {feedNote}
    </p>
  );
}

function AmountCell({ row, pageMaxPositive }: { row: PaymentRow; pageMaxPositive: number | null }) {
  const href = safeHref(row.url);
  const showBar = pageMaxPositive !== null && pageMaxPositive > 0 && row.amountCents >= 0;
  const barWidth = showBar ? `${String((row.amountCents / pageMaxPositive) * 100)}%` : '0%';
  return (
    <div className="md:min-w-44 md:text-right">
      <strong className="num text-xl">{formatCentsExact(row.amountCents)}</strong>
      {showBar ? (
        <svg className="mt-1.5 h-2 w-full bg-sunk md:ml-auto md:w-36" aria-hidden="true">
          <rect width={barWidth} height="100%" fill="var(--bar)" />
        </svg>
      ) : null}
      <p className="mt-1 text-sm">
        {href ? (
          <a className="link" href={href} rel="noreferrer">
            {sourceLinkLabel(row)} ↗
          </a>
        ) : (
          <span>{sourceLinkLabel(row)}</span>
        )}
      </p>
      <p className="text-xs text-ink-3">Retrieved {row.retrieved}</p>
    </div>
  );
}

function PaymentRowItem({
  row,
  pageMaxPositive,
}: {
  row: PaymentRow;
  pageMaxPositive: number | null;
}) {
  const recipient = recipientValue(row);
  const tags = statusTags(row);
  const refText = referenceDisplay(row);
  const formattedDay = formatDate(row.day) ?? 'Date unavailable';

  return (
    <li className="grid gap-3 border-b border-rule py-5 md:grid-cols-[minmax(0,1.25fr)_minmax(0,1.15fr)_auto] md:gap-x-6">
      <div className="min-w-0 wrap-anywhere">
        <p className="text-sm text-ink-2">
          <span className="font-semibold text-ink">{row.jurisdiction}</span> ·{' '}
          {jurisdictionLevelLabel(row.jurisdictionLevel)} · {recordKindLabel(row.recordKind)} ·{' '}
          <span className="num">{formattedDay}</span>
        </p>
        <h2 className="mt-1 text-lg font-semibold leading-snug">{row.payer}</h2>
        <FilerDetails row={row} />
      </div>

      <div className="min-w-0 wrap-anywhere">
        <p className="text-sm text-ink-2">{recipientHeading(row)}</p>
        <p className={recipient.muted ? 'text-ink-3' : 'font-semibold'}>{recipient.text}</p>
        {row.memberSlug ? (
          <p className="mt-0.5 text-sm">
            <Link href={`/people/${row.memberSlug}`} className="link">
              Votes and money on file
            </Link>
          </p>
        ) : null}
        {row.feed !== 'CO' ? (
          <p className="mt-0.5 text-sm text-ink-2">
            {paymentCategoryDisplay(row.feed, row.category)}
          </p>
        ) : null}
        {tags.length > 0 ? (
          <ul className="mt-1.5 flex flex-wrap gap-1.5" aria-label="Entry flags">
            {tags.map((tag) => (
              <li
                key={tag}
                className="border border-rule bg-sunk px-2 py-0.5 text-xs font-medium text-ink-2"
              >
                {tag}
              </li>
            ))}
          </ul>
        ) : null}
      </div>

      <AmountCell row={row} pageMaxPositive={pageMaxPositive} />

      <p className="col-span-full text-xs text-ink-3 wrap-anywhere">
        {row.publisher} ({row.datasetId}) · {row.feed === 'FEC' ? 'Submission' : 'Record'}{' '}
        <span className="num">{row.key}</span>
        {refText ? ` · ${refText}` : ''}
        {row.provenance ? ` · Ingest run #${row.provenance.ingestRunId}` : ''}
        {row.sourceSha256 ? ` · SHA-256 ${row.sourceSha256.slice(0, 12)}…` : ''}
      </p>
    </li>
  );
}

export function PaymentList({ items, pageMaxPositive }: PaymentListProps) {
  return (
    <ul>
      {items.map((row) => (
        <PaymentRowItem
          key={`${row.feed}:${row.key}`}
          row={row}
          pageMaxPositive={pageMaxPositive}
        />
      ))}
    </ul>
  );
}
