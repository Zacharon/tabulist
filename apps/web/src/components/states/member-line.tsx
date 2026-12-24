import Link from 'next/link';
import { ContactDetails } from '@/components/contact-details';
import { PartyChip } from '@/components/party-chip';
import { PortraitThumb } from '@/components/portrait-thumb';
import { cardFigures, congressName, missedLine } from '@/lib/vote-record';
import type { StateRecord } from '@/server/state-record';

type Member = StateRecord['senators'][number];

/** One of a reader's own members: who, which seat, since when, and how often they missed. */
export function MemberLine({
  member,
  contact,
  seat,
  seated,
}: {
  member: Member;
  contact: StateRecord['contacts'][string] | undefined;
  seat: string;
  /** The Congress now in office. */
  seated: number;
}) {
  const line = missedLine(cardFigures(member), { isCurrent: true, seated });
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
          {member.votesCongress === null ? (
            `${line}.`
          ) : (
            <>
              <Link href={`/people/${member.slug}#votes`} className="link">
                {line}
              </Link>
              {member.votesCongress === seated ? null : `, ${congressName(member.votesCongress)}`}
            </>
          )}
        </p>
        {contact && <ContactDetails contact={contact} name={member.fullName} />}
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
