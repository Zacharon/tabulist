import { ChevronDown } from 'lucide-react';
import Link from 'next/link';
import { PartyChip } from '@/components/party-chip';
import { PortraitThumb } from '@/components/portrait-thumb';
import { profileHref } from '@/lib/compare-list';
import type { ColumnDef, ExploreRow } from '@/lib/explore-columns';
import { formerLabel, seatLabel } from '@/lib/format';
import { MetricCell } from './cell';

/** Short figures sit three to a row; scorecards, with their attribution, two to a row below. */
function cardCellClass(column: ColumnDef) {
  if (column.scorecard) return 'order-1 col-span-3 border-t border-rule pt-2';
  if (column.kind === 'industries') return 'order-1 col-span-6 border-t border-rule pt-2';
  return 'col-span-2';
}

/** Wide figures stay behind the arrow; the row has room for one short value. */
const fitsRow = (column: ColumnDef) => column.kind !== 'industries';

/**
 * Small screens: one line per member with the figure the list is sorted by, or the first
 * column when it is sorted by name or state. The arrow opens the other visible columns.
 */
export function ExploreCards({
  rows,
  columns,
  sortedBy,
  compare,
  votesCongress,
}: {
  rows: ExploreRow[];
  columns: ColumnDef[];
  /** Column id the list is sorted by, when it is one of the visible columns. */
  sortedBy?: string | null;
  /** Members chosen for Compare; profile links keep them. */
  compare?: string[] | null;
  /** The Congress stated above the list for its vote figures. */
  votesCongress: number | null;
}) {
  const lead = columns.find((c) => c.id === sortedBy && fitsRow(c)) ?? columns.find(fitsRow);
  return (
    <ol className="divide-y divide-rule border-y border-rule" data-lead-column={lead?.id}>
      {rows.map((row) => (
        <li key={row.slug} className="xc relative">
          <div
            className={`relative flex min-h-16 items-center gap-3 py-1.5 ${columns.length > 0 ? 'pr-11' : ''}`}
          >
            <PortraitThumb url={row.portraitUrl} size="md" />
            <div className="min-w-0 flex-1">
              <Link
                href={profileHref(row.slug, compare)}
                data-member-name
                className="link-quiet font-semibold leading-tight after:absolute after:inset-0"
              >
                {row.fullName}
              </Link>
              <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-sm text-ink-2">
                <PartyChip party={row.party} />
                {[seatLabel(row.chamber, row.state, row.district), formerLabel(row, 'Former')]
                  .filter(Boolean)
                  .join(' · ') || 'Seat unknown'}
              </p>
            </div>
            {lead ? (
              <dl className="shrink-0 text-right text-sm">
                <dt className="text-xs text-ink-3">{lead.header}</dt>
                <dd className="[&>span]:justify-end">
                  <MetricCell column={lead} row={row} votesCongress={votesCongress} />
                </dd>
              </dl>
            ) : null}
          </div>
          {columns.length > 0 ? (
            <details className="group">
              <summary className="absolute top-2.5 right-0 grid size-11 cursor-pointer list-none place-items-center text-ink-2 [&::-webkit-details-marker]:hidden">
                <ChevronDown
                  aria-hidden="true"
                  strokeWidth={1.75}
                  className="size-4 group-open:rotate-180"
                />
                <span className="sr-only">All figures for {row.fullName}</span>
              </summary>
              <dl className="grid grid-cols-6 gap-x-3 gap-y-3 pt-1 pb-4 text-sm">
                {columns.map((c) => (
                  <div key={c.id} className={cardCellClass(c)}>
                    <dt className="text-xs text-ink-3">
                      {c.header}
                      {c.scorecard ? (
                        <span className="block">
                          Self-described: {c.scorecard.selfDescribedOrientation}
                        </span>
                      ) : null}
                    </dt>
                    <dd>
                      <MetricCell column={c} row={row} votesCongress={votesCongress} />
                    </dd>
                  </div>
                ))}
              </dl>
            </details>
          ) : null}
        </li>
      ))}
    </ol>
  );
}
