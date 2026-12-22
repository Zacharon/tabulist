import Link from 'next/link';
import { PartyChip } from '@/components/party-chip';
import { PortraitThumb } from '@/components/portrait-thumb';
import { formatNumber } from '@/lib/format';
import type { StateRecord } from '@/server/state-record';

type Member = StateRecord['senators'][number];

/** One of a reader's own members: who, which seat, since when, and how often they missed. */
export function MemberLine({ member, seat }: { member: Member; seat: string }) {
  const { votesEligible, missedVoteRate } = member;
  const missed =
    votesEligible && missedVoteRate !== null ? Math.round(votesEligible * missedVoteRate) : null;
  return (
    <li className="member-line" data-member={member.slug}>
      <PortraitThumb url={member.portraitUrl} size="lg" />
      <div className="min-w-0">
        <p className="text-sm text-ink-2">{seat}</p>
        <p className="mt-0.5 flex flex-wrap items-center gap-x-2">
          <Link href={`/people/${member.slug}`} className="link-quiet member-line-name">
            {member.fullName}
          </Link>
          <PartyChip party={member.party} />
        </p>
        <p className="mt-1 text-sm text-ink-2">
          {member.serviceStart && `In Congress since ${member.serviceStart.slice(0, 4)}. `}
          {missed !== null && votesEligible && (
            <Link href={`/people/${member.slug}#votes`} className="link">
              {missed === 0
                ? `Missed none of ${formatNumber(votesEligible)} roll calls`
                : `Missed ${formatNumber(missed)} of ${formatNumber(votesEligible)} roll calls`}
            </Link>
          )}
        </p>
      </div>
    </li>
  );
}

/** Said plainly, because an empty row would look like an error. */
export function VacantLine({ seat }: { seat: string }) {
  return (
    <li className="member-line" data-vacant>
      <PortraitThumb url={null} size="lg" vacant />
      <div>
        <p className="text-sm text-ink-2">{seat}</p>
        <p className="mt-0.5 font-semibold">No member on file</p>
        <p className="mt-1 text-sm text-ink-2">
          The seat is vacant, or a new member is not listed yet.
        </p>
      </div>
    </li>
  );
}
