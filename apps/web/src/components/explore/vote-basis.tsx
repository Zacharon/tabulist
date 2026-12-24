import Link from 'next/link';
import { congressName, congressYears, RATE_HELP } from '@/lib/vote-record';

/**
 * Which Congress the vote columns cover and who has no rate, said beside the table they rank.
 * Without it a sort by missed votes would look like it silently dropped members.
 */
export function VoteBasis({
  votes,
  former,
}: {
  votes: { congress: number | null; seated: number };
  /** The table also lists former members, whose votes can be from an earlier Congress. */
  former: boolean;
}) {
  if (votes.congress === null) return null;
  return (
    <p className="mb-4 max-w-3xl text-sm text-ink-2" data-votes-congress={votes.congress}>
      Votes are from the{' '}
      <strong className="font-semibold text-ink">{congressName(votes.congress)}</strong>,{' '}
      <span className="num">{congressYears(votes.congress)}</span>
      {former ? '; a row from another Congress says so' : ''}.
      {votes.congress < votes.seated
        ? ` The ${congressName(votes.seated)} takes over once each chamber has held 100 roll calls.`
        : ''}{' '}
      Rates need at least 100 roll calls and a near-complete record, so the Speaker and the House’s
      non-voting delegates have none.{' '}
      <Link href={RATE_HELP} className="link">
        Why
      </Link>
    </p>
  );
}
