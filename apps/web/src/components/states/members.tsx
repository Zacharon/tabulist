import { finderCongress, type StateRecord } from '@/server/state-record';
import { MemberLine, VacantLine } from './member-line';

const DELEGATE_SOURCE = 'https://www.house.gov/the-house-explained';

/** A state's senators and, for one district or a single-seat state, its House member. */
export function Members({ record, district }: { record: StateRecord; district: number | null }) {
  const { senators, representatives, contacts, hasSenators, atLarge, state } = record;
  const seated = finderCongress(record.asOf);
  const showHouse = atLarge || district !== null;
  const member = representatives.find((r) => atLarge || r.district === district);
  const houseSeat = !hasSenators
    ? state === 'PR'
      ? 'Resident commissioner in the House'
      : 'Delegate in the House'
    : atLarge
      ? 'Representative for the whole state'
      : `Representative, District ${district}`;
  return (
    <>
      <ul className="border-t border-rule">
        {senators.map((s) => (
          <MemberLine
            key={s.slug}
            member={s}
            contact={contacts[s.slug]}
            seat="Senator"
            seated={seated}
          />
        ))}
        {hasSenators &&
          Array.from({ length: Math.max(0, 2 - senators.length) }, (_, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: identical vacant rows
            <VacantLine key={i} seat="Senator" />
          ))}
        {showHouse &&
          (member ? (
            <MemberLine
              member={member}
              contact={contacts[member.slug]}
              seat={houseSeat}
              seated={seated}
            />
          ) : (
            <VacantLine seat={houseSeat} />
          ))}
      </ul>
      {!hasSenators && (
        <p className="mt-4 text-ink-2">
          This place has no senators. Its one member can speak and sit on committees, but{' '}
          <a className="link" href={DELEGATE_SOURCE} rel="noreferrer">
            cannot vote when the full House votes
          </a>
          .
        </p>
      )}
    </>
  );
}
