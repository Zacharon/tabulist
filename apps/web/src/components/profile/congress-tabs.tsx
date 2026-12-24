import Link from 'next/link';
import { formatNumber } from '@/lib/format';
import { congressBegan, congressName, congressYears, noVotesYet } from '@/lib/vote-record';

/**
 * Which Congress a member's votes are shown for. Plain links, so it works without a script, and
 * a Congress with nothing on file says so before it is opened. Drawn only when there is a choice.
 */
export function CongressTabs({
  congresses,
  shown,
  hrefFor,
}: {
  congresses: readonly { congress: number; eligible: number }[];
  shown: number | null;
  hrefFor: (congress: number) => string;
}) {
  if (congresses.length < 2) return null;
  return (
    <nav aria-label="Congress" className="congress-tabs">
      {congresses.map(({ congress, eligible }) => (
        <Link
          key={congress}
          href={hrefFor(congress)}
          scroll={false}
          aria-current={congress === shown ? 'true' : undefined}
          data-congress={congress}
        >
          <b>{congressName(congress)}</b>
          <span className="num">
            {congressYears(congress)}
            <span className="congress-tab-count">
              {eligible === 0
                ? 'No votes yet'
                : `${formatNumber(eligible)} ${eligible === 1 ? 'vote' : 'votes'}`}
            </span>
          </span>
        </Link>
      ))}
    </nav>
  );
}

/** Said as a fact about the Congress, never as a zero about the member. */
export function NoVotesYet({
  congress,
  name,
  earlier,
}: {
  congress: number;
  name: string;
  /** The member's previous record, when there is one. */
  earlier: { congress: number; href: string } | null;
}) {
  return (
    <div className="record-empty" data-no-votes-yet={congress}>
      <h3 className="subsection-title">{noVotesYet(congress)}</h3>
      <p className="mt-2 max-w-prose text-ink-2">
        The {congressName(congress)} began on {congressBegan(congress)}. {name}’s votes will be
        listed here once our source, Voteview, publishes them.
      </p>
      {earlier ? (
        <p className="mt-3">
          <Link
            href={earlier.href}
            scroll={false}
            className="link inline-flex min-h-11 items-center"
          >
            See {name}’s votes in the {congressName(earlier.congress)}
          </Link>
        </p>
      ) : null}
    </div>
  );
}
